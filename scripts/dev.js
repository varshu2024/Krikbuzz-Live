import { spawn } from 'node:child_process';

const procs = [
  spawn('npm', ['--workspace', 'server', 'run', 'dev'], { stdio: 'inherit', shell: true }),
  spawn('npm', ['--workspace', 'client', 'run', 'dev'], { stdio: 'inherit', shell: true }),
];

function shutdown() {
  for (const p of procs) {
    if (!p.killed) p.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
for (const p of procs) {
  p.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`Child process exited with code ${code}`);
    }
  });
}
