const assert = require('node:assert/strict');
const {writeFileSync} = require('node:fs');
const {randomBytes} = require('node:crypto');
const base = process.env.VERIFY_URL || 'http://127.0.0.1:3001';
let cookie = '';
async function call(route, method = 'GET', body, expected = 200) {
  const response = await fetch(base + route, {method, headers: {'Content-Type': 'application/json', Cookie: cookie}, body: body ? JSON.stringify(body) : undefined});
  const data = await response.json();
  assert.equal(response.status, expected, `${route}: ${JSON.stringify(data)}`);
  if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
  return data;
}
(async () => {
  await call('/api/health');
  await call('/api/ratings', 'GET', null, 401);
  await call('/api/recommendations?userId=1%20OR%201=1', 'GET', null, 400);
  await call('/api/recommendations?userId=99999', 'GET', null, 404);
  const historical = await call('/api/recommendations?userId=1');
  assert.equal(historical.recommendations.length, 10);
  const credentials = {username: `验收_${Date.now()}`, password: randomBytes(16).toString('hex')};
  const {user} = await call('/api/auth/register', 'POST', credentials, 201);
  await call('/api/auth/register', 'POST', credentials, 409);
  await call('/api/auth/logout', 'POST');
  await call('/api/auth/login', 'POST', {...credentials, password: 'wrong-password'}, 401);
  await call('/api/auth/login', 'POST', credentials);
  assert.equal((await call('/api/auth/me')).user.userId, user.userId);
  const random = await call('/api/movies/random');
  assert.equal(random.movies.length, 10);
  await call('/api/me/recommendations/refresh', 'POST', {}, 400);
  await call('/api/ratings', 'POST', {ratings: [{movieId: 1, rating: 6}]}, 400);
  const ratings = [{movieId: 1, rating: 5}, {movieId: 356, rating: 4.5}, {movieId: 296, rating: 2}];
  await call('/api/ratings', 'POST', {ratings});
  await call('/api/ratings', 'POST', {ratings: [{movieId: 296, rating: 2.5}]});
  assert.equal((await call('/api/ratings')).ratings.length, 3);
  const job = await call('/api/me/recommendations/refresh', 'POST', {}, 202);
  const duplicate = await call('/api/me/recommendations/refresh', 'POST', {}, 202);
  assert.equal(duplicate.jobId, job.jobId);
  writeFileSync('/private/tmp/movie-course-verification.json', JSON.stringify({...credentials, userId: user.userId, jobId: job.jobId}), {mode: 0o600});
  console.log(`基础接口、注册登录、评分更新和重复任务验证通过；Spark job ${job.jobId} 已启动。`);
  for (let attempt = 0; attempt < 200; attempt++) {
    const state = await call(`/api/jobs/${job.jobId}`);
    if (state.job.status === 'failed') throw new Error(state.job.error);
    if (state.job.status === 'succeeded') {
      const data = await call('/api/me/recommendations');
      assert.equal(data.recommendations.length, 10);
      assert.equal(data.stale, false);
      assert.equal(new Set(data.recommendations.map(movie => movie.movieId)).size, 10);
      assert.ok(data.recommendations.every(movie => !ratings.some(rating => rating.movieId === movie.movieId)));
      assert.ok(data.recommendations.every(movie => movie.title && movie.rating >= 0.5 && movie.rating <= 5));
      console.log('真实 Spark 完成：10 条推荐已入库，已评分电影被排除，分数合法，片名关联完整。');
      return;
    }
    if (attempt % 10 === 0) console.log(`Spark job ${job.jobId}: ${state.job.status}`);
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  throw new Error('推荐任务等待超时。');
})().catch(error => {console.error(error.message);process.exitCode = 1;});
