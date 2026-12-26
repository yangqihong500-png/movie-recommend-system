require('dotenv').config({quiet: true});
const fs = require('node:fs');
const path = require('node:path');
const {parse} = require('csv-parse/sync');
const {pool} = require('../src/db');

const API_BASE = (process.env.TMDB_API_BASE || 'https://api.themoviedb.org/3').replace(/\/$/, '');
const IMAGE_BASE = (process.env.TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p/w342').replace(/\/$/, '');
const ACCESS_TOKEN = (process.env.TMDB_ACCESS_TOKEN || '').trim();
const API_KEY = (process.env.TMDB_API_KEY || '').trim();

function parseArgs(argv) {
  const options = {limit: 500, concurrency: 6, force: false};
  for (const arg of argv) {
    if (arg === '--force') options.force = true;
    else if (arg === '--all') options.limit = 100000;
    else if (arg.startsWith('--limit=')) options.limit = Math.max(1, Number(arg.slice(8)) || 500);
    else if (arg.startsWith('--concurrency=')) options.concurrency = Math.min(16, Math.max(1, Number(arg.slice(14)) || 6));
  }
  return options;
}

function loadTmdbLinks() {
  const directory = process.env.MOVIELENS_DIR || path.join(__dirname, '../data/ml-latest-small');
  const rows = parse(fs.readFileSync(path.join(directory, 'links.csv')), {columns: true, bom: true, skip_empty_lines: true});
  return new Map(rows.filter(r => r.tmdbId).map(r => [Number(r.movieId), String(r.tmdbId).trim()]));
}

async function tmdbGet(tmdbId, language, attempt = 0) {
  const url = new URL(`${API_BASE}/movie/${encodeURIComponent(tmdbId)}`);
  url.searchParams.set('language', language);
  const headers = {Accept: 'application/json'};
  if (ACCESS_TOKEN) headers.Authorization = `Bearer ${ACCESS_TOKEN}`;
  else url.searchParams.set('api_key', API_KEY);

  const response = await fetch(url, {headers, signal: AbortSignal.timeout(12000)});
  if (response.status === 404) return null;
  if ((response.status === 429 || response.status >= 500) && attempt < 3) {
    const retryAfter = Number(response.headers.get('retry-after')) || (attempt + 1) * 1.5;
    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
    return tmdbGet(tmdbId, language, attempt + 1);
  }
  if (!response.ok) throw new Error(`TMDB HTTP ${response.status} (tmdbId=${tmdbId})`);
  return response.json();
}

async function fetchMovieMeta(tmdbId) {
  const zh = await tmdbGet(tmdbId, 'zh-CN');
  if (!zh) return null;
  let posterPath = zh.poster_path || null;
  let overview = (zh.overview || '').trim() || null;
  const titleZh = (zh.title || '').trim() || null;

  if (!posterPath || !overview) {
    const en = await tmdbGet(tmdbId, 'en-US').catch(() => null);
    if (en) {
      if (!posterPath && en.poster_path) posterPath = en.poster_path;
      if (!overview && en.overview) overview = en.overview.trim() || null;
    }
  }
  return {
    posterUrl: posterPath ? `${IMAGE_BASE}${posterPath}` : null,
    titleZh,
    overview,
  };
}

(async () => {
  if (!ACCESS_TOKEN && !API_KEY) {
    console.error('未检测到 TMDB 凭证。请在 .env 中配置 TMDB_API_KEY（v3 API Key）或 TMDB_ACCESS_TOKEN（v4 Read Access Token）后再运行。');
    console.error('免费申请地址：https://www.themoviedb.org/settings/api');
    process.exitCode = 1;
    return;
  }

  const {limit, concurrency, force} = parseArgs(process.argv.slice(2));
  const linkMap = loadTmdbLinks();

  const where = force ? '' : 'WHERE (d.posterUrl IS NULL OR d.titleZh IS NULL)';
  const [rows] = await pool.query(
    `SELECT d.movieId, d.tmdbId, d.ratingCount FROM app_movie_metadata d ${where}
     ORDER BY
       (EXISTS(SELECT 1 FROM app_recommendation r WHERE r.movieId=d.movieId)
        OR EXISTS(SELECT 1 FROM app_rating u WHERE u.movieId=d.movieId)
        OR EXISTS(SELECT 1 FROM recommend_result h WHERE h.movieId=d.movieId AND h.userId<=10)) DESC,
       COALESCE(d.ratingCount, 0) DESC, d.movieId ASC
     LIMIT ?`,
    [limit]
  );

  const targets = rows
    .map(row => ({movieId: row.movieId, tmdbId: row.tmdbId || linkMap.get(row.movieId) || null}))
    .filter(item => item.tmdbId);

  if (!targets.length) {
    console.log('没有需要补充的电影元数据。');
    return;
  }

  console.log(`准备从 TMDB 拉取 ${targets.length} 部热门电影的海报与中文资料（并发 ${concurrency}）…`);
  let index = 0;
  let updated = 0;
  let missed = 0;
  let failed = 0;

  async function worker() {
    while (index < targets.length) {
      const current = targets[index++];
      try {
        const meta = await fetchMovieMeta(current.tmdbId);
        if (!meta || (!meta.posterUrl && !meta.titleZh && !meta.overview)) {
          missed++;
        } else {
          await pool.execute(
            'UPDATE app_movie_metadata SET tmdbId=?, posterUrl=COALESCE(?, posterUrl), titleZh=COALESCE(?, titleZh), overview=COALESCE(?, overview) WHERE movieId=?',
            [current.tmdbId, meta.posterUrl, meta.titleZh, meta.overview, current.movieId]
          );
          updated++;
        }
      } catch (error) {
        failed++;
        if (failed <= 5) console.error(`movieId=${current.movieId} 失败: ${error.message}`);
      }
      const done = updated + missed + failed;
      if (done % 25 === 0 || done === targets.length) {
        console.log(`进度 ${done}/${targets.length}：成功 ${updated}，无记录 ${missed}，失败 ${failed}`);
      }
    }
  }

  await Promise.all(Array.from({length: concurrency}, worker));
  console.log(`完成：已更新 ${updated} 部电影的海报与中文资料（无记录 ${missed}，失败 ${failed}）。`);
})().catch(error => {console.error(error.message);process.exitCode = 1;}).finally(() => pool.end());
