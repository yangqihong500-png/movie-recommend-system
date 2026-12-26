const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createStreamHub} = require('../src/stream');

test('旧版 Spark 重复榜单被拒绝，保留有效快照且不延长 30 秒超时', t => {
  let now = 100000;
  const hub = createStreamHub({now: () => now});
  t.after(() => hub.close());
  hub.ingest({movieId: 42, rating: 4, title: 'Local', genres: 'Drama'});
  const rows = [{movieId: 1, eventCount: 3, avgRating: 4}];
  const duplicate = {trendingMovies: [...rows, {...rows[0], movieId: '1'}]};
  assert.equal(hub.ingestSparkBatch(duplicate), false);
  assert.equal(hub.getSnapshot().stats.sparkConnected, false);
  assert.equal(hub.ingestSparkBatch({trendingMovies: rows}), true);
  now += 29999;
  assert.equal(hub.ingestSparkBatch(duplicate), false);
  assert.equal(hub.getSnapshot().trendingMovies[0].movieId, 1);
  now++;
  const local = hub.getSnapshot();
  assert.equal(local.stats.sparkConnected, false);
  assert.equal(local.trendingMovies[0].movieId, 42);
  assert.equal(local.genreHeat[0].eventCount, 1);
  assert.equal(hub.ingestSparkBatch({trendingMovies: rows}), true);
  assert.equal(hub.getSnapshot().stats.sparkConnected, true);
});

test('Spark 榜单校验电影编号，保留排序、排名变化及本地电影信息', t => {
  let now = 100000;
  const hub = createStreamHub({now: () => now});
  t.after(() => hub.close());
  for (const row of [null, {}, {movieId: 0}, {movieId: -1}, {movieId: 1.1}, {movieId: 'x'}]) {
    assert.equal(hub.ingestSparkBatch({trendingMovies: [row]}), false);
  }
  hub.ingest({movieId: 2, rating: 5, title: 'Two'});
  const rows = [1, 2].map(movieId => ({movieId, eventCount: 1, avgRating: 5}));
  assert.equal(hub.ingestSparkBatch({trendingMovies: rows}), true);
  assert.deepEqual(hub.getSnapshot().trendingMovies.map(m => m.rank), [1, 2]);
  now += 3000;
  assert.equal(hub.ingestSparkBatch({trendingMovies: [{...rows[1], eventCount: 2}, rows[0]]}), true);
  const list = hub.getSnapshot().trendingMovies;
  assert.deepEqual(list.map(m => m.rankDelta), [1, -1]);
  assert.equal(list[0].title, 'Two');
});
