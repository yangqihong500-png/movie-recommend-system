const {spawn} = require('node:child_process');
const path = require('node:path');

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const children = [];
let stopping = false;

function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    try { child.kill('SIGTERM'); } catch {}
  }
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const services = [
  {command: process.execPath, args: ['server.js'], cwd: path.join(__dirname, '..'), shell: false},
  {command: npmCmd, args: ['run', process.argv.includes('--dev') ? 'dev' : 'start'], cwd: path.join(__dirname, '../frontend'), shell: isWin},
];

for (const {command, args, cwd, shell} of services) {
  const child = spawn(command, args, {cwd, stdio: 'inherit', shell});
  children.push(child);
  child.on('error', error => { console.error(error.message); stop(); process.exitCode = 1; });
  child.on('exit', code => { if (!stopping) { process.exitCode = code || 0; stop(); } });
}
