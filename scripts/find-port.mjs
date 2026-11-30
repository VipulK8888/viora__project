import net from 'node:net';

function findFreePort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => resolve(findFreePort(port + 1)));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(port));
    });
  });
}

const port = await findFreePort(5173);
process.stdout.write(String(port));
