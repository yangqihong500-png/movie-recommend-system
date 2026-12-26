// Run with npm run test:spark. Only loopback sockets and a temporary checkpoint are used.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once, EventEmitter} = require('node:events');

test('Spark 按单窗排名，保留未变电影、覆盖累计值并淘汰过期事件', {timeout: 120000}, async t => {
  const target = path.resolve(__dirname, '../algorithm/target');
  const cp = fs.readFileSync(path.join(target, 'stream-classpath.txt'), 'utf8').trim();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'movie-stream-test-'));
  const events = new EventEmitter();
  const tcp = net.createServer(socket => events.emit('socket', socket));
  const callback = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.end('{}');
    events.emit('batch', body);
  });
  let child, socket;
  t.after(async () => {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    socket?.destroy();
    tcp.close();
    callback.close();
    fs.rmSync(dir, {recursive: true, force: true});
  });
  for (const server of [tcp, callback]) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  const connected = once(events, 'socket', {signal: t.signal});
  child = spawn('java', [
    '-Xmx640m', '--add-opens=java.base/sun.nio.ch=ALL-UNNAMED',
    '-Dspark.master=local[2]', '-Dspark.ui.enabled=false',
    '-cp', path.join(target, 'movie-als-1.0.jar') + path.delimiter + cp,
    'com.octave.RatingStreamProcessor',
  ], {
    cwd: dir, stdio: 'inherit',
    env: {...process.env, SPARK_LOCAL_IP: '127.0.0.1', STREAM_HOST: '127.0.0.1',
      STREAM_PORT: String(tcp.address().port), STREAM_CHECKPOINT_DIR: path.join(dir, 'checkpoint'),
      STREAM_CALLBACK_URL: 'http://127.0.0.1:' + callback.address().port + '/api/stream/spark-batch'},
  });
  child.on('error', err => events.emit('error', err));
  child.on('exit', code => {
    if (events.listenerCount('error')) events.emit('error', new Error('Spark exited: ' + code));
  });
  [socket] = await connected;
  const start = 1700000000000;
  async function send(offset, ratings, end, total, ids) {
    const response = once(events, 'batch', {signal: t.signal});
    socket.write(ratings.map(([movieId, rating]) => JSON.stringify({
      userId: 1, movieId, rating, eventTime: start + offset,
    }) + '\n').join(''));
    const [json] = await response;
    const batch = JSON.parse(json);
    const rows = batch.trendingMovies;
    assert.deepEqual(rows.map(row => row.movieId), ids);
    assert.equal(batch.windowEnd, start + end);
    assert.equal(batch.windowStart, start + end - 300000);
    assert.equal(batch.totalEvents, total);
    return rows;
  }
  await send(1000, [[42, 5]], 10000, 1, [42]);
  const rows = await send(9999, [[42, 3], [8, 5], [7, 5]], 10000, 4, [42, 7, 8]);
  assert.equal(rows[0].eventCount, 2);
  assert.equal(rows[0].avgRating, 4);
  await send(10000, [[2, 2]], 20000, 5, [42, 7, 8, 2]);
  // A late event must update the same current window without moving it back.
  await send(9000, [[8, 5]], 20000, 6, [8, 42, 7, 2]);
  await send(20000, Array.from({length: 12}, (_, i) => [100 + i, 3]),
    30000, 18, [8, 42, 7, 100, 101, 102, 103, 104, 105, 106]);
  await send(300000, [[9, 5]], 310000, 14, [9, 100, 101, 102, 103, 104, 105, 106, 107, 108]);
  await send(610000, [[99, 1]], 620000, 1, [99]);
});
