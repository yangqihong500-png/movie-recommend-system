// Online ALS Fold-in inference: computes exact user latent vector via
// closed-form Ridge Regression against Spark-trained movie itemFactors:
//   (Q_u^T Q_u + regParam * n_u * I) * p_u = Q_u^T * r_u
// Also powers explainable recommendation reasons and Item-to-Item similarity search.

const DEFAULT_REG_PARAM = 0.2;
const DEFAULT_MIN_RATING_COUNT = 10;
const CACHE_TTL_MS = 60 * 60 * 1000;

function solveLinearSystem(matrix, rhs) {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    if (pivot !== col) [a[col], a[pivot]] = [a[pivot], a[col]];
    const diag = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= diag;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) a[row][j] -= factor * a[col][j];
    }
  }
  return a.map(row => row[n]);
}

function inferUserFactors(ratedItems, regParam = DEFAULT_REG_PARAM) {
  if (!ratedItems.length) return null;
  const rank = ratedItems[0].vec.length;
  const count = ratedItems.length;
  const lambda = regParam * count;
  const ata = Array.from({length: rank}, () => new Array(rank).fill(0));
  const atr = new Array(rank).fill(0);

  for (const {vec, rating} of ratedItems) {
    for (let i = 0; i < rank; i++) {
      const vi = vec[i];
      atr[i] += vi * rating;
      for (let j = i; j < rank; j++) ata[i][j] += vi * vec[j];
    }
  }
  for (let i = 0; i < rank; i++) {
    ata[i][i] += lambda;
    for (let j = 0; j < i; j++) ata[i][j] = ata[j][i];
  }
  return solveLinearSystem(ata, atr);
}

function scoreCandidates(userVec, allItems, seenIds, {minRatingCount = DEFAULT_MIN_RATING_COUNT, limit = 10} = {}) {
  const scored = [];
  const rank = userVec.length;
  for (const item of allItems) {
    if (item.ratingCount < minRatingCount || seenIds.has(item.movieId)) continue;
    const vec = item.vec;
    let dot = 0;
    for (let k = 0; k < rank; k++) dot += userVec[k] * vec[k];
    if (Number.isFinite(dot) && Math.abs(dot) < 1000) scored.push({movieId: item.movieId, prediction: dot});
  }
  scored.sort((a, b) => (b.prediction - a.prediction) || (a.movieId - b.movieId));
  return scored.slice(0, limit);
}

function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length || !vecA.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-12) return 0;
  return dot / denom;
}

function explainRecommendations(recommendedIds, userRatings, byId) {
  const result = new Map();
  if (!recommendedIds.length || !userRatings.length || !byId) return result;

  const withVec = userRatings
    .map(r => {
      const id = Number(r.movieId);
      const entry = byId.get(id);
      return entry ? {movieId: id, rating: Number(r.rating), vec: entry.vec} : null;
    })
    .filter(Boolean);
  if (!withVec.length) return result;

  const liked = withVec.filter(item => item.rating >= 3.5);
  const anchors = liked.length ? liked : withVec;

  for (const rawId of recommendedIds) {
    const movieId = Number(rawId);
    const target = byId.get(movieId);
    if (!target) continue;
    let best = null;
    let bestScore = -Infinity;
    for (const anchor of anchors) {
      if (anchor.movieId === movieId) continue;
      const sim = cosineSimilarity(target.vec, anchor.vec);
      if (sim <= 0) continue;
      const weighted = anchor.rating * sim;
      if (weighted > bestScore) {
        bestScore = weighted;
        best = {
          anchorMovieId: anchor.movieId,
          userRating: anchor.rating,
          similarity: Math.min(1, Math.max(0, sim)),
        };
      }
    }
    if (best) result.set(movieId, best);
  }
  return result;
}

function findSimilarMovies(movieId, items, byId, {minRatingCount = DEFAULT_MIN_RATING_COUNT, limit = 4} = {}) {
  const targetId = Number(movieId);
  const target = byId?.get(targetId);
  if (!target || !items?.length) return [];
  const scored = [];
  for (const item of items) {
    if (item.movieId === targetId || item.ratingCount < minRatingCount) continue;
    const sim = cosineSimilarity(target.vec, item.vec);
    if (sim > 0 && Number.isFinite(sim)) {
      scored.push({movieId: item.movieId, similarity: Math.min(1, sim)});
    }
  }
  scored.sort((a, b) => (b.similarity - a.similarity) || (a.movieId - b.movieId));
  return scored.slice(0, limit);
}

function parseFactorRow(row) {
  const vec = String(row.factors).split(',').map(Number);
  if (!vec.length || vec.some(v => !Number.isFinite(v))) return null;
  return {movieId: row.movieId, ratingCount: row.ratingCount, vec};
}

