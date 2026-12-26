package com.octave

import java.io.OutputStreamWriter
import java.net.{HttpURLConnection, URL}
import java.nio.charset.StandardCharsets
import org.apache.spark.sql.{DataFrame, SparkSession}
import org.apache.spark.sql.functions._
import org.apache.spark.sql.types._

/**
 * Real-time rating stream processor built on Spark 3.5.1 Structured Streaming.
 *
 * Reads newline-delimited JSON rating events from a TCP socket bridge:
 *   {"userId":100001,"movieId":2571,"rating":5.0,"genres":"Action|Sci-Fi","eventTime":1760000000000}
 *
 * Maintains an event-time watermark and a sliding window (5 min window, 10 s slide),
 * then posts the current movie ranking. Node computes genre heat locally.
 */
object RatingStreamProcessor {
  private val WindowSeconds = 300L
  private val SlideSeconds = 10L
  private val eventSchema = new StructType()
    .add("userId", IntegerType)
    .add("movieId", IntegerType)
    .add("rating", DoubleType)
    .add("genres", StringType)
    .add("eventTime", LongType)

  private def jsonEscape(text: String): String =
    Option(text).getOrElse("").replace("\\", "\\\\").replace("\"", "\\\"")

  private def postJson(endpoint: String, body: String): Unit = {
    var conn: HttpURLConnection = null
    try {
      conn = new URL(endpoint).openConnection().asInstanceOf[HttpURLConnection]
      conn.setRequestMethod("POST")
      conn.setConnectTimeout(4000)
      conn.setReadTimeout(4000)
      conn.setDoOutput(true)
      conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8")
      val writer = new OutputStreamWriter(conn.getOutputStream, StandardCharsets.UTF_8)
      try {
        writer.write(body)
        writer.flush()
      } finally {
        writer.close()
      }
      val code = conn.getResponseCode
      if (code >= 400) {
        Console.err.println(s"STREAM_CALLBACK_HTTP_$code endpoint=$endpoint")
      }
    } catch {
      case ex: Exception =>
        Console.err.println(s"STREAM_CALLBACK_FAILED: ${ex.getMessage}")
    } finally {
      if (conn != null) conn.disconnect()
    }
  }

  def main(args: Array[String]): Unit = {
    val host = sys.env.getOrElse("STREAM_HOST", "127.0.0.1")
    val port = sys.env.getOrElse("STREAM_PORT", "9999").toInt
    val callbackUrl = sys.env.getOrElse("STREAM_CALLBACK_URL", "http://127.0.0.1:3001/api/stream/spark-batch")
    val checkpointDir = sys.env.getOrElse("STREAM_CHECKPOINT_DIR", "/tmp/movie-stream-checkpoint")

    val spark = SparkSession.builder()
      .appName("MovieRatingStreamProcessor")
      .config("spark.sql.shuffle.partitions", "2")
      .getOrCreate()
    spark.sparkContext.setLogLevel("WARN")

    try {
      val raw = spark.readStream
        .format("socket")
        .option("host", host)
        .option("port", port)
        .load()

      val events = raw
        .select(from_json(col("value"), eventSchema).as("e"))
        .select(
          col("e.userId").as("userId"),
          col("e.movieId").as("movieId"),
          col("e.rating").as("rating"),
          coalesce(col("e.genres"), lit("")).as("genres"),
          (col("e.eventTime") / lit(1000.0)).cast(TimestampType).as("eventTs")
        )
        .filter(col("movieId").isNotNull && col("rating").isNotNull && col("eventTs").isNotNull)
        .withWatermark("eventTs", "30 seconds")

      val windowedMovies = events
        .groupBy(
          window(col("eventTs"), s"$WindowSeconds seconds", s"$SlideSeconds seconds"),
          col("movieId")
        )
        .agg(
          count(lit(1)).as("eventCount"),
          avg(col("rating")).as("avgRating")
        )

      // update only emits changed keys. Keep the most recent aligned
      // five-minute interval and its 29 future overlapping intervals.
      // The socket source and this small driver cache both start empty on restart.
      val byEnd = scala.collection.mutable.Map.empty[Long,
        scala.collection.mutable.Map[Int, (Long, Double)]]
      var currentEnd = Long.MinValue
      val query = windowedMovies.writeStream
        .outputMode("update")
        .option("checkpointLocation", checkpointDir)
        .foreachBatch { (batchDF: DataFrame, batchId: Long) =>
          val changes = batchDF.select(
            col("movieId"), col("eventCount"), col("avgRating"),
            col("window.end").cast(LongType).as("winEnd")
          ).collect()
          if (changes.nonEmpty) {
            // The last start is floor(maxEventTime / slide) * slide.
            val latestStart = changes.iterator.map(_.getLong(3)).max - WindowSeconds
            currentEnd = math.max(currentEnd, latestStart + SlideSeconds)
            byEnd.retain((end, _) => end >= currentEnd)
            changes.foreach { row =>
              val end = row.getLong(3)
              if (end >= currentEnd) {
                val movies = byEnd.getOrElseUpdate(end,
                  scala.collection.mutable.Map.empty[Int, (Long, Double)])
                // Values are cumulative per key, not deltas.
                movies.update(row.getInt(0), (row.getLong(1), row.getDouble(2)))
              }
            }
            val current = byEnd.getOrElse(currentEnd, scala.collection.mutable.Map.empty[Int, (Long, Double)])
            val windowTotal = current.valuesIterator.map(_._1).sum
            val rows = current.toSeq.sortBy {
              case (id, (count, avg)) => (-count, -avg, id)
            }.take(10)
            val moviesJson = rows.map { case (movieId, (count, avgR)) =>
              val rating = "%.4f".formatLocal(java.util.Locale.ROOT, avgR)
              s"""{"movieId":$movieId,"eventCount":$count,"avgRating":$rating}"""
            }.mkString(",")
            val winStart = (currentEnd - WindowSeconds) * 1000L
            val winEnd = currentEnd * 1000L
            val payload =
              s"""{"batchId":$batchId,"windowStart":$winStart,"windowEnd":$winEnd,"totalEvents":$windowTotal,"trendingMovies":[$moviesJson],"genreHeat":[],"engine":"${jsonEscape("Spark Structured Streaming")}"}"""
            println(s"SPARK_STREAM_BATCH id=$batchId movies=${rows.length} events=$windowTotal")
            if (callbackUrl.nonEmpty) postJson(callbackUrl, payload)
          }
        }
        .start()

      println(s"STREAM_PROCESSOR_STARTED host=$host port=$port callback=$callbackUrl")
      query.awaitTermination()
    } finally {
      spark.stop()
    }
  }
}
