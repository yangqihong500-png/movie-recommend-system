const {spawn} = require('node:child_process');
const {mkdir, appendFile} = require('node:fs/promises');
const path = require('node:path');
const {transaction} = require('./db');
const {createFoldInEngine} = require('./foldin');

function createJobRunner(pool) {
  const foldIn = createFoldInEngine(pool);
  let busy = false;

  async function cleanupExpiredSessions() {
    try {
      await pool.query('DELETE FROM app_session WHERE expiresAt < NOW()');
    } catch (error) {
      console.error('Session cleanup:', error.code || error.message);
    }
  }

  async function executeFoldIn(job) {
    const [ratings] = await pool.execute('SELECT movieId, rating FROM app_training_rating WHERE jobId=?', [job.jobId]);
    if (ratings.length < 3) throw new Error('至少需要 3 条有效评分。');
    const top = await foldIn.recommend(ratings, {userId: job.userId});
    if (!top || !top.length) return false;
    await pool.query(
      'INSERT INTO app_recommendation_stage(jobId,userId,movieId,prediction) VALUES ?',
      [top.map(item => [job.jobId, job.userId, item.movieId, item.prediction])]
    );
    return true;
  }

  async function executeSpark(job) {
    await mkdir(path.join(__dirname, '../logs'), {recursive: true});
    const remoteRunner = process.env.REMOTE_RUNNER_PATH || '/home/octave17/course-design/movie-web/runner.py';
    return new Promise((resolve, reject) => {
      const child = spawn('ssh', ['-S', process.env.SSH_CONTROL_PATH || '/tmp/movie-recommend-ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', process.env.SSH_TARGET || 'octave17@100.86.139.95', `python ${remoteRunner}`], {stdio: ['pipe', 'pipe', 'pipe']});
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify({userId: job.userId, jobId: job.jobId, database: process.env.DB_NAME || 'movie_recommend', user: process.env.DB_USER, password: process.env.DB_PASSWORD}));
      let tail = '';
      let timedOut = false;
      const timer = setTimeout(() => {timedOut = true; child.kill('SIGTERM');}, 900000);
      const logPath = path.join(__dirname, `../logs/job-${job.jobId}.log`);
      function output(chunk) {
        const text = chunk.toString();
        tail = (tail + text).slice(-3000);
        appendFile(logPath, text).catch(() => {});
      }
      child.stdout.on('data', output);
      child.stderr.on('data', output);
      child.on('error', error => {clearTimeout(timer); reject(error);});
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(timedOut ? 'Spark 运行超过 15 分钟，请查看任务日志。' : tail.includes('HDFS_UNAVAILABLE') ? 'HDFS 未就绪，请启动三台虚拟机的 HDFS 后重试。' : tail.includes('Permission denied') || tail.includes('Control socket') ? 'SSH 会话不可用，请重新运行项目的隧道命令。' : 'Spark 运行失败，请查看 logs 中对应任务日志后重试。'));
      });
    });
  }

  async function execute(job) {
    const engine = (process.env.RECOMMEND_ENGINE || 'foldin').toLowerCase();
    if (engine !== 'spark') {
      const handled = await executeFoldIn(job);
      if (handled) return 'foldin';
    }
    await executeSpark(job);
    return 'spark';
  }

  async function wake() {
    if (busy) return;
    busy = true;
    try {
      const [jobs] = await pool.query("SELECT jobId,userId FROM app_recommendation_job WHERE status='queued' ORDER BY jobId LIMIT 1");
      if (!jobs.length) return;
      const job = jobs[0];
      const [claimed] = await pool.execute("UPDATE app_recommendation_job SET status='running',startedAt=NOW() WHERE jobId=? AND status='queued'", [job.jobId]);
      if (!claimed.affectedRows) return;
      try {
        await execute(job);
        await transaction(pool, async connection => {
          const [rows] = await connection.execute('SELECT COUNT(*) AS total FROM app_recommendation_stage WHERE jobId=? AND userId=?', [job.jobId, job.userId]);
          if (!rows[0].total) throw new Error('未能生成推荐，请检查评分数据。');
          await connection.execute('DELETE FROM app_recommendation WHERE userId=?', [job.userId]);
          await connection.execute('INSERT INTO app_recommendation(userId,movieId,prediction,jobId) SELECT userId,movieId,prediction,jobId FROM app_recommendation_stage WHERE jobId=? AND userId=?', [job.jobId, job.userId]);
          await connection.execute('DELETE FROM app_recommendation_stage WHERE jobId=?', [job.jobId]);
          await connection.execute("UPDATE app_recommendation_job SET status='succeeded',finishedAt=NOW() WHERE jobId=?", [job.jobId]);
        });
      } catch (error) {
        console.error('Recommendation job failed:', job.jobId, error.message);
        await pool.execute('DELETE FROM app_recommendation_stage WHERE jobId=?', [job.jobId]).catch(() => {});
        await pool.execute("UPDATE app_recommendation_job SET status='failed',error=?,finishedAt=NOW() WHERE jobId=?", [error.message.slice(0, 500), job.jobId]);
      }
    } catch (error) {
      console.error('Job runner:', error.code || error.message);
    } finally {
      busy = false;
    }
  }

  function start() {
    pool.query("UPDATE app_recommendation_job SET status='failed',error='API 服务重启，请重新生成推荐。',finishedAt=NOW() WHERE status='running'").then(wake).catch(error => console.error('Job recovery:', error.code));
    if ((process.env.RECOMMEND_ENGINE || 'foldin').toLowerCase() !== 'spark') foldIn.warm();
    cleanupExpiredSessions();
    setInterval(wake, 2000).unref();
    setInterval(cleanupExpiredSessions, 3600000).unref();
  }
  return {start, wake, foldIn, invalidateFactors: foldIn.invalidate};
}
module.exports = {createJobRunner};
