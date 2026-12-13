import { execFile } from 'node:child_process';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { promisify } from 'node:util';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DashboardDeps } from './collect.js';
import { json, readBody } from './http.js';
import { wsEndpoint } from '../adapters/onebot/endpoint.js';
import { homedir } from 'node:os';
import { defaultQqBackend } from './qq-backend.js';
import { readQqState, resolveQqState } from '../app/qq-state.js';
import { readMemoryMode, writeMemoryMode } from '../app/memory-mode.js';
import { readQuietChat, writeQuietChat } from '../app/quiet-chat.js';
import { parseModelProvider, readModelProvider, writeModelProvider } from '../app/model-provider.js';
import { parseNeedLevel, readNeedLevel, writeNeedLevel } from '../app/need-level.js';

const execFileAsync = promisify(execFile);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface AdminResult {
  ok: boolean;
  output: string;
}

async function adminAction(root: string, action: string, args: Record<string, unknown> = {}): Promise<AdminResult> {
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const requestPath = join(root, 'data', 'admin-request.json');
  const resultPath = join(root, 'data', 'admin-result.json');
  const tmp = `${requestPath}.tmp`;
  await writeFile(tmp, JSON.stringify({ id, action, ...args }), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, requestPath);

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const doc = JSON.parse(await readFile(resultPath, 'utf8')) as { id?: string; ok?: boolean; output?: string };
      if (doc.id === id) return { ok: doc.ok === true, output: doc.output ?? '' };
    } catch {
      // 还没写出来
    }
    await sleep(150);
  }
  return { ok: false, output: 'timeout' };
}

async function readJson(file: string): Promise<Record<string, unknown> | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

async function writeJson(file: string, doc: unknown): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}

function asStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => String(item).replace(/\D/g, '')).filter((item) => item.length >= 5 && item.length <= 12);
}

async function execText(_deps: DashboardDeps, file: string, args: string[], timeout = 10_000): Promise<string> {
  try {
    const { stdout } = await execFileAsync(file, args, {
      timeout,
      env: { ...process.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR ?? '/run/user/1000' },
    });
    return stdout;
  } catch {
    return '';
  }
}

function parseWifi(output: string): { current: string; networks: { id: string; ssid: string; current: boolean }[] } {
  const [linkPart = '', netPart = ''] = output.split('##');
  const current = /SSID:\s*([^|]+)/.exec(linkPart)?.[1]?.trim() ?? '';
  const networks = netPart
    .split(';')
    .filter((row) => row.includes(':'))
    .map((row) => {
      const [id = '', ssid = '', flags = ''] = row.split(':');
      return { id, ssid: ssid.trim(), current: flags.includes('CURRENT') };
    })
    .filter((row) => row.ssid.length > 0);
  return { current, networks };
}

async function qqTest(url: string, token: string): Promise<{ ok: boolean; detail: string }> {
  if (!/^wss?:\/\//.test(url)) return { ok: false, detail: 'URL 必须以 ws:// 或 wss:// 开头' };
  const endpoint = wsEndpoint({ url, accessToken: token });
  return await new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean, detail: string): void => {
      if (settled) return;
      settled = true;
      try { socket.close(); } catch { /* 忽略 */ }
      resolve({ ok, detail });
    };
    const socket = new WebSocket(endpoint);
    const timer = setTimeout(() => done(false, '4 秒内没有收到 OneBot 事件'), 4_000);
    socket.addEventListener('message', (event) => {
      clearTimeout(timer);
      done(true, `收到事件：${String((event as { data?: unknown }).data ?? '').slice(0, 120)}`);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      done(false, '连接失败（URL/token 不对，或 NapCat 没开）');
    });
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      done(false, '连接被关闭');
    });
  });
}

