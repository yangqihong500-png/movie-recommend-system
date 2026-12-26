require('dotenv').config({quiet: true});
const {pool} = require('./src/db');
const {createApp} = require('./src/app');
const {createJobRunner} = require('./src/jobs');
const {createStreamHub} = require('./src/stream');

const runner = createJobRunner(pool);
const streamHub = createStreamHub({
  lookupMovieMeta: async movieId => {
    const [rows] = await pool.execute(
      'SELECT m.movieId,m.title,m.genres,d.posterUrl,d.titleZh FROM movie m LEFT JOIN app_movie_metadata d ON d.movieId=m.movieId WHERE m.movieId=?',
      [movieId]
    );
    return rows[0] || null;
  },
  onEvent: event => runner.foldIn.updateFromStreamEvent(event),
  extraStatsProvider: () => ({foldIn: runner.foldIn.getStats()}),
});

const app = createApp(pool, runner, streamHub);
if (require.main === module) {
  const port = Number(process.env.PORT || 3001);
  app.listen(port, '127.0.0.1', () => console.log(`Movie API: http://localhost:${port}`));
  const tcpPort = Number(process.env.STREAM_TCP_PORT || 0);
  if (tcpPort > 0) streamHub.startTcpBridge(tcpPort);
  runner.start();
}
module.exports = app;
