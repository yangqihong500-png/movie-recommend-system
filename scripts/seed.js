require('dotenv').config({quiet: true});
const fs = require('node:fs');
const path = require('node:path');
const {parse} = require('csv-parse/sync');
const {pool} = require('../src/db');
(async () => {
  const directory = process.env.MOVIELENS_DIR || path.join(__dirname, '../data/ml-latest-small');
  const read = filename => parse(fs.readFileSync(path.join(directory, filename)), {columns: true, bom: true, skip_empty_lines: true});
  const stats = new Map();
  for (const row of read('ratings.csv')) {
    const item = stats.get(row.movieId) || {sum: 0, count: 0};
    item.sum += Number(row.rating);item.count++;stats.set(row.movieId, item);
  }
  const links = new Map(read('links.csv').map(row => [row.movieId, {imdbId: row.imdbId || null, tmdbId: row.tmdbId || null}]));
  const movies = read('movies.csv');
  for (let offset = 0; offset < movies.length; offset += 500) {
    const batch = movies.slice(offset, offset + 500);
    await pool.query('INSERT IGNORE INTO movie(movieId,title,genres) VALUES ?', [batch.map(row => [Number(row.movieId), row.title, row.genres])]);
    await pool.query(
      'INSERT INTO app_movie_metadata(movieId,averageRating,ratingCount,imdbId,tmdbId) VALUES ? ON DUPLICATE KEY UPDATE averageRating=VALUES(averageRating),ratingCount=VALUES(ratingCount),imdbId=VALUES(imdbId),tmdbId=VALUES(tmdbId)',
      [batch.map(row => {
        const item = stats.get(row.movieId);
        const link = links.get(row.movieId);
        return [Number(row.movieId), item ? item.sum / item.count : null, item?.count || 0, link?.imdbId || null, link?.tmdbId || null];
      })]
    );
  }
  console.log(`电影资料已就绪：${movies.length} 部。`);
})().catch(error => {console.error(error.message);process.exitCode = 1;}).finally(() => pool.end());
