const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes} = require('node:crypto');
const {transaction} = require('./db');
const {positiveId, validRating, passwordHash, verifyPassword, tokenHash, cookieToken} = require('./security');
const {createStreamHub, GENRE_LABELS} = require('./stream');

function smoothPrediction(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0.5;
  if (value > 3.5) return 3.5 + 1.5 * Math.tanh((value - 3.5) / 1.5);
  if (value < 1.0) return 1.0 - 0.5 * Math.tanh((1.0 - value) / 0.5);
  return value;
}

function createApp(pool, runner, streamHub) {
  const app = express();
  const hub = streamHub || createStreamHub();
  const evalMetricsPath = path.join(__dirname, '../data/eval-metrics.json');
  app.disable('x-powered-by');
  app.use(express.json({limit: '32kb'}));
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'same-origin');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      const allowed = (process.env.APP_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3100,http://127.0.0.1:3100').split(',').map(s => s.trim()).filter(Boolean);
      if (!allowed.includes(req.headers.origin)) return res.status(403).json({error: '请求来源不受信任。'});
    }
    next();
  });
  const attempts = new Map();
  function authLimit(req, res, next) {
    const key = req.ip;
    const entry = attempts.get(key);
    const now = Date.now();
    if (entry && entry.until > now && entry.count >= 30) return res.status(429).json({error: '操作过于频繁，请 10 分钟后重试。'});
    attempts.set(key, entry && entry.until > now ? {count: entry.count + 1, until: entry.until} : {count: 1, until: now + 600000});
    for (const [address, item] of attempts) if (item.until < now) attempts.delete(address);
    next();
  }
  async function session(req, res, next) {
    const token = cookieToken(req);
    if (!token) return res.status(401).json({error: '请先登录。'});
    const [rows] = await pool.execute('SELECT u.userId, u.username, u.ratingVersion FROM app_session s JOIN app_user u ON u.userId=s.userId WHERE s.tokenHash=? AND s.expiresAt>NOW()', [tokenHash(token)]);
    if (!rows.length) return res.status(401).json({error: '登录已过期，请重新登录。'});
    req.user = rows[0];
    next();
  }
  async function beginSession(res, userId) {
    const token = randomBytes(32).toString('hex');
    await pool.execute('INSERT INTO app_session(tokenHash,userId,expiresAt) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 7 DAY))', [tokenHash(token), userId]);
    res.cookie('movie_session', token, {httpOnly: true, sameSite: 'lax', maxAge: 604800000, secure: process.env.COOKIE_SECURE === 'true', path: '/'});
  }
  const ALLOWED_GENRES = new Set(['Action', 'Adventure', 'Animation', 'Children', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy', 'Film-Noir', 'Horror', 'IMAX', 'Musical', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western']);
  const columns = 'm.movieId,m.title,m.genres,d.averageRating,d.ratingCount,d.imdbId,d.tmdbId,d.posterUrl,d.titleZh,d.overview';
  const movieJoin = 'FROM movie m LEFT JOIN app_movie_metadata d ON d.movieId=m.movieId';

  app.get('/api/health', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({status: 'UP', database: 'UP'});
  });
  app.post('/api/auth/register', authLimit, async (req, res) => {
    const {username, password} = req.body || {};
    if (typeof username !== 'string' || !/^[\p{L}\p{N}_-]{3,32}$/u.test(username) || typeof password !== 'string' || password.length < 8 || password.length > 128) return res.status(400).json({error: '用户名需为 3–32 位字母、中文、数字或下划线，密码需为 8–128 位。'});
    try {
      const [result] = await pool.execute('INSERT INTO app_user(username,passwordHash) VALUES(?,?)', [username, await passwordHash(password)]);
      await beginSession(res, result.insertId);
      res.status(201).json({user: {userId: result.insertId, username}});
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({error: '该用户名已注册。'});
      throw error;
    }
  });
  app.post('/api/auth/login', authLimit, async (req, res) => {
    const {username, password} = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 128) return res.status(400).json({error: '请填写用户名和密码。'});
    const [rows] = await pool.execute('SELECT userId,username,passwordHash FROM app_user WHERE username=?', [username]);
    const dummy = '0123456789abcdef0123456789abcdef:' + '00'.repeat(64);
    const valid = await verifyPassword(password, rows[0]?.passwordHash || dummy);
    if (!rows.length || !valid) return res.status(401).json({error: '用户名或密码不正确。'});
    const old = cookieToken(req);
    if (old) await pool.execute('DELETE FROM app_session WHERE tokenHash=?', [tokenHash(old)]);
    await beginSession(res, rows[0].userId);
    res.json({user: {userId: rows[0].userId, username: rows[0].username}});
  });
  app.get('/api/auth/me', session, (req, res) => res.json({user: req.user}));
  app.post('/api/auth/logout', async (req, res) => {
    const token = cookieToken(req);
    if (token) await pool.execute('DELETE FROM app_session WHERE tokenHash=?', [tokenHash(token)]);
    res.clearCookie('movie_session', {path: '/'});
    res.json({success: true});
  });
  app.get('/api/movies', async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const genre = typeof req.query.genre === 'string' ? req.query.genre.trim() : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'popular';
    const page = positiveId(req.query.page || '1');
    if (!page || page > 10000) return res.status(400).json({error: '页码无效。'});
    if (genre && !ALLOWED_GENRES.has(genre)) return res.status(400).json({error: '电影类型无效。'});
    if (!['popular', 'rating'].includes(sort)) return res.status(400).json({error: '排序方式无效。'});
    const conditions = [];
    const parameters = [];
    if (search) {
      conditions.push('(m.title LIKE ? OR d.titleZh LIKE ?)');
      parameters.push(`%${search}%`, `%${search}%`);
    }
    if (genre) {
      conditions.push("CONCAT('|',m.genres,'|') LIKE ?");
      parameters.push(`%|${genre}|%`);
    }
    const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
    const orderBy = sort === 'rating'
      ? 'ORDER BY (COALESCE(d.ratingCount,0)>=20) DESC,COALESCE(d.averageRating,0) DESC,COALESCE(d.ratingCount,0) DESC,m.movieId ASC'
      : 'ORDER BY COALESCE(d.ratingCount,0) DESC,m.movieId ASC';
    const [totals] = await pool.execute(`SELECT COUNT(*) AS total ${movieJoin}${where}`, parameters);
    const [movies] = await pool.query(`SELECT ${columns} ${movieJoin}${where} ${orderBy} LIMIT 20 OFFSET ?`, [...parameters, (page - 1) * 20]);
    res.json({movies, page, total: totals[0].total, pageSize: 20, genre, sort});
  });
  app.get('/api/movies/random', session, async (req, res) => {
    const [movies] = await pool.execute(`SELECT ${columns} ${movieJoin} WHERE COALESCE(d.ratingCount,0)>=20 AND NOT EXISTS(SELECT 1 FROM app_rating r WHERE r.userId=? AND r.movieId=m.movieId) ORDER BY RAND() LIMIT 10`, [req.user.userId]);
    res.json({movies});
  });
  app.get('/api/movies/:movieId/similar', async (req, res) => {
    const movieId = positiveId(req.params.movieId);
    if (!movieId) return res.status(400).json({error: '电影 ID 无效。'});
    const rawLimit = Number(req.query.limit || 4);
    const limit = Number.isFinite(rawLimit) ? Math.min(8, Math.max(1, Math.round(rawLimit))) : 4;
    if (!runner?.foldIn?.similar) return res.json({movieId, similar: []});
    const matches = await runner.foldIn.similar(movieId, limit);
    if (!matches.length) return res.json({movieId, similar: []});
    const [rows] = await pool.query(
      `SELECT ${columns} ${movieJoin} WHERE m.movieId IN (?)`,
      [matches.map(item => item.movieId)]
    );
    const byId = new Map(rows.map(row => [row.movieId, row]));
    const similar = matches
      .map(item => byId.has(item.movieId) ? {...byId.get(item.movieId), similarity: Number(item.similarity.toFixed(4))} : null)
      .filter(Boolean);
    res.json({movieId, similar});
  });
  app.get('/api/movies/:movieId', async (req, res) => {
    const movieId = positiveId(req.params.movieId);
    if (!movieId) return res.status(400).json({error: '电影 ID 无效。'});
    const [movies] = await pool.execute(`SELECT ${columns} ${movieJoin} WHERE m.movieId=?`, [movieId]);
    if (!movies.length) return res.status(404).json({error: '电影不存在。'});
    res.json({movie: movies[0]});
  });
  app.get('/api/ratings', session, async (req, res) => {
    const [ratings] = await pool.execute(`SELECT ${columns},r.rating,r.updatedAt ${movieJoin} JOIN app_rating r ON r.movieId=m.movieId WHERE r.userId=? ORDER BY r.updatedAt DESC`, [req.user.userId]);
    res.json({ratings});
  });
  app.post('/api/ratings', session, async (req, res) => {
    const ratings = req.body?.ratings;
    if (!Array.isArray(ratings) || ratings.length < 1 || ratings.length > 50 || ratings.some(item => !item || !positiveId(item.movieId) || !validRating(item.rating)) || new Set(ratings.map(item => Number(item.movieId))).size !== ratings.length) return res.status(400).json({error: '请选择 1–50 部电影，评分为 0.5–5 分，间隔 0.5 分，电影不可重复。'});
    const [found] = await pool.query('SELECT movieId FROM movie WHERE movieId IN (?)', [ratings.map(item => Number(item.movieId))]);
    if (found.length !== ratings.length) return res.status(400).json({error: '包含不存在的电影。'});
    await transaction(pool, async connection => {
      await connection.execute('SELECT userId FROM app_user WHERE userId=? FOR UPDATE', [req.user.userId]);
      for (const item of ratings) await connection.execute('INSERT INTO app_rating(userId,movieId,rating) VALUES(?,?,?) ON DUPLICATE KEY UPDATE rating=VALUES(rating),updatedAt=CURRENT_TIMESTAMP', [req.user.userId, Number(item.movieId), item.rating]);
      await connection.execute('UPDATE app_user SET ratingVersion=ratingVersion+1 WHERE userId=?', [req.user.userId]);
    });
    res.json({success: true, saved: ratings.length});
    // Fire-and-forget push into the real-time sliding window stream hub
    pool.query(
      `SELECT m.movieId,m.title,m.genres,d.posterUrl,d.titleZh ${movieJoin} WHERE m.movieId IN (?)`,
      [ratings.map(item => Number(item.movieId))]
    ).then(([rows]) => {
      const byId = new Map(rows.map(row => [row.movieId, row]));
      const now = Date.now();
      for (const item of ratings) {
        const movie = byId.get(Number(item.movieId));
        if (!movie) continue;
        hub.ingest({
          userId: req.user.userId,
          movieId: movie.movieId,
          title: movie.title,
          titleZh: movie.titleZh,
          posterUrl: movie.posterUrl,
          genres: movie.genres,
          rating: Number(item.rating),
          eventTime: now,
          source: 'web',
        });
      }
    }).catch(() => {});
  });
  app.delete('/api/ratings/:movieId', session, async (req, res) => {
    const movieId = positiveId(req.params.movieId);
    if (!movieId) return res.status(400).json({error: '电影 ID 无效。'});
    const deleted = await transaction(pool, async connection => {
      await connection.execute('SELECT userId FROM app_user WHERE userId=? FOR UPDATE', [req.user.userId]);
      const [result] = await connection.execute('DELETE FROM app_rating WHERE userId=? AND movieId=?', [req.user.userId, movieId]);
      if (!result.affectedRows) return false;
      await connection.execute('UPDATE app_user SET ratingVersion=ratingVersion+1 WHERE userId=?', [req.user.userId]);
      return true;
    });
    if (!deleted) return res.status(404).json({error: '评分记录不存在。'});
    res.json({success: true, movieId});
  });
  app.get('/api/recommendations', async (req, res) => {
    const userId = positiveId(req.query.userId);
    if (!userId) return res.status(400).json({error: '请输入有效的正整数用户 ID。'});
    const [rows] = await pool.execute(`SELECT ${columns},r.rating AS rawPrediction FROM recommend_result r LEFT JOIN movie m ON m.movieId=r.movieId LEFT JOIN app_movie_metadata d ON d.movieId=r.movieId WHERE r.userId=? ORDER BY r.rating DESC,r.movieId ASC LIMIT 10`, [userId]);
    if (!rows.length) return res.status(404).json({error: '没有找到该用户的推荐结果，请尝试 1–610。'});
    const recommendations = rows.map(row => ({...row, rating: smoothPrediction(row.rawPrediction)}));
    res.json({userId, recommendations, source: 'historical'});
  });
  app.get('/api/me/recommendations', session, async (req, res) => {
    const [rows] = await pool.execute(`SELECT ${columns},r.prediction AS rawPrediction,r.jobId ${movieJoin} JOIN app_recommendation r ON r.movieId=m.movieId WHERE r.userId=? AND NOT EXISTS(SELECT 1 FROM app_rating p WHERE p.userId=r.userId AND p.movieId=r.movieId) ORDER BY r.prediction DESC,r.movieId LIMIT 10`, [req.user.userId]);
    let recommendations = rows.map(row => ({...row, rating: smoothPrediction(row.rawPrediction)}));
    if (recommendations.length && runner?.foldIn?.explain) {
      const [userRatings] = await pool.execute('SELECT movieId,rating FROM app_rating WHERE userId=?', [req.user.userId]);
      if (userRatings.length) {
        const explainMap = await runner.foldIn.explain(recommendations.map(item => item.movieId), userRatings);
        const anchorIds = [...new Set([...explainMap.values()].map(item => item.anchorMovieId))];
        if (anchorIds.length) {
          const [anchors] = await pool.query(
            'SELECT m.movieId,m.title,d.titleZh FROM movie m LEFT JOIN app_movie_metadata d ON d.movieId=m.movieId WHERE m.movieId IN (?)',
            [anchorIds]
          );
          const anchorById = new Map(anchors.map(row => [row.movieId, row]));
          recommendations = recommendations.map(rec => {
            const info = explainMap.get(rec.movieId);
            const anchor = info ? anchorById.get(info.anchorMovieId) : null;
            if (!info || !anchor) return rec;
            return {
              ...rec,
              reason: {
                movieId: anchor.movieId,
                title: anchor.title,
                titleZh: anchor.titleZh || null,
                userRating: info.userRating,
                similarity: Number(info.similarity.toFixed(4)),
              },
            };
          });
        }
      }
    }
    const [jobs] = await pool.execute('SELECT jobId,status,ratingVersion,error,createdAt,finishedAt FROM app_recommendation_job WHERE userId=? ORDER BY jobId DESC LIMIT 1', [req.user.userId]);
    let coldStart = [];
    if (!recommendations.length) {
      const [popular] = await pool.execute(
        `SELECT ${columns} ${movieJoin} WHERE COALESCE(d.ratingCount,0)>=50 AND NOT EXISTS(SELECT 1 FROM app_rating p WHERE p.userId=? AND p.movieId=m.movieId) ORDER BY COALESCE(d.averageRating,0) DESC,COALESCE(d.ratingCount,0) DESC,m.movieId ASC LIMIT 10`,
        [req.user.userId]
      );
      coldStart = popular;
    }
    res.json({recommendations, coldStart, job: jobs[0] || null, stale: recommendations.length > 0 && (!jobs.length || jobs[0].ratingVersion !== req.user.ratingVersion || jobs[0].status !== 'succeeded')});
  });
  app.get('/api/me/profile', session, async (req, res) => {
    const [rows] = await pool.execute(
      'SELECT r.rating,m.genres FROM app_rating r JOIN movie m ON m.movieId=r.movieId WHERE r.userId=?',
      [req.user.userId]
    );
    const totalRatings = rows.length;
    const distribution = [0, 0, 0, 0, 0];
    const genreAgg = new Map();
    let sum = 0;
    for (const row of rows) {
      const score = Number(row.rating);
      sum += score;
      const bucket = Math.min(5, Math.max(1, Math.round(score))) - 1;
      distribution[bucket]++;
      if (row.genres && row.genres !== '(no genres listed)') {
        for (const genre of row.genres.split('|')) {
          if (!genre || genre === 'IMAX') continue;
          const entry = genreAgg.get(genre) || {genre, label: GENRE_LABELS[genre] || genre, count: 0, weightSum: 0};
          entry.count++;
          entry.weightSum += score;
          genreAgg.set(genre, entry);
        }
      }
    }
    const rawGenres = [...genreAgg.values()]
      .sort((a, b) => (b.weightSum - a.weightSum) || (b.count - a.count))
      .slice(0, 6);
    const maxWeight = rawGenres.reduce((m, g) => Math.max(m, g.weightSum), 0) || 1;
    const topGenres = rawGenres.map(g => ({
      genre: g.genre,
      label: g.label,
      count: g.count,
      avgRating: Number((g.weightSum / g.count).toFixed(2)),
      score: Number((g.weightSum / maxWeight).toFixed(4)),
    }));
    res.json({
      totalRatings,
      averageRating: totalRatings ? Number((sum / totalRatings).toFixed(2)) : null,
      distribution,
      topGenres,
    });
  });
  app.get('/api/stream/snapshot', (req, res) => {
    res.json(hub.getSnapshot({foldIn: runner?.foldIn?.getStats?.() || null}));
  });
  app.get('/api/stream/events', (req, res) => {
    const unsubscribe = hub.subscribe(res, () => ({foldIn: runner?.foldIn?.getStats?.() || null}));
    req.on('close', unsubscribe);
  });
  app.post('/api/stream/simulator', (req, res) => {
    const action = req.body?.action;
    const rate = Number(req.body?.rate || 3);
    if (!['start', 'stop'].includes(action)) return res.status(400).json({error: '无效的模拟器控制指令。'});
    if (!Number.isFinite(rate) || rate < 1 || rate > 10) return res.status(400).json({error: '模拟速率需在 1–10 条/秒之间。'});
    const stats = action === 'start' ? hub.startSimulator(rate) : hub.stopSimulator();
    res.json({stats});
  });
  app.post('/api/stream/spark-batch', (req, res) => {
    const remote = req.socket?.remoteAddress || '';
    const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLocal) return res.status(403).json({error: '仅允许本机 Spark 流作业写入。'});
    if (!hub.ingestSparkBatch(req.body)) return res.status(400).json({error: '微批聚合格式无效。'});
    res.json({ok: true});
  });
  app.post('/api/stream/sgd/reset', (req, res) => {
    const foldIn = runner?.foldIn?.resetOnlineUpdates ? runner.foldIn.resetOnlineUpdates() : null;
    res.json({ok: true, foldIn});
  });
  app.get('/api/analytics/evaluation', async (req, res) => {
    if (!fs.existsSync(evalMetricsPath)) return res.status(404).json({error: '评估数据尚未生成，请运行 npm run algorithm:eval。'});
    const metrics = JSON.parse(fs.readFileSync(evalMetricsPath, 'utf8'));
    let live = {foldIn: runner?.foldIn?.getStats?.() || null};
    try {
      const [[metaStats]] = await pool.query(
        'SELECT COUNT(*) AS totalMovies, SUM(posterUrl IS NOT NULL) AS posterCount, SUM(titleZh IS NOT NULL) AS zhCount FROM app_movie_metadata'
      );
      const [[factorStats]] = await pool.query('SELECT COUNT(*) AS factorCount FROM app_item_factor');
      live = {
        ...live,
        totalMovies: Number(metaStats?.totalMovies || 0),
        posterCount: Number(metaStats?.posterCount || 0),
        zhCount: Number(metaStats?.zhCount || 0),
        factorCount: Number(factorStats?.factorCount || 0),
      };
    } catch {
      // Evaluation report stays readable even if DB is temporarily offline
    }
    res.json({...metrics, live});
  });
  app.post('/api/me/recommendations/refresh', session, async (req, res) => {
    const result = await transaction(pool, async connection => {
      const [users] = await connection.execute('SELECT ratingVersion FROM app_user WHERE userId=? FOR UPDATE', [req.user.userId]);
      const [active] = await connection.execute(
        "SELECT jobId,status FROM app_recommendation_job WHERE userId=? AND (status IN ('queued','running') OR (status='succeeded' AND ratingVersion=? AND finishedAt >= DATE_SUB(NOW(), INTERVAL 10 SECOND))) ORDER BY jobId DESC LIMIT 1",
        [req.user.userId, users[0].ratingVersion]
      );
      if (active.length) return active[0];
      const [ratings] = await connection.execute('SELECT movieId,rating FROM app_rating WHERE userId=?', [req.user.userId]);
      if (ratings.length < 3) return null;
      const [result] = await connection.execute("INSERT INTO app_recommendation_job(userId,ratingVersion,status) VALUES(?,?,'queued')", [req.user.userId, users[0].ratingVersion]);
      await connection.query('INSERT INTO app_training_rating(jobId,movieId,rating) VALUES ?', [ratings.map(item => [result.insertId, item.movieId, item.rating])]);
      return {jobId: result.insertId, status: 'queued'};
    });
    if (!result) return res.status(400).json({error: '请先为至少 3 部电影评分，再生成个性化推荐。'});
    runner.wake();
    res.status(202).json(result);
  });
  app.get('/api/jobs/:jobId', session, async (req, res) => {
    const jobId = positiveId(req.params.jobId);
    if (!jobId) return res.status(400).json({error: '任务 ID 无效。'});
    const [jobs] = await pool.execute('SELECT jobId,status,error,createdAt,finishedAt FROM app_recommendation_job WHERE jobId=? AND userId=?', [jobId, req.user.userId]);
    if (!jobs.length) return res.status(404).json({error: '任务不存在。'});
    res.json({job: jobs[0]});
  });
  app.use((req, res) => res.status(404).json({error: '接口不存在。'}));
  app.use((error, req, res, next) => {
    console.error('API error:', error.code || error.name);
    if (error.type === 'entity.parse.failed') return res.status(400).json({error: '请求 JSON 格式无效。'});
    if (error.type === 'entity.too.large') return res.status(413).json({error: '请求数据过大。'});
    res.status(503).json({error: '暂时无法访问数据，请检查 SSH 隧道和 MySQL 服务。'});
  });
  return app;
}
module.exports = {createApp, smoothPrediction};
