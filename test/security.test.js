const {test} = require('node:test');
const assert = require('node:assert/strict');
const {positiveId, validRating, passwordHash, verifyPassword, cookieToken} = require('../src/security');
const {smoothPrediction} = require('../src/app');
const {
  inferUserFactors,
  scoreCandidates,
  cosineSimilarity,
  explainRecommendations,
  findSimilarMovies,
  applyOnlineSgdStep,
} = require('../src/foldin');
const {createStreamHub} = require('../src/stream');

test('用户编号拒绝注入、溢出和非正整数', () => {
  for (const value of ['1 OR 1=1', '0', '-1', '1.5', '2147483648', undefined]) assert.equal(positiveId(value), null);
  assert.equal(positiveId('610'), 610);
});

test('评分只接受半星区间', () => {
  for (const value of [0, 5.5, 3.2, '4', NaN]) assert.equal(validRating(value), false);
  assert.equal(validRating(4.5), true);
});

test('密码使用独立盐且可验证，畸形哈希安全返回 false', async () => {
  const first = await passwordHash('course-test-password');
  const second = await passwordHash('course-test-password');
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('course-test-password', first), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
  assert.equal(await verifyPassword('any', ''), false);
  assert.equal(await verifyPassword('any', 'malformed-without-colon'), false);
  assert.equal(await verifyPassword('any', null), false);
});

test('从多项 cookie 提取登录令牌', () => {
  assert.equal(cookieToken({headers: {cookie: 'theme=light; movie_session=abcdef'}}), 'abcdef');
});

test('预测分平滑压缩在 (0.5, 5.0) 且保持单调区分度', () => {
  const inputs = [-5, 0.2, 1.0, 2.5, 3.5, 4.5, 5.0, 5.62, 5.97, 7.02];
  const outputs = inputs.map(smoothPrediction);
  for (const value of outputs) assert.ok(value >= 0.5 && value <= 5.0);
  for (let i = 1; i < outputs.length; i++) assert.ok(outputs[i] > outputs[i - 1]);
  assert.equal(smoothPrediction(2.5), 2.5);
  assert.ok(smoothPrediction(5.97) < 5.0 && smoothPrediction(5.97) - smoothPrediction(5.62) > 0.03);
});

test('ALS Fold-in 在线推理能准确还原偏好并过滤已看与冷门片', () => {
  const rated = [
    {rating: 5.0, vec: [1, 0, 0]},
    {rating: 4.5, vec: [0.9, 0.1, 0]},
    {rating: 1.0, vec: [0, 1, 0]},
  ];
  const userVec = inferUserFactors(rated, 0.1);
  assert.ok(userVec && userVec[0] > userVec[1] * 2);
  const candidates = [
    {movieId: 1, ratingCount: 100, vec: [1, 0, 0]},
    {movieId: 2, ratingCount: 2, vec: [10, 0, 0]},
    {movieId: 3, ratingCount: 50, vec: [0.95, 0, 0]},
    {movieId: 4, ratingCount: 50, vec: [0, 1, 0]},
  ];
  const top = scoreCandidates(userVec, candidates, new Set([1]), {minRatingCount: 10, limit: 10});
  assert.deepEqual(top.map(item => item.movieId), [3, 4]);
  assert.ok(top[0].prediction > top[1].prediction);
});

test('余弦相似度、可解释推荐理由与相似电影检索准确', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 1000), 1000);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);

  const items = [
    {movieId: 10, ratingCount: 100, vec: [1, 0, 0]},
    {movieId: 20, ratingCount: 80, vec: [0.92, 0.1, 0]},
    {movieId: 30, ratingCount: 5, vec: [0.99, 0, 0]},   // niche (<10)
    {movieId: 40, ratingCount: 60, vec: [0, 1, 0]},
  ];
  const byId = new Map(items.map(i => [i.movieId, i]));

  const reasons = explainRecommendations([20], [{movieId: 10, rating: 5}, {movieId: 40, rating: 4}], byId);
  assert.equal(reasons.get(20)?.anchorMovieId, 10);
  assert.ok(reasons.get(20).similarity > 0.9);

  const similar = findSimilarMovies(10, items, byId, {minRatingCount: 10, limit: 4});
  assert.deepEqual(similar.map(s => s.movieId), [20]);
});

test('实时滑动窗口流聚合、排名升降与过期淘汰正确', () => {
  let fakeNow = 1000000;
  const hub = createStreamHub({windowMs: 60000, now: () => fakeNow});
  try {
    hub.ingest({userId: 1, movieId: 101, title: 'Matrix', genres: 'Action|Sci-Fi', rating: 5, eventTime: fakeNow, source: 'web'});
    hub.ingest({userId: 2, movieId: 101, title: 'Matrix', genres: 'Action|Sci-Fi', rating: 4, eventTime: fakeNow, source: 'replay'});
    hub.ingest({userId: 3, movieId: 202, title: 'Drama Film', genres: 'Drama', rating: 4.5, eventTime: fakeNow, source: 'replay'});

    const s1 = hub.getSnapshot();
    assert.equal(s1.stats.windowEvents, 3);
    assert.equal(s1.trendingMovies[0].movieId, 101);
    assert.equal(s1.trendingMovies[0].eventCount, 2);
    assert.equal(s1.trendingMovies[0].avgRating, 4.5);
    assert.equal(s1.genreHeat.some(g => g.genre === 'Sci-Fi'), true);

    // Advance past window expiry -> events pruned cleanly
    fakeNow += 65000;
    const s2 = hub.getSnapshot();
    assert.equal(s2.stats.windowEvents, 0);
    assert.equal(s2.trendingMovies.length, 0);

    // Spark micro-batch overrides local trending list when fresh
    assert.equal(hub.ingestSparkBatch({
      trendingMovies: [{movieId: 303, eventCount: 9, avgRating: 4.8}],
    }), true);
    const s3 = hub.getSnapshot();
    assert.equal(s3.stats.sparkConnected, true);
    assert.equal(s3.trendingMovies[0].movieId, 303);
  } finally {
    hub.close();
  }
});

test('Online SGD 实时微调降低预测误差、限制 L2 漂移并可由流事件触发', () => {
  const baseVec = [0.2, 0.3, -0.1];
  let itemVec = [...baseVec];
  let userVec = [0.8, 0.5, 0.1];
  const targetRating = 5.0;

  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const initialErr = Math.abs(targetRating - dot(userVec, itemVec));
  let last = null;
  for (let i = 0; i < 150; i++) {
    last = applyOnlineSgdStep(userVec, itemVec, targetRating, {
      lr: 0.04,
      regParam: 0.05,
      baseVec,
      maxDrift: 0.5,
    });
    userVec = last.userVec;
    itemVec = last.itemVec;
  }
  const finalErr = Math.abs(targetRating - dot(userVec, itemVec));
  assert.ok(finalErr < initialErr);
  assert.ok(last.drift <= 0.5 + 1e-9);
  assert.ok(itemVec.every(Number.isFinite) && userVec.every(Number.isFinite));

  const seen = [];
  const hub = createStreamHub({windowMs: 60000, onEvent: ev => seen.push(ev)});
  try {
    hub.ingest({userId: 7, movieId: 2571, rating: 5.0, genres: 'Action|Sci-Fi', source: 'web'});
    assert.equal(seen.length, 1);
    assert.equal(seen[0].movieId, 2571);
  } finally {
    hub.close();
  }
});
