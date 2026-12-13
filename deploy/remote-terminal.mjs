// 手机/远程终端网关：ttyd 只监听 127.0.0.1，这里通过 unix socket 接
// `tailscale serve --https=8444`。只放行 owner 的 Tailscale 身份，页面和
// WebSocket 都要过同一道检查；不记录客户端身份或请求内容。
import http from 'node:http';

const { TERMINAL_HOST: host, TERMINAL_OWNER: owner } = process.env;
if (!host || !owner) throw new Error('Missing terminal host or owner');

const hostName = host.split(':')[0];

function audit(event, result, reason) {
  console.log(JSON.stringify({ event, result, reason }));
}

// Tailscale Serve 会把 Host 改写成 localhost，所以 Host 不能当校验条件；
// 真正的门是它注入的 Tailscale-User-Login。Origin 仍检查，但允许 Tailscale
// 改写后的 localhost 形态。
function allowed(req) {
  if (req.headers['tailscale-user-login'] !== owner) return 'identity';
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let hostname;
    try {
      hostname = new URL(origin).hostname;
    } catch {
      return 'origin';
    }
    if (hostname !== hostName && hostname !== 'localhost' && hostname !== '127.0.0.1') return 'origin';
  }
  return null;
}

function upstream(req, headers) {
  return http.request({
    hostname: '127.0.0.1',
    port: 7681,
    path: req.url,
    method: req.method,
    headers,
  });
}

const server = http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const deny = allowed(req);
  if (deny) {
    audit("terminal.page", "denied", deny);
    res.writeHead(403).end('Forbidden');
    return;
  }
  if (req.method !== 'GET' || (req.url !== '/' && req.url !== '/token')) {
    res.writeHead(404).end();
    return;
  }
  const proxy = upstream(req, {});
  proxy.on('response', (r) => {
    if (req.url === '/') audit("terminal.page", r.statusCode === 200 ? "ok" : "error");
    res.writeHead(r.statusCode, {
      'Content-Type': r.headers['content-type'] ?? 'text/plain',
      'Content-Security-Policy': `frame-ancestors https://${hostName}`,
    });
    r.pipe(res);
  });
  proxy.on('error', () => res.writeHead(502).end());
  proxy.end();
});

server.on('upgrade', (req, socket, head) => {
  const deny = allowed(req);
  if (deny) {
    audit("terminal.ws", "denied", deny);
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (req.url !== '/ws' || (req.headers.upgrade ?? '').toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const headers = {};
  for (const key of ['connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol']) {
    if (req.headers[key] !== undefined) headers[key] = req.headers[key];
  }
  const proxy = upstream(req, headers);
  socket.on('error', () => proxy.destroy());
  socket.on('close', () => proxy.destroy());
  proxy.on('error', () => socket.destroy());
  proxy.on('response', () => socket.destroy());
  proxy.on('upgrade', (response, peer, initial) => {
    audit("terminal.ws", "connected");
    socket.once("close", () => audit("terminal.ws", "disconnected"));
    peer.on('error', () => socket.destroy());
    socket.on('close', () => peer.destroy());
    peer.on('close', () => socket.destroy());
    const lines = [];
    for (let i = 0; i < response.rawHeaders.length; i += 2) {
      lines.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
    }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
    if (initial.length > 0) socket.write(initial);
    if (head.length > 0) peer.write(head);
    socket.pipe(peer).pipe(socket);
  });
  proxy.end();
});

server.listen('/run/tidepool-remote-terminal/proxy.sock');
