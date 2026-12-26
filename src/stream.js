// Real-time rating stream hub:
// - Maintains a 5-minute sliding window over live web ratings & replay events
// - Tracks 60-second per-second throughput, rank deltas, genre heat & recent event log
// - Streams snapshots to browsers over Server-Sent Events (SSE)
// - Optional TCP JSON-line bridge for Spark Structured Streaming (RatingStreamProcessor.scala)
// - Accepts aggregated micro-batches posted back from Spark via ingestSparkBatch()

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const {parse} = require('csv-parse/sync');

const WINDOW_MS = 5 * 60 * 1000;
const THROUGHPUT_BUCKETS = 60;
const MAX_RECENT_EVENTS = 20;
const MAX_WINDOW_EVENTS = 20000;
const SPARK_TIMEOUT_MS = 30000;

const GENRE_LABELS = {
  Action: '动作',
  Adventure: '冒险',
  Animation: '动画',
  Children: '儿童',
  Comedy: '喜剧',
  Crime: '犯罪',
  Documentary: '纪录片',
  Drama: '剧情',
  Fantasy: '奇幻',
  'Film-Noir': '黑色电影',
  Horror: '恐怖',
  IMAX: 'IMAX',
  Musical: '音乐',
  Mystery: '悬疑',
  Romance: '爱情',
  'Sci-Fi': '科幻',
  Thriller: '惊悚',
  War: '战争',
  Western: '西部',
};

