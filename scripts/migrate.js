require('dotenv').config({quiet: true});
const {pool} = require('../src/db');
const statements = [
  `CREATE TABLE IF NOT EXISTS recommend_result(userId INT NOT NULL,movieId INT NOT NULL,rating DOUBLE NOT NULL,INDEX idx_rec_user_rating(userId,rating)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_user(userId INT NOT NULL AUTO_INCREMENT PRIMARY KEY,username VARCHAR(32) NOT NULL UNIQUE,passwordHash VARCHAR(255) NOT NULL,ratingVersion INT NOT NULL DEFAULT 0,createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB AUTO_INCREMENT=100001 DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_session(tokenHash CHAR(64) PRIMARY KEY,userId INT NOT NULL,expiresAt DATETIME NOT NULL,INDEX(userId),INDEX idx_session_expires(expiresAt)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_rating(userId INT NOT NULL,movieId INT NOT NULL,rating DOUBLE NOT NULL,updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(userId,movieId)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_movie_metadata(movieId INT PRIMARY KEY,averageRating DOUBLE,ratingCount INT,imdbId VARCHAR(20),tmdbId VARCHAR(20),posterUrl VARCHAR(1000),titleZh VARCHAR(255),overview TEXT,INDEX idx_meta_count_movie(ratingCount,movieId)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_item_factor(movieId INT PRIMARY KEY,ratingCount INT NOT NULL,factors VARCHAR(512) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_recommendation_job(jobId INT AUTO_INCREMENT PRIMARY KEY,userId INT NOT NULL,ratingVersion INT NOT NULL,status VARCHAR(20) NOT NULL,error VARCHAR(500),createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,startedAt DATETIME,finishedAt DATETIME,INDEX(status),INDEX(userId)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_training_rating(jobId INT NOT NULL,movieId INT NOT NULL,rating DOUBLE NOT NULL,PRIMARY KEY(jobId,movieId)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_recommendation_stage(jobId INT NOT NULL,userId INT NOT NULL,movieId INT NOT NULL,prediction DOUBLE NOT NULL,INDEX(jobId,userId)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS app_recommendation(userId INT NOT NULL,movieId INT NOT NULL,prediction DOUBLE NOT NULL,jobId INT NOT NULL,PRIMARY KEY(userId,movieId)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];
const extraColumns = [
  ['app_movie_metadata', 'tmdbId', 'VARCHAR(20) NULL AFTER imdbId'],
  ['app_movie_metadata', 'titleZh', 'VARCHAR(255) NULL AFTER posterUrl'],
  ['app_movie_metadata', 'overview', 'TEXT NULL AFTER titleZh'],
];
const extraIndexes = [
  ['recommend_result', 'idx_rec_user_rating', '(userId, rating)'],
  ['app_movie_metadata', 'idx_meta_count_movie', '(ratingCount, movieId)'],
  ['app_session', 'idx_session_expires', '(expiresAt)'],
];
(async () => {
  for (const sql of statements) await pool.query(sql);
  for (const [table, column, definition] of extraColumns) {
    const [rows] = await pool.execute(
      'SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
      [table, column]
    );
    if (!rows.length) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  for (const [table, indexName, columns] of extraIndexes) {
    const [rows] = await pool.execute(
      'SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?',
      [table, indexName]
    );
    if (!rows.length) await pool.query(`ALTER TABLE ${table} ADD INDEX ${indexName} ${columns}`);
  }
  console.log('数据库功能表、隐向量表与关键索引已就绪，原始 movie / recommend_result 保留。');
})().catch(error => {console.error(error.message);process.exitCode = 1;}).finally(() => pool.end());
