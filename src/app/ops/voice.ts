import type { OpsContext, OpsResult } from './context.js';

export async function speak(ctx: OpsContext, text: string): Promise<OpsResult> {
  if (text.length === 0) return { ok: false, text: '用法：!speak <要她说的话>' };
  if (ctx.deps.speaker === undefined) return { ok: false, text: '音箱未配置。' };
  await ctx.deps.speaker.wakeNow();
  const queued = await ctx.deps.speaker.speak(text, true);
  return queued ? { ok: true, text: '说了。' } : { ok: false, text: '没什么可说的。' };
}

export async function voice(
  ctx: OpsContext,
  mode: string | undefined,
  value?: string,
): Promise<OpsResult> {
  const speaker = ctx.deps.speaker;
  if (speaker === undefined) return { ok: false, text: '音箱未配置。' };
  if (mode === 'on') {
    await speaker.setEnabled(true);
    return { ok: true, text: '音箱模式开了，私聊回复会念出来。' };
  }
  if (mode === 'off') {
    await speaker.setEnabled(false);
    return { ok: true, text: '音箱模式关了。' };
  }
  if (mode === 'volume') {
    if (value === undefined) {
      return { ok: true, text: `当前音量：${speaker.getVolume()}%` };
    }
    const volume = Number(value);
    if (!Number.isFinite(volume) || volume < 0 || volume > 100) {
      return { ok: false, text: '音量范围 0–100，比如 !voice volume 50' };
    }
    await speaker.setVolume(volume);
    return { ok: true, text: `音量调到 ${speaker.getVolume()}%。` };
  }
  if (mode === 'moss') {
    await speaker.setEngine('sherpa');
    await speaker.setSherpaSpeaker(100);
    await speaker.setPreset('moss');
    await speaker.setEnabled(true);
    return { ok: true, text: 'MOSS 已开：sherpa 男声 + 轻科幻效果，私聊回复会跟着念。' };
  }
  if (mode === 'normal') {
    return { ok: false, text: 'normal 还没接；本地目前只有 moss，normal 未来接火山引擎。' };
  }
  if (mode === 'engine' || mode === 'speaker') {
    return { ok: false, text: '本地只保留 moss；normal 未来接火山引擎。' };
  }
  if (mode === 'status' || mode === undefined) {
    return {
      ok: true,
      text: `${speaker.isEnabled() ? '音箱模式：开' : '音箱模式：关'}，音量 ${speaker.getVolume()}%，引擎 ${speaker.getEngine()}，音色 ${speaker.getKokoroVoice()}，预设 ${speaker.getPreset()}`,
    };
  }
  return { ok: false, text: '用法：!voice moss / off / on / status / volume 0-100' };
}