function createStreamHub(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, '../data/ml-latest-small');
  const windowMs = Number(options.windowMs) || WINDOW_MS;
  const lookupMovieMeta = typeof options.lookupMovieMeta === 'function' ? options.lookupMovieMeta : null;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  let defaultExtraStatsProvider = typeof options.extraStatsProvider === 'function' ? options.extraStatsProvider : null;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();

  let events = [];
  let recentEvents = [];
  let totalEvents = 0;
  let prevRankMap = new Map();
  let lastRankSnapshotAt = 0;
  const secondCounts = new Map(); // epochSec -> count

  // Optional Spark Structured Streaming micro-batch state
  let sparkBatch = null;
  let sparkLastSeenAt = 0;

  // SSE clients & simulator state
  const clients = new Set();
  const tcpSockets = new Set();
  let tcpServer = null;
  let simulatorTimer = null;
  let broadcastTimer = null;
  let simulatorRate = 3;
  let replayPool = null; // lazy-loaded [{userId, movieId, title, genres, rating}]
  let replayMoviesById = null;
  let metaCache = new Map();

  function loadReplayPool() {
    if (replayPool) return replayPool;
    const moviesPath = path.join(dataDir, 'movies.csv');
    const ratingsPath = path.join(dataDir, 'ratings.csv');
    if (!fs.existsSync(moviesPath) || !fs.existsSync(ratingsPath)) {
      replayPool = [];
      replayMoviesById = new Map();
      return replayPool;
    }
    const movies = parse(fs.readFileSync(moviesPath), {columns: true, bom: true, skip_empty_lines: true});
    const ratings = parse(fs.readFileSync(ratingsPath), {columns: true, bom: true, skip_empty_lines: true});
    const counts = new Map();
    for (const r of ratings) counts.set(r.movieId, (counts.get(r.movieId) || 0) + 1);
    const topIds = new Set(
      [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2000)
        .map(([id]) => id)
    );
    replayMoviesById = new Map();
    for (const m of movies) {
      replayMoviesById.set(Number(m.movieId), {
        movieId: Number(m.movieId),
        title: m.title,
        genres: m.genres || '',
      });
    }
    replayPool = [];
    for (const r of ratings) {
      if (!topIds.has(r.movieId)) continue;
      const movie = replayMoviesById.get(Number(r.movieId));
      if (!movie) continue;
      replayPool.push({
        userId: Number(r.userId),
        movieId: movie.movieId,
        title: movie.title,
        genres: movie.genres,
        rating: Number(r.rating),
      });
    }
    return replayPool;
  }

  function pruneWindow(now) {
    const cutoff = now - windowMs;
    if (events.length && events[0].eventTime < cutoff) {
      let firstValid = 0;
      while (firstValid < events.length && events[firstValid].eventTime < cutoff) firstValid++;
      if (firstValid > 0) events = events.slice(firstValid);
    }
    if (events.length > MAX_WINDOW_EVENTS) {
      events = events.slice(events.length - MAX_WINDOW_EVENTS);
    }
    const secCutoff = Math.floor(now / 1000) - THROUGHPUT_BUCKETS - 5;
    for (const sec of secondCounts.keys()) {
      if (sec < secCutoff) secondCounts.delete(sec);
    }
  }

  function ingest(raw) {
    if (!raw || !Number.isFinite(Number(raw.movieId)) || !Number.isFinite(Number(raw.rating))) return null;
    const now = nowFn();
    const eventTime = Number.isFinite(Number(raw.eventTime)) ? Number(raw.eventTime) : now;
    const event = {
      id: `${now}-${totalEvents + 1}`,
      userId: Number(raw.userId) || 0,
      movieId: Number(raw.movieId),
      title: String(raw.title || `Movie #${raw.movieId}`),
      titleZh: raw.titleZh || null,
      posterUrl: raw.posterUrl || null,
      genres: String(raw.genres || ''),
      rating: Number(raw.rating),
      eventTime,
      source: raw.source === 'web' ? 'web' : 'replay',
    };
    totalEvents++;
    events.push(event);
    const sec = Math.floor(eventTime / 1000);
    secondCounts.set(sec, (secondCounts.get(sec) || 0) + 1);
    recentEvents.unshift(event);
    if (recentEvents.length > MAX_RECENT_EVENTS) recentEvents.length = MAX_RECENT_EVENTS;
    pruneWindow(now);

    if (typeof onEvent === 'function') {
      try { onEvent(event); } catch {}
    }

    if (tcpSockets.size) {
      const line = JSON.stringify({
        userId: event.userId,
        movieId: event.movieId,
        rating: event.rating,
        genres: event.genres,
        eventTime: event.eventTime,
      }) + '\n';
      for (const socket of tcpSockets) {
        if (!socket.destroyed) socket.write(line);
      }
    }
    return event;
  }

  function ingestSparkBatch(batch) {
    if (!batch || !Array.isArray(batch.trendingMovies)) return false;
    // A legacy Spark job may mix windows. Keep the last valid snapshot
    // and let it expire normally instead of publishing a partial top ten.
    const seen = new Set();
    for (const row of batch.trendingMovies) {
      const id = Number(row?.movieId);
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return false;
      seen.add(id);
    }
    sparkBatch = batch;
    sparkLastSeenAt = nowFn();
    return true;
  }

  function computeTrending(now, baseItems) {
    const ranked = baseItems.slice(0, 10).map((item, idx) => {
      const rank = idx + 1;
      const prevRank = prevRankMap.get(item.movieId);
      const rankDelta = prevRank === undefined ? null : prevRank - rank;
      return {...item, rank, rankDelta};
    });
    if (now - lastRankSnapshotAt >= 3000) {
      const nextMap = new Map();
      ranked.forEach(item => nextMap.set(item.movieId, item.rank));
      prevRankMap = nextMap;
      lastRankSnapshotAt = now;
    }
    return ranked;
  }

  function getSnapshot(extraStats = {}) {
    const now = nowFn();
    pruneWindow(now);

    const movieStats = new Map();
    const genreStats = new Map();
    for (const e of events) {
      let m = movieStats.get(e.movieId);
      if (!m) {
        m = {
          movieId: e.movieId,
          title: e.title,
          titleZh: e.titleZh,
          posterUrl: e.posterUrl,
          genres: e.genres,
          eventCount: 0,
          ratingSum: 0,
          lastEventTime: e.eventTime,
        };
        movieStats.set(e.movieId, m);
      } else {
        if (e.titleZh && !m.titleZh) m.titleZh = e.titleZh;
        if (e.posterUrl && !m.posterUrl) m.posterUrl = e.posterUrl;
        if (e.eventTime > m.lastEventTime) m.lastEventTime = e.eventTime;
      }
      m.eventCount++;
      m.ratingSum += e.rating;

      if (e.genres && e.genres !== '(no genres listed)') {
        for (const g of e.genres.split('|')) {
          if (!g) continue;
          let gs = genreStats.get(g);
          if (!gs) {
            gs = {genre: g, label: GENRE_LABELS[g] || g, eventCount: 0, ratingSum: 0};
            genreStats.set(g, gs);
          }
          gs.eventCount++;
          gs.ratingSum += e.rating;
        }
      }
    }

    const sparkConnected = sparkBatch !== null && now - sparkLastSeenAt < SPARK_TIMEOUT_MS;
    let baseTrending;
    if (sparkConnected && sparkBatch.trendingMovies.length) {
      baseTrending = sparkBatch.trendingMovies.map(row => {
        const local = movieStats.get(Number(row.movieId));
        const cached = metaCache.get(Number(row.movieId));
        const fallback = replayMoviesById?.get(Number(row.movieId));
        return {
          movieId: Number(row.movieId),
          title: local?.title || cached?.title || fallback?.title || `Movie #${row.movieId}`,
          titleZh: local?.titleZh || cached?.titleZh || null,
          posterUrl: local?.posterUrl || cached?.posterUrl || null,
          genres: local?.genres || cached?.genres || fallback?.genres || '',
          eventCount: Number(row.eventCount) || 0,
          avgRating: Number(row.avgRating) || 0,
        };
      });
    } else {
      baseTrending = [...movieStats.values()]
        .map(m => ({
          movieId: m.movieId,
          title: m.title,
          titleZh: m.titleZh,
          posterUrl: m.posterUrl,
          genres: m.genres,
          eventCount: m.eventCount,
          avgRating: m.eventCount ? m.ratingSum / m.eventCount : 0,
        }))
        .sort((a, b) => (b.eventCount - a.eventCount) || (b.avgRating - a.avgRating) || (a.movieId - b.movieId));
    }

    const trendingMovies = computeTrending(now, baseTrending);

    const totalGenreHits = [...genreStats.values()].reduce((sum, g) => sum + g.eventCount, 0) || 1;
    const genreHeat = [...genreStats.values()]
      .sort((a, b) => b.eventCount - a.eventCount)
      .slice(0, 8)
      .map(g => ({
        genre: g.genre,
        label: g.label,
        eventCount: g.eventCount,
        avgRating: g.eventCount ? g.ratingSum / g.eventCount : 0,
        share: g.eventCount / totalGenreHits,
      }));

    const currentSec = Math.floor(now / 1000);
    const throughput = [];
    let recent5s = 0;
    for (let i = THROUGHPUT_BUCKETS - 1; i >= 0; i--) {
      const sec = currentSec - i;
      const count = secondCounts.get(sec) || 0;
      throughput.push({t: sec * 1000, count});
      if (i < 5) recent5s += count;
    }
    const eps = Number((recent5s / 5).toFixed(1));

    return {
      stats: {
        totalEvents,
        windowEvents: events.length,
        eps,
        windowSeconds: Math.round(windowMs / 1000),
        activeMovies: movieStats.size,
        simulatorRunning: simulatorTimer !== null,
        rate: simulatorRate,
        sparkConnected,
        engineLabel: sparkConnected ? 'Spark Structured Streaming' : 'Node 滑动窗口 (5min)',
        ...extraStats,
      },
      throughput,
      trendingMovies,
      genreHeat,
      recentEvents,
    };
  }

  async function emitSimulatedEvent() {
    const pool = loadReplayPool();
    if (!pool.length) return;
    const sample = pool[Math.floor(Math.random() * pool.length)];
    let meta = metaCache.get(sample.movieId);
    if (!meta && lookupMovieMeta) {
      try {
        const fetched = await lookupMovieMeta(sample.movieId);
        if (fetched) {
          meta = fetched;
          if (metaCache.size > 3000) metaCache.clear();
          metaCache.set(sample.movieId, meta);
        }
      } catch {
        // Keep streaming even if DB metadata lookup fails transiently
      }
    }
    ingest({
      userId: sample.userId,
      movieId: sample.movieId,
      title: meta?.title || sample.title,
      titleZh: meta?.titleZh || null,
      posterUrl: meta?.posterUrl || null,
      genres: meta?.genres || sample.genres,
      rating: sample.rating,
      eventTime: nowFn(),
      source: 'replay',
    });
  }

  function startSimulator(rate = simulatorRate) {
    const clamped = Math.min(10, Math.max(1, Math.round(Number(rate) || 3)));
    simulatorRate = clamped;
    if (simulatorTimer) clearInterval(simulatorTimer);
    // Warm the pool immediately and emit one instant burst so the UI feels alive on start
    loadReplayPool();
    const intervalMs = Math.max(100, Math.round(1000 / simulatorRate));
    simulatorTimer = setInterval(() => {
      emitSimulatedEvent().catch(() => {});
    }, intervalMs);
    simulatorTimer.unref();
    emitSimulatedEvent().catch(() => {});
    return getSnapshot().stats;
  }

  function stopSimulator() {
    if (simulatorTimer) {
      clearInterval(simulatorTimer);
      simulatorTimer = null;
    }
    return getSnapshot().stats;
  }

  function ensureBroadcastLoop() {
    if (broadcastTimer) return;
    broadcastTimer = setInterval(() => {
      if (!clients.size) return;
      const extra = typeof defaultExtraStatsProvider === 'function' ? defaultExtraStatsProvider() : {};
      const payload = `data: ${JSON.stringify(getSnapshot(extra))}\n\n`;
      for (const res of clients) {
        try {
          res.write(payload);
        } catch {
          clients.delete(res);
        }
      }
    }, 1000);
    broadcastTimer.unref();
  }

  function subscribe(res, extraStatsProvider) {
    if (typeof extraStatsProvider === 'function') defaultExtraStatsProvider = extraStatsProvider;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const extra = typeof defaultExtraStatsProvider === 'function' ? defaultExtraStatsProvider() : {};
    res.write(`data: ${JSON.stringify(getSnapshot(extra))}\n\n`);
    clients.add(res);
    ensureBroadcastLoop();
    const unsubscribe = () => {
      clients.delete(res);
      if (!clients.size && broadcastTimer) {
        clearInterval(broadcastTimer);
        broadcastTimer = null;
      }
    };
    return unsubscribe;
  }

  function startTcpBridge(port) {
    if (tcpServer || !port) return null;
    tcpServer = net.createServer(socket => {
      tcpSockets.add(socket);
      socket.on('close', () => tcpSockets.delete(socket));
      socket.on('error', () => tcpSockets.delete(socket));
    });
    tcpServer.on('error', error => {
      console.error('Stream TCP bridge error:', error.message);
    });
    tcpServer.listen(port, '127.0.0.1', () => {
      console.log(`Spark stream socket bridge: tcp://127.0.0.1:${port}`);
    });
    tcpServer.unref();
    return tcpServer;
  }

  function close() {
    stopSimulator();
    if (broadcastTimer) {
      clearInterval(broadcastTimer);
      broadcastTimer = null;
    }
    for (const res of clients) {
      try { res.end(); } catch {}
    }
    clients.clear();
    for (const socket of tcpSockets) {
      try { socket.destroy(); } catch {}
    }
    tcpSockets.clear();
    if (tcpServer) {
      tcpServer.close();
      tcpServer = null;
    }
  }

  return {
    ingest,
    ingestSparkBatch,
    getSnapshot,
    startSimulator,
    stopSimulator,
    subscribe,
    startTcpBridge,
    close,
  };
}

module.exports = {createStreamHub, GENRE_LABELS};
