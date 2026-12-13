#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { parseArgs } from 'node:util';

function endpoint(value, protocol, loopback = false) {
  const url = new URL(value);
  if (url.protocol !== protocol || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || (loopback && url.hostname !== '127.0.0.1')) {
    throw new Error(`expected a ${loopback ? '127.0.0.1 ' : ''}${protocol} root URL without credentials`);
  }
  return url;
}

function probe({ url, socketPath, path, headers, timeout }) {
  return new Promise((resolve, reject) => {
    const req = (url?.protocol === 'https:' ? https : http)({
      hostname: url?.hostname, port: url?.port, socketPath, path, headers, method: 'GET',
    }, (res) => {
      res.on('error', reject);
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) req.destroy(new Error('response exceeds 4 MiB'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers,
        body: Buffer.concat(chunks).toString() }));
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve({ status: res.statusCode, headers: res.headers, body: '' });
    });
    req.on('error', reject);
    const timer = setTimeout(() => req.destroy(new Error(`timed out after ${timeout}ms`)), timeout);
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

function status(result, expected) {
  if (result.status !== expected) throw new Error(`expected HTTP ${expected}; got ${result.status}`);
}

function html(result, marker) {
  status(result, 200);
  if (!/^text\/html(?:;|$)/i.test(result.headers['content-type'] ?? '') || !marker.test(result.body)) {
    throw new Error('missing expected HTML content');
  }
}

async function main() {
  const { values: args } = parseArgs({ options: {
    dashboard: { type: 'string', default: 'http://127.0.0.1:8090/' },
    'local-terminal': { type: 'string', default: 'http://127.0.0.1:7681/' },
    'remote-socket': { type: 'string', default: '/run/tidepool-remote-terminal/proxy.sock' },
    'remote-url': { type: 'string' },
    'local-only': { type: 'boolean' },
    'timeout-ms': { type: 'string', default: '5000' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (args.help) {
    console.log(`Usage: node scripts/ops-smoke.mjs (--remote-url https://DEVICE.ts.net:8444/ | --local-only)
  --dashboard URL       http://127.0.0.1:8090/
  --local-terminal URL  http://127.0.0.1:7681/
  --remote-socket PATH  /run/tidepool-remote-terminal/proxy.sock
  --timeout-ms N        per request, 1-60000 (default 5000)
Remote owner login and interactive terminal acceptance: manual on a real phone.`);
    return;
  }
  if (Boolean(args['remote-url']) === Boolean(args['local-only'])) {
    throw new Error('specify either --remote-url or --local-only');
  }
  const dashboard = endpoint(args.dashboard, 'http:', true);
  const local = endpoint(args['local-terminal'], 'http:', true);
  const remote = args['remote-url'] && endpoint(args['remote-url'], 'https:');
  const socketPath = args['remote-socket'];
  const timeout = Number(args['timeout-ms']);
  if (!/^\d+$/.test(args['timeout-ms']) || !Number.isInteger(timeout) || timeout < 1 || timeout > 60000) {
    throw new Error('invalid --timeout-ms');
  }
  if (remote && !socketPath.startsWith('/')) throw new Error('--remote-socket requires an absolute path');

  let failures = 0;
  async function check(label, run) {
    try {
      await run();
      console.log(`PASS ${label}`);
    } catch (error) {
      failures++;
      // Do not print response bodies, tokens, host identities or configuration.
      console.error(`FAIL ${label}: ${error.code ?? error.message}`);
    }
  }
  async function redirect(headers, expected) {
    const result = await probe({ url: dashboard, path: '/term', headers, timeout });
    status(result, 302);
    if (result.headers.location !== expected.href || result.headers['cache-control'] !== 'no-store') {
      throw new Error('unexpected redirect target or cache policy');
    }
  }

  await check('dashboard HTML', async () => {
    html(await probe({ url: dashboard, path: '/', timeout }), /<title>Tidepool\s*\u00b7/);
  });
  await check('dashboard read-only summary', async () => {
    const result = await probe({ url: dashboard, path: '/api/summary', timeout });
    status(result, 200);
    if (!/^application\/json(?:;|$)/i.test(result.headers['content-type'] ?? '')) {
      throw new Error('missing JSON content type');
    }
    let summary;
    try { summary = JSON.parse(result.body); } catch { throw new Error('invalid summary JSON'); }
    if (!summary || typeof summary.generatedAt !== 'string') throw new Error('missing summary timestamp');
  });
  await check('dashboard local terminal redirect', () => redirect(undefined, local));
  await check('local ttyd HTML', async () => {
    html(await probe({ url: local, path: '/', timeout }), /\bttyd\b/i);
  });
  if (remote) {
    await check('dashboard remote terminal redirect', () => redirect({ Host: remote.host }, remote));
    for (const path of ['/', '/token']) {
      await check(`remote gateway ${path} denies missing identity`, async () => {
        status(await probe({ socketPath, path, timeout }), 403);
      });
    }
    await check('remote gateway WebSocket denies missing identity', async () => {
      status(await probe({ socketPath, path: '/ws', timeout, headers: {
        Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'), 'Sec-WebSocket-Protocol': 'tty',
      } }), 403);
    });
    await check('remote HTTPS serves a terminal page or denies access', async () => {
      const result = await probe({ url: remote, path: '/', timeout });
      if (result.status !== 403) html(result, /\bttyd\b/i);
    });
  } else {
    console.log('SKIP remote gateway and HTTPS (--local-only)');
  }
  console.log('MANUAL verify the terminal renders and accepts input on the real owner phone over Tailscale');
  if (failures) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Smoke configuration error: ${error.code ?? error.message}`);
  process.exitCode = 2;
});
