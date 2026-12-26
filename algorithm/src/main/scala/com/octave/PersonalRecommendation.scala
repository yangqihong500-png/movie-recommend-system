package com.octave

import java.util.Properties
import org.apache.spark.ml.recommendation.ALS
import org.apache.spark.sql.{SaveMode, SparkSession}
import org.apache.spark.sql.functions._
import org.apache.spark.sql.types._

object PersonalRecommendation {
  private val MinRatingCount = 10

  def main(args: Array[String]): Unit = {
    require(args.length == 2, "Expected userId and jobId")
    val userId = args(0).toInt
    val jobId = args(1).toInt
    require(userId >= 100001 && jobId > 0, "Invalid identifiers")
    val spark = SparkSession.builder().appName("PersonalRecommendation").getOrCreate()
    spark.sparkContext.setLogLevel("WARN")
    try {
      val properties = new Properties()
      properties.setProperty("user", sys.env("MOVIE_DB_USER"))
      properties.setProperty("password", sys.env("MOVIE_DB_PASSWORD"))
      properties.setProperty("driver", "com.mysql.jdbc.Driver")
      properties.setProperty("fetchsize", "1000")
      val jdbc = "jdbc:mysql://127.0.0.1:3306/" + sys.env("MOVIE_DB_NAME") +
        "?useSSL=false&characterEncoding=utf8&serverTimezone=Asia/Shanghai"
      val ratingSchema = new StructType().add("userId", IntegerType)
        .add("movieId", IntegerType).add("rating", FloatType).add("timestamp", LongType)
      val historical = spark.read.option("header", "true").option("mode", "FAILFAST")
        .schema(ratingSchema)
        .csv("hdfs://hadoop01:9000/course-design/raw/movielens/ratings.csv")
        .select("userId", "movieId", "rating")
      val personal = spark.read.jdbc(jdbc,
        s"(SELECT movieId,rating FROM app_training_rating WHERE jobId=$jobId) snapshot", properties)
        .select(lit(userId).as("userId"), col("movieId").cast("int"), col("rating").cast("float"))
      require(personal.count() >= 3, "At least three ratings are required")
      val community = spark.read.jdbc(jdbc,
        s"(SELECT userId,movieId,rating FROM app_rating WHERE userId<>$userId) community", properties)
        .select(col("userId").cast("int"), col("movieId").cast("int"), col("rating").cast("float"))
      val training = historical.unionByName(community).unionByName(personal)
      val als = new ALS().setUserCol("userId").setItemCol("movieId").setRatingCol("rating")
        .setRank(10).setMaxIter(10).setRegParam(0.2).setSeed(42L)
        .setNumUserBlocks(2).setNumItemBlocks(2).setColdStartStrategy("drop")
      val model = als.fit(training)
      val eligibleMovies = training.groupBy("movieId").count()
        .filter(col("count") >= lit(MinRatingCount))
        .select("movieId")
      val candidates = eligibleMovies
        .join(personal.select("movieId"), Seq("movieId"), "left_anti")
        .withColumn("userId", lit(userId))
      val recommendations = model.transform(candidates)
        .filter(!isnan(col("prediction")) && abs(col("prediction")) < lit(1000.0))
        .orderBy(col("prediction").desc, col("movieId").asc).limit(10)
        .select(lit(jobId).as("jobId"), col("userId"), col("movieId"), col("prediction").cast("double"))
      recommendations.write.mode(SaveMode.Append).jdbc(jdbc, "app_recommendation_stage", properties)
      println(s"PERSONAL_RECOMMENDATION_COMPLETE userId=$userId jobId=$jobId")
    } finally {
      spark.stop()
    }
  }
}
