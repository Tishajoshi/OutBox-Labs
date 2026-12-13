import { spawn, ChildProcess } from 'node:child_process';

const migrate = spawn('npx', ['prisma', 'migrate', 'deploy'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

migrate.on('error', (error) => {
  console.error('Could not start Prisma migrations', error);
  process.exit(1);
});

migrate.on('exit', (migrationCode) => {
  if (migrationCode !== 0) {
    console.error(`Prisma migrate deploy failed with exit code ${migrationCode}`);
    process.exit(migrationCode ?? 1);
  }

  const processes: ChildProcess[] = [
    spawn('node', ['dist/worker.js'], { stdio: 'inherit' }),
    spawn('node', ['dist/server.js'], { stdio: 'inherit' }),
  ];

  let shuttingDown = false;
  const stop = (code: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of processes) {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
    process.exit(code);
  };

  for (const child of processes) {
    child.on('error', (error) => {
      console.error('Could not start application process', error);
      stop(1);
    });
    child.on('exit', (code, signal) => {
      if (!shuttingDown) {
        console.error(`Application process exited (code=${code}, signal=${signal}); restarting the process group`);
        stop(code ?? 1);
      }
    });
  }
});
