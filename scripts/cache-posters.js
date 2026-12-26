// Offline poster caching script:
// Downloads remote TMDB poster images stored in app_movie_metadata into
// frontend/public/posters/{movieId}.jpg and rewrites posterUrl to local paths
// so the defense demo loads instantly even completely offline / without a proxy.

require('dotenv').config({quiet: true});
const fs = require('node:fs');
const path = require('node:path');
const {pool} = require('../src/db');

const OUT_DIR = path.join(__dirname, '../frontend/public/posters');
const BACKUP_FILE = path.join(__dirname, '../data/poster-urls.json');

function parseArgs(argv) {
  let concurrency = 8;
  for (const arg of argv) {
    if (arg.startsWith('--concurrency=')) {
      concurrency = Math.min(16, Math.max(1, Number(arg.slice(14)) || 8));
    }
  }
  return {concurrency};
}

async function downloadFile(url, targetPath, attempt = 0) {
  try {
    const response = await fetch(url, {signal: AbortSignal.timeout(15000)});
    if (!response.ok) {
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 1000));
        return downloadFile(url, targetPath, attempt + 1);
      }
      return false;
    }
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length <= 1024) return false;
    fs.writeFileSync(targetPath, buf);
    return true;
  } catch {
    if (attempt < 2) {
      await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 1000));
      return downloadFile(url, targetPath, attempt + 1);
    }
    return false;
  }
}

(async () => {
  const {concurrency} = parseArgs(process.argv.slice(2));
  fs.mkdirSync(OUT_DIR, {recursive: true});

  const [rows] = await pool.query(
    "SELECT movieId, posterUrl FROM app_movie_metadata WHERE posterUrl LIKE 'http%' ORDER BY movieId ASC"
  );
  if (!rows.length) {
    console.log('没有需要离线缓存的远程海报（可能已经全部本地化）。');
    return;
  }

  let backup = {};
  if (fs.existsSync(BACKUP_FILE)) {
    try { backup = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8')); } catch {}
  }
  for (const row of rows) backup[row.movieId] = row.posterUrl;
  fs.writeFileSync(BACKUP_FILE, JSON.stringify(backup, null, 2));

  console.log(`准备离线缓存 ${rows.length} 张电影海报到 ${OUT_DIR}（并发 ${concurrency}）…`);
  let index = 0;
  let downloaded = 0;
  let reused = 0;
  let failed = 0;

  async function worker() {
    while (index < rows.length) {
      const row = rows[index++];
      const filePath = path.join(OUT_DIR, `${row.movieId}.jpg`);
      let ok = false;
      if (fs.existsSync(filePath) && fs.statSync(filePath).size > 1024) {
        ok = true;
        reused++;
      } else {
        ok = await downloadFile(row.posterUrl, filePath);
        if (ok) downloaded++;
        else failed++;
      }
      if (ok) {
        await pool.execute(
          'UPDATE app_movie_metadata SET posterUrl=? WHERE movieId=?',
          [`/posters/${row.movieId}.jpg`, row.movieId]
        );
      }
      const done = downloaded + reused + failed;
      if (done % 50 === 0 || done === rows.length) {
        console.log(`进度 ${done}/${rows.length}：新下载 ${downloaded}，复用 ${reused}，失败 ${failed}`);
      }
    }
  }

  await Promise.all(Array.from({length: concurrency}, worker));
  console.log(`完成：已本地化 ${downloaded + reused} 张海报（新下载 ${downloaded}，复用 ${reused}，失败 ${failed}）。`);
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