export function handleSettings(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: DashboardDeps,
): boolean {
  const root = deps.root ?? process.cwd();
  const backend = deps.qqBackend ?? defaultQqBackend();
  const configPath = join(root, 'config', 'tidepool.json');
  const wifiPath = join(root, 'data', 'wifi.json');

  if (request.method === 'GET' && url.pathname === '/api/settings') {
    void (async () => {
      const config = (await readJson(configPath)) ?? {};
      const policy = (config.policy ?? {}) as Record<string, unknown>;
      const transport = (config.transport ?? {}) as Record<string, unknown>;
      const wifi = (await readJson(wifiPath)) ?? {};
      const volumeText = await execText(deps, 'pactl', ['get-sink-volume', '@DEFAULT_SINK@']);
      const volume = Number(/(\d+)%/.exec(volumeText)?.[1] ?? 0);
      const iface = process.env.TIDEPOOL_NET_IFACE ?? 'wlp1s0';
      const link = await execText(deps, '/usr/sbin/iw', ['dev', iface, 'link']);
      const model = (config.model ?? {}) as Record<string, unknown>;
      const vision = (config.vision ?? {}) as Record<string, unknown>;
      json(response, 200, {
        model: {
          baseUrl: model.baseUrl ?? '',
          model: model.model ?? '',
          hasApiKey: String(model.apiKey ?? '').length > 0,
        },
        vision: {
          provider: vision.provider ?? '',
          baseUrl: vision.baseUrl ?? '',
          model: vision.model ?? '',
        },
        budget: policy.dailyCostCny ?? 1,
        personaName: config.personaName ?? '',
        ownerIds: config.ownerIds ?? [],
        adminIds: config.adminIds ?? [],
        allowedGroups: policy.allowedGroups ?? [],
        transport: { url: transport.url ?? '', hasToken: String(transport.accessToken ?? '').length > 0 },
        wifi: { primary: wifi.primary ?? '家里WiFi', secondary: wifi.secondary ?? '备用热点' },
        wifiCurrent: /SSID:\s*(.+)/.exec(link)?.[1]?.trim() ?? '',
        volume,
        needLevel: await readNeedLevel(join(root, 'data', 'need-level.json')),
        memoryMode: await readMemoryMode(join(root, 'data', 'memory-mode.json')),
        quietChat: await readQuietChat(join(root, 'data', 'quiet-chat.json')),
        modelProvider: await readModelProvider(join(root, 'data', 'model-provider.json')),
        modelLabels: await (async () => {
          const doc = (await readJson(configPath)) ?? {};
          const modelDoc = (doc.model ?? {}) as Record<string, unknown>;
          const altDoc = (modelDoc.alt ?? {}) as Record<string, unknown>;
          return {
            primary: typeof modelDoc.model === 'string' ? modelDoc.model : '主模型',
            alt: typeof altDoc.name === 'string' ? altDoc.name : typeof altDoc.model === 'string' ? altDoc.model : '备用模型',
          };
        })(),
      });
    })();
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/settings') {
    readBody(request, 16 * 1024)
      .then(async (raw) => {
        const body = JSON.parse(raw) as Record<string, unknown>;
        // 记忆模式单独存文件：切换后 agent 下一条消息就生效，不用重启
        const mode = body.memoryMode === 'safe' || body.memoryMode === 'chat' ? body.memoryMode : undefined;
        if (mode !== undefined) {
          await writeMemoryMode(join(root, 'data', 'memory-mode.json'), mode);
          json(response, 200, { ok: true, memoryMode: mode });
          return;
        }
        // 需求档位：只控制"要多认真"，模型由路由器挑
        const needLevel = parseNeedLevel(body.needLevel);
        if (needLevel !== undefined) {
          await writeNeedLevel(join(root, 'data', 'need-level.json'), needLevel);
          json(response, 200, { ok: true, needLevel });
          return;
        }
        // 沉默时段群聊开关，同样是切换即生效
        if (typeof body.quietChat === 'boolean') {
          await writeQuietChat(join(root, 'data', 'quiet-chat.json'), body.quietChat);
          json(response, 200, { ok: true, quietChat: body.quietChat });
          return;
        }
        // 主模型 / 备用模型一键切换：agent 每条消息重新读这个文件，不用重启
        const provider = parseModelProvider(body.modelProvider);
        if (provider !== undefined) {
          await writeModelProvider(join(root, 'data', 'model-provider.json'), provider);
          json(response, 200, { ok: true, modelProvider: provider });
          return;
        }
        const config = (await readJson(configPath)) ?? {};
        const policy = (config.policy ?? {}) as Record<string, unknown>;
        const transport = (config.transport ?? {}) as Record<string, unknown>;

        const ownerIds = asStrings(body.ownerIds);
        const adminIds = asStrings(body.adminIds);
        const groups = asStrings(body.allowedGroups);
        if (typeof body.personaName === 'string' && body.personaName.trim().length > 0) {
          config.personaName = body.personaName.trim();
        }
        if (ownerIds !== undefined && ownerIds.length > 0) config.ownerIds = ownerIds;
        if (adminIds !== undefined) config.adminIds = adminIds;
        if (groups !== undefined) policy.allowedGroups = groups;
        config.policy = policy;

        const tt = body.transport as { url?: unknown; token?: unknown } | undefined;
        if (tt !== undefined) {
          if (typeof tt.url === 'string' && tt.url.length > 0) transport.url = tt.url;
          if (typeof tt.token === 'string' && tt.token.length > 0) transport.accessToken = tt.token;
          config.transport = transport;
        }
        await writeJson(configPath, config);

        const mm = body.model as { baseUrl?: unknown; model?: unknown; apiKey?: unknown } | undefined;
        if (mm !== undefined) {
          const model = (config.model ?? {}) as Record<string, unknown>;
          if (typeof mm.baseUrl === 'string' && mm.baseUrl.trim().length > 0) model.baseUrl = mm.baseUrl.trim();
          if (typeof mm.model === 'string' && mm.model.trim().length > 0) model.model = mm.model.trim();
          if (typeof mm.apiKey === 'string' && mm.apiKey.trim().length > 0) model.apiKey = mm.apiKey.trim();
          config.model = model;
        }
        const vv = body.vision as { baseUrl?: unknown; model?: unknown } | undefined;
        if (vv !== undefined) {
          const vision = (config.vision ?? {}) as Record<string, unknown>;
          if (typeof vv.baseUrl === 'string' && vv.baseUrl.trim().length > 0) vision.baseUrl = vv.baseUrl.trim();
          if (typeof vv.model === 'string' && vv.model.trim().length > 0) vision.model = vv.model.trim();
          config.vision = vision;
        }
        if (typeof body.budget === 'number' && Number.isFinite(body.budget) && body.budget >= 0 && body.budget <= 100) {
          policy.dailyCostCny = body.budget;
        }
        const ww = body.wifi as { primary?: unknown; secondary?: unknown } | undefined;
        if (ww !== undefined) {
          const wifi = (await readJson(wifiPath)) ?? {};
          if (typeof ww.primary === 'string' && ww.primary.trim().length > 0) wifi.primary = ww.primary.trim();
          if (typeof ww.secondary === 'string' && ww.secondary.trim().length > 0) wifi.secondary = ww.secondary.trim();
          await writeJson(wifiPath, wifi);
        }

        const needRestart = body.restart === true;
        const result = needRestart ? await adminAction(root, 'restart-tidepool') : { ok: true, output: 'saved' };
        json(response, 200, { ok: true, restarted: needRestart && result.ok, detail: result.output });
      })
      .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/qq/test') {
    readBody(request, 8_192)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { url?: unknown; token?: unknown };
        const config = (await readJson(configPath)) ?? {};
        const transport = (config.transport ?? {}) as Record<string, unknown>;
        const target = typeof body.url === 'string' && body.url.length > 0 ? body.url : String(transport.url ?? 'ws://127.0.0.1:3001');
        const token = typeof body.token === 'string' && body.token.length > 0 ? body.token : String(transport.accessToken ?? '');
        json(response, 200, await qqTest(target, token));
      })
      .catch((error: unknown) => json(response, 400, { ok: false, detail: String(error) }));
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/admin/action') {
    readBody(request, 4_096)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { action?: unknown; ssid?: unknown };
        const action = typeof body.action === 'string' ? body.action : '';
        if (!['wifi-status', 'wifi-info', 'wifi-switch', 'wifi-priority', 'restart-tidepool', 'restart-napcat', 'qq-qr'].includes(action)) {
          json(response, 400, { ok: false, output: 'action not allowed' });
          return;
        }
        const args = typeof body.ssid === 'string' ? { ssid: body.ssid } : {};
        json(response, 200, await adminAction(root, action, args));
      })
      .catch((error: unknown) => json(response, 400, { ok: false, output: String(error) }));
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/qq/status') {
    void (async () => {
      const snapshot = deps.qq === undefined ? undefined : await deps.qq.snapshot().catch(() => undefined);
      const connected = snapshot?.connected === true;
      let loginNeeded = false;
      if (connected) {
        // 已经连上了：net-heal 的标记可能还没清，别让面板继续显示「掉登录」
        try {
          await unlink(join(root, 'data', 'qq-login-needed'));
        } catch {
          // 标记本来就不存在
        }
      } else {
        try {
          // net-heal 每 3 分钟会刷新这个标记；超过 15 分钟说明它已经过期（例如自愈停了），别误报扫码
          const info = await stat(join(root, 'data', 'qq-login-needed'));
          loginNeeded = Date.now() - info.mtimeMs < 15 * 60_000;
        } catch {
          loginNeeded = false;
        }
      }
      let risk = false;
      try {
        const info = await stat(join(root, 'data', 'qq-risk-controlled'));
        risk = Date.now() - info.mtimeMs < 6 * 3600_000;
      } catch {
        risk = false;
      }
      const stateFile = await readQqState(root);
      let kickedAt: number | undefined;
      try {
        const raw = (await readFile(join(root, 'data', 'qq-kicked-at'), 'utf8')).trim();
        const value = Number(raw);
        kickedAt = Number.isFinite(value) ? value : undefined;
      } catch {
        kickedAt = undefined;
      }
      const stateSnapshot = resolveQqState({ connected, loginNeeded, risk, now: Date.now(), ...(kickedAt !== undefined ? { kickedAt } : {}) });
      json(response, 200, {
        loginNeeded,
        risk,
        connected,
        state: connected ? 'logged-in' : (stateFile?.state ?? stateSnapshot.state),
        cooldownUntil: stateFile?.cooldownUntil ?? stateSnapshot.cooldownUntil,
        cooldownRemainingMs:
          (stateFile?.cooldownUntil ?? stateSnapshot.cooldownUntil) !== undefined
            ? Math.max(0, (stateFile?.cooldownUntil ?? stateSnapshot.cooldownUntil ?? 0) - Date.now())
            : 0,
        stateReason: stateSnapshot.reason,
      });
    })();
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/qq/qr.png') {
    void (async () => {
      await backend.syncQr(root).catch(() => false);
      const png = await backend.qr(root);
      if (png === undefined) {
        json(response, 404, { ok: false });
        return;
      }
      response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      response.end(png);
    })();
    return true;
  }

  // 前端靠这个判断“码换没换”，避免每 2 秒重新下载一遍图片
  if (request.method === 'GET' && url.pathname === '/api/qq/qr.meta') {
    void (async () => {
      const synced = await backend.syncQr(root).catch(() => false);
      const mtime = await backend.qrMtime(root);
      try {
        if (mtime === undefined) throw new Error('no qr');
        const ageMs = Date.now() - mtime;
        const snapshot = deps.qq === undefined ? undefined : await deps.qq.snapshot().catch(() => undefined);
        const connected = snapshot?.connected === true;
        json(response, 200, {
          ok: true,
          mtime: Math.round(mtime),
          synced,
          connected,
          backend: backend.name,
          // 协议端大约每 2 分钟换一次码；超过 2.5 分钟没换说明它已经停止刷新
          stale: ageMs > 150_000,
          ageMs,
        });
      } catch {
        const snapshot = deps.qq === undefined ? undefined : await deps.qq.snapshot().catch(() => undefined);
        json(response, 200, { ok: false, connected: snapshot?.connected === true });
      }
    })();
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/qq/backend') {
    void (async () => {
      json(response, 200, { name: backend.name, version: await backend.version() });
    })();
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/qq/webui') {
    void (async () => {
      if (backend.name !== 'napcat') {
        json(response, 404, { ok: false, error: `${backend.name} 暂不支持 WebUI 跳转` });
        return;
      }
      const napcatConfig = process.env.NAPCAT_CONFIG_DIR ?? join(homedir(), 'qq/napcat/config');
      const webui = (await readJson(join(napcatConfig, 'webui.json'))) ?? {};
      const token = String(webui.token ?? '');
      const host = (request.headers.host ?? '127.0.0.1:8090').split(':')[0] ?? '127.0.0.1';
      const lan = Object.values(networkInterfaces()).flat()
        .find((item) => item !== undefined && item.family === 'IPv4' && !item.internal)?.address;
      const base = lan !== undefined && lan.length > 0 ? lan : host;
      json(response, 200, {
        url: `http://${base}:6099/webui?token=${encodeURIComponent(token)}`,
        local: `http://127.0.0.1:6099/webui?token=${encodeURIComponent(token)}`,
      });
    })();
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/wifi') {
    void (async () => {
      const info = await adminAction(root, 'wifi-info');
      json(response, 200, { ok: info.ok, ...parseWifi(info.output) });
    })();
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/bluetooth') {
    void (async () => {
      const text = await execText(deps, 'bluetoothctl', ['devices']);
      const devices = text
        .split('\n')
        .map((line) => /Device\s+([0-9A-F:]{17})\s+(.*)/i.exec(line))
        .filter((match): match is RegExpExecArray => match !== null)
        .map((match) => ({ mac: match[1] ?? '', name: (match[2] ?? '').trim() }));
      json(response, 200, { devices });
    })();
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/bluetooth') {
    readBody(request, 4_096)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { action?: unknown; mac?: unknown };
        const mac = typeof body.mac === 'string' ? body.mac : '';
        const action = typeof body.action === 'string' ? body.action : '';
        if (action === 'scan') {
          await execText(deps, 'bluetoothctl', ['--timeout', '8', 'scan', 'on'], 12_000);
          const text = await execText(deps, 'bluetoothctl', ['devices']);
          const devices = text.split('\n').map((line) => /Device\s+([0-9A-F:]{17})\s+(.*)/i.exec(line))
            .filter((match): match is RegExpExecArray => match !== null)
            .map((match) => ({ mac: match[1] ?? '', name: (match[2] ?? '').trim() }));
          json(response, 200, { ok: true, devices });
          return;
        }
        if (!/^[0-9A-F:]{17}$/i.test(mac)) {
          json(response, 400, { ok: false, output: 'bad mac' });
          return;
        }
        if (action === 'connect' || action === 'disconnect') {
          const output = await execText(deps, 'bluetoothctl', [action, mac], 20_000);
          json(response, 200, { ok: true, output: output.slice(0, 300) });
          return;
        }
        json(response, 400, { ok: false, output: 'bad action' });
      })
      .catch((error: unknown) => json(response, 400, { ok: false, output: String(error) }));
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/volume') {
    void (async () => {
      const text = await execText(deps, 'pactl', ['get-sink-volume', '@DEFAULT_SINK@']);
      const volume = Number(/(\d+)%/.exec(text)?.[1] ?? 0);
      const mute = await execText(deps, 'pactl', ['get-sink-mute', '@DEFAULT_SINK@']);
      json(response, 200, { volume, muted: /yes/.test(mute) });
    })();
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/volume') {
    readBody(request, 4_096)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { volume?: unknown; mute?: unknown };
        if (typeof body.volume === 'number') {
          const value = Math.max(0, Math.min(100, Math.round(body.volume)));
          await execText(deps, 'pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${value}%`]);
        }
        if (typeof body.mute === 'boolean') {
          await execText(deps, 'pactl', ['set-sink-mute', '@DEFAULT_SINK@', body.mute ? '1' : '0']);
        }
        json(response, 200, { ok: true });
      })
      .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
    return true;
  }

  return false;
}
