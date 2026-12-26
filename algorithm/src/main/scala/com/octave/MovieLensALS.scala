package com.octave

import java.util.Properties
import org.apache.spark.ml.evaluation.RegressionEvaluator
import org.apache.spark.ml.recommendation.ALS
import org.apache.spark.sql.functions._
import org.apache.spark.sql.{SaveMode, SparkSession}

object MovieLensALS {
  private val MinRatingCount = 10

  def main(args: Array[String]): Unit = {
    val spark = SparkSession.builder().appName("MovieLensALS").getOrCreate()
    spark.sparkContext.setLogLevel("WARN")
    import spark.implicits._
    try {
      val base = sys.env.getOrElse("MOVIELENS_BASE", "hdfs://hadoop01:9000/course-design/raw/movielens")
      val ratings = spark.read.option("header", "true").option("inferSchema", "true")
        .csv(s"$base/ratings.csv")
        .select($"userId".cast("int"), $"movieId".cast("int"), $"rating".cast("float"))
      val Array(training, test) = ratings.randomSplit(Array(0.8, 0.2), seed = 42L)

      val als = new ALS()
        .setUserCol("userId").setItemCol("movieId").setRatingCol("rating")
        .setRank(10).setMaxIter(10).setRegParam(0.2).setSeed(42L)
        .setNumUserBlocks(2).setNumItemBlocks(2).setColdStartStrategy("drop")

      val evalModel = als.fit(training)
      val evaluator = new RegressionEvaluator().setMetricName("rmse")
        .setLabelCol("rating").setPredictionCol("prediction")
      println(f"RMSE = ${evaluator.evaluate(evalModel.transform(test))}%.4f")

      // Fit on full ratings for final recommendations and exported online item factors
      val model = als.fit(ratings)

      val movieCounts: Map[Int, Int] = ratings.groupBy("movieId").count()
        .collect().map(row => row.getInt(0) -> row.getLong(1).toInt).toMap

      val allItemFactors: Array[(Int, Array[Float])] = model.itemFactors
        .select("id", "features").collect()
        .map(row => (row.getInt(0), row.getSeq[Float](1).toArray))

      val eligibleItems: Array[(Int, Array[Float])] = allItemFactors.filter {
        case (movieId, _) => movieCounts.getOrElse(movieId, 0) >= MinRatingCount
      }

      val userFactors: Array[(Int, Array[Float])] = model.userFactors
        .select("id", "features").collect()
        .map(row => (row.getInt(0), row.getSeq[Float](1).toArray))

      val watchedByUser: Map[Int, Set[Int]] = ratings.select("userId", "movieId").collect()
        .groupBy(_.getInt(0)).map { case (uid, rows) => uid -> rows.map(_.getInt(1)).toSet }

      // Exact top-10 unseen eligible recommendations per historical user (low-memory, no shuffle)
      val topRecs: Seq[(Int, Int, Double)] = userFactors.flatMap { case (userId, uVec) =>
        val seen = watchedByUser.getOrElse(userId, Set.empty)
        val scored = eligibleItems.iterator.collect {
          case (movieId, iVec) if !seen.contains(movieId) =>
            var dot = 0.0
            var k = 0
            while (k < uVec.length) {
              dot += uVec(k) * iVec(k)
              k += 1
            }
            (movieId, dot)
        }.toArray
        scored.sortBy { case (movieId, score) => (-score, movieId) }
          .take(10)
          .map { case (movieId, score) => (userId, movieId, score) }
      }

      val properties = new Properties()
      properties.setProperty("user", sys.env("MOVIE_DB_USER"))
      properties.setProperty("password", sys.env("MOVIE_DB_PASSWORD"))
      properties.setProperty("driver", "com.mysql.jdbc.Driver")
      val jdbc = "jdbc:mysql://127.0.0.1:3306/" + sys.env.getOrElse("MOVIE_DB_NAME", "movie_recommend") +
        "?useSSL=false&characterEncoding=utf8&serverTimezone=Asia/Shanghai"

      val recommendations = topRecs.toDF("userId", "movieId", "rating")
      recommendations.write.mode(SaveMode.Overwrite).option("truncate", "true")
        .jdbc(jdbc, "recommend_result", properties)

      val itemFactorRows = allItemFactors.map { case (movieId, vec) =>
        (movieId, movieCounts.getOrElse(movieId, 0), vec.map(v => f"$v%.6f").mkString(","))
      }.toSeq.toDF("movieId", "ratingCount", "factors")
      itemFactorRows.write.mode(SaveMode.Overwrite).option("truncate", "true")
        .jdbc(jdbc, "app_item_factor", properties)

      println(s"BATCH_ALS_COMPLETE users=${userFactors.length} items=${allItemFactors.length} eligible=${eligibleItems.length}")
    } finally {
      spark.stop()
    }
  }
}