function clampValue(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function applyOnlineSgdStep(userVec, itemVec, rating, {lr = 0.015, regParam = DEFAULT_REG_PARAM, baseVec = null, maxDrift = 0.5} = {}) {
  const start = performance.now();
  const rank = itemVec.length;
  let pred = 0;
  for (let k = 0; k < rank; k++) pred += userVec[k] * itemVec[k];
  const error = clampValue(Number(rating) - pred, -4, 4);
  const nextUser = new Array(rank);
  const nextItem = new Array(rank);

  for (let k = 0; k < rank; k++) {
    const pk = userVec[k];
    const qk = itemVec[k];
    const uNext = pk + lr * (error * qk - regParam * pk);
    const qNext = qk + lr * (error * pk - regParam * qk);
    nextUser[k] = Number.isFinite(uNext) ? uNext : pk;
    nextItem[k] = Number.isFinite(qNext) ? qNext : qk;
  }

  let drift = 0;
  if (baseVec && baseVec.length === rank && maxDrift > 0) {
    let sq = 0;
    for (let k = 0; k < rank; k++) {
      const d = nextItem[k] - baseVec[k];
      sq += d * d;
    }
    drift = Math.sqrt(sq);
    if (drift > maxDrift) {
      const scale = maxDrift / drift;
      for (let k = 0; k < rank; k++) {
        nextItem[k] = baseVec[k] + (nextItem[k] - baseVec[k]) * scale;
      }
      drift = maxDrift;
    }
  }
  const stepMs = performance.now() - start;
  return {userVec: nextUser, itemVec: nextItem, error, drift, stepMs};
}

function createFoldInEngine(pool) {
  let cache = null;
  let loadedAt = 0;
  let inflight = null;
  let inferCount = 0;
  let totalInferMs = 0;
  let lastInferMs = null;

  // Online SGD state for real-time item latent factor fine-tuning
  const MAX_ONLINE_USERS = 2000;
  const onlineUsers = new Map();
  let sgdUpdateCount = 0;
  let totalSgdMs = 0;
  let lastSgdError = null;
  let lastSgdMovieId = null;
  let updatedMovieIds = new Set();

  function setOnlineUser(userId, vec) {
    const id = Number(userId);
    if (!Number.isFinite(id) || id <= 0 || !vec) return;
    if (onlineUsers.has(id)) onlineUsers.delete(id);
    onlineUsers.set(id, [...vec]);
    if (onlineUsers.size > MAX_ONLINE_USERS) {
      const oldestKey = onlineUsers.keys().next().value;
      onlineUsers.delete(oldestKey);
    }
  }

  async function loadFactors() {
    if (cache && Date.now() - loadedAt < CACHE_TTL_MS) return cache;
    if (inflight) return inflight;
    inflight = (async () => {
      const [rows] = await pool.query(
        'SELECT movieId, ratingCount, factors FROM app_item_factor WHERE ratingCount >= ?',
        [DEFAULT_MIN_RATING_COUNT]
      );
      if (!rows.length) return null;
      const items = [];
      const byId = new Map();
      for (const row of rows) {
        const entry = parseFactorRow(row);
        if (!entry) continue;
        entry.baseVec = [...entry.vec];
        entry.sgdUpdates = 0;
        entry.drift = 0;
        items.push(entry);
        byId.set(entry.movieId, entry);
      }
      if (!items.length) return null;
      cache = {items, byId};
      loadedAt = Date.now();
      return cache;
    })();
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }

  async function fetchMissingByIds(ids, baseMap) {
    const missing = [...new Set(ids.map(Number).filter(id => id > 0 && !baseMap.has(id)))];
    if (!missing.length) return baseMap;
    const merged = new Map(baseMap);
    const [extraRows] = await pool.query(
      'SELECT movieId, ratingCount, factors FROM app_item_factor WHERE movieId IN (?)',
      [missing]
    );
    for (const row of extraRows) {
      const entry = parseFactorRow(row);
      if (entry) merged.set(entry.movieId, entry);
    }
    return merged;
  }

  async function recommend(userRatings, options = {}) {
    const store = await loadFactors();
    if (!store) return null;
    const seenIds = new Set(userRatings.map(r => Number(r.movieId)));
    const factorMap = await fetchMissingByIds(userRatings.map(r => r.movieId), store.byId);
    const matched = [];
    for (const r of userRatings) {
      const entry = factorMap.get(Number(r.movieId));
      if (entry) matched.push({vec: entry.vec, rating: Number(r.rating)});
    }
    if (!matched.length) return null;

    const start = performance.now();
    const userVec = inferUserFactors(matched, options.regParam);
    if (!userVec) return null;
    if (options.userId) setOnlineUser(options.userId, userVec);
    const top = scoreCandidates(userVec, store.items, seenIds, options);
    const elapsed = performance.now() - start;
    inferCount++;
    totalInferMs += elapsed;
    lastInferMs = Number(elapsed.toFixed(2));
    return top.length ? top : null;
  }

  function updateFromStreamEvent(event) {
    if (!cache) {
      warm();
      return null;
    }
    if (!event) return null;
    const movieId = Number(event.movieId);
    const rating = Number(event.rating);
    if (!Number.isFinite(movieId) || !Number.isFinite(rating) || rating < 0.5 || rating > 5.0) return null;
    const item = cache.byId.get(movieId);
    if (!item || !item.baseVec) return null;

    const userId = Number(event.userId);
    let userVec = Number.isFinite(userId) && userId > 0 ? onlineUsers.get(userId) : null;
    if (!userVec) {
      userVec = inferUserFactors([{vec: item.vec, rating}], DEFAULT_REG_PARAM);
      if (!userVec) return null;
    }

    const lr = 0.015 / Math.sqrt(1 + (item.sgdUpdates || 0) / 20);
    const res = applyOnlineSgdStep(userVec, item.vec, rating, {
      lr,
      regParam: DEFAULT_REG_PARAM,
      baseVec: item.baseVec,
      maxDrift: 0.5,
    });
    item.vec = res.itemVec;
    item.sgdUpdates = (item.sgdUpdates || 0) + 1;
    item.drift = res.drift;
    if (Number.isFinite(userId) && userId > 0) setOnlineUser(userId, res.userVec);

    sgdUpdateCount++;
    totalSgdMs += res.stepMs;
    lastSgdError = Number(res.error.toFixed(4));
    lastSgdMovieId = movieId;
    updatedMovieIds.add(movieId);
    return {movieId, lr, error: lastSgdError, drift: Number(res.drift.toFixed(4)), updates: sgdUpdateCount};
  }

  function resetOnlineUpdates() {
    if (cache) {
      for (const item of cache.items) {
        if (item.baseVec) item.vec = [...item.baseVec];
        item.sgdUpdates = 0;
        item.drift = 0;
      }
    }
    onlineUsers.clear();
    sgdUpdateCount = 0;
    totalSgdMs = 0;
    lastSgdError = null;
    lastSgdMovieId = null;
    updatedMovieIds = new Set();
    return getStats();
  }

  async function explain(recommendedIds, userRatings) {
    const store = await loadFactors();
    if (!store || !recommendedIds.length || !userRatings.length) return new Map();
    const needed = [...recommendedIds, ...userRatings.map(r => r.movieId)];
    const factorMap = await fetchMissingByIds(needed, store.byId);
    return explainRecommendations(recommendedIds, userRatings, factorMap);
  }

  async function similar(movieId, limit = 4) {
    const store = await loadFactors();
    if (!store) return [];
    const targetId = Number(movieId);
    const factorMap = await fetchMissingByIds([targetId], store.byId);
    return findSimilarMovies(targetId, store.items, factorMap, {
      minRatingCount: DEFAULT_MIN_RATING_COUNT,
      limit: Math.min(12, Math.max(1, Number(limit) || 4)),
    });
  }

  function getStats() {
    let driftSum = 0;
    let driftCount = 0;
    if (cache && updatedMovieIds.size) {
      for (const id of updatedMovieIds) {
        const entry = cache.byId.get(id);
        if (entry) {
          driftSum += entry.drift || 0;
          driftCount++;
        }
      }
    }
    return {
      ready: cache !== null,
      cachedItems: cache ? cache.items.length : 0,
      lastMs: lastInferMs,
      avgMs: inferCount ? Number((totalInferMs / inferCount).toFixed(2)) : null,
      count: inferCount,
      sgd: {
        enabled: true,
        updates: sgdUpdateCount,
        updatedMovies: updatedMovieIds.size,
        avgStepMs: sgdUpdateCount ? Number((totalSgdMs / sgdUpdateCount).toFixed(4)) : 0,
        lastError: lastSgdError,
        avgDrift: driftCount ? Number((driftSum / driftCount).toFixed(4)) : 0,
        lastMovieId: lastSgdMovieId,
      },
    };
  }

  function warm() {
    return loadFactors().catch(error => console.error('Fold-in warmup:', error.code || error.message));
  }

  function invalidate() {
    cache = null;
    loadedAt = 0;
    onlineUsers.clear();
    sgdUpdateCount = 0;
    totalSgdMs = 0;
    lastSgdError = null;
    lastSgdMovieId = null;
    updatedMovieIds = new Set();
  }

  return {recommend, explain, similar, updateFromStreamEvent, resetOnlineUpdates, getStats, warm, invalidate};
}

module.exports = {
  solveLinearSystem,
  inferUserFactors,
  scoreCandidates,
  cosineSimilarity,
  explainRecommendations,
  findSimilarMovies,
  applyOnlineSgdStep,
  createFoldInEngine,
};
