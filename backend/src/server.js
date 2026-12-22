import { createServer } from 'node:http';

import app from './app.js';
import { env } from './config/env.js';

const server = createServer(app);

server.on('error', (error) => {
  console.error('Server startup failed:', error.code);
  process.exit(1);
});

server.listen(env.PORT, '0.0.0.0', () => {
  console.log('Krikbuzz Live backend started');
  console.log(`Environment: ${env.NODE_ENV}`);
  console.log(`Port: ${env.PORT}`);
  console.log(
    `Health: http://localhost:${env.PORT}/api/health`
  );
});

function shutdown(signal) {
  console.log(`${signal} received. Shutting down.`);

  const timeout = setTimeout(() => {
    process.exit(1);
  }, 10000);

  timeout.unref();

  server.close((error) => {
    clearTimeout(timeout);
    process.exit(error ? 1 : 0);
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));