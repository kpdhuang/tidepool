import { BingSearch } from '../adapters/web-search.js';
import type { ImageRef } from '../core/types.js';
import {
  createContext,
  defaultExec,
  type ExecFn,
  type OpsContext,
  type OpsDeps,
  type OpsResult,
} from './ops/context.js';
import * as assets from './ops/assets.js';
import * as content from './ops/content.js';
import * as drive from './ops/drive.js';
import * as intentsOps from './ops/intents.js';
import * as interests from './ops/interests.js';
import * as glossaryOps from './ops/glossary.js';
import * as memoryOps from './ops/memory.js';
import * as proposals from './ops/proposals.js';
import * as reminders from './ops/reminders.js';
import * as stickers from './ops/stickers.js';
import * as system from './ops/system.js';
import * as voice from './ops/voice.js';
import * as why from './ops/why.js';

export type { OpsDeps, OpsResult, ExecFn } from './ops/context.js';
export { OPS_SERVICES } from './ops/context.js';

const HELP = [
  '可用指令：',
  '!status | !report | !net | !diag',
  '!why [N]（她最近为什么说 / 为什么不说） | !drive（主动性） | !intents（她记着的事）',
  '!search <关键词>（联网查资料）',
  '!restart <服务> | !logs <服务> [行数]',
  '!do <任务>（自主执行） | !dev <给开发的话>',
  '!meme [标签] | !memes（表情包）',
  '!换图（发图时带上这句，换小屋立绘）',
  '!黑话 [词=意思]（教她群里的黑话）',
  '!denied（最近被拒的操作）',
  '!proposals | !yes <id> | !no <id>（提案审批）',
  '!like <词> | !dislike <词> | !interests（兴趣）',
  '!remind <时间> <内容> | !reminders | !unremind <id>',
  '!bili <关键词>（B站搜索）',
  '!speak <话> | !voice moss/off/on/status | !voice volume 0-100（本地 MOSS）',
  '!memory <关键词> | !remember <内容> | !forget <关键词> | !私密/!公开 <关键词> | !stats | !quote | !help',
].join('\n');

/**
 * 主人私聊的运维指令通道：不走模型、不花 token。
 * 只做语法解析与分派；具体命令在 `app/ops/*` 里，按领域分开。
 */
export class OpsHandler {
  private readonly ctx: OpsContext;

  constructor(deps: OpsDeps | ExecFn = {}) {
    const normalized: OpsDeps = typeof deps === 'function' ? { exec: deps } : deps;
    this.ctx = createContext(normalized, normalized.exec ?? defaultExec, normalized.search ?? new BingSearch());
  }

  async handle(
    text: string,
    options: { images?: readonly ImageRef[] } = {},
  ): Promise<OpsResult> {
    const parts = text.trim().replace(/^！/, '!').split(/\s+/);
    const command = parts[0] ?? '';
    const args = parts.slice(1);
    const rest = args.join(' ').trim();
    const ctx = this.ctx;

    switch (command) {
      case '!status':
        return system.status(ctx);
      case '!drive':
        return drive.drive(ctx);
      case '!intents':
        return intentsOps.intents(ctx, args);
      case '!why':
      case '!为什么':
        return why.why(ctx, args);
      case '!换图':
      case '!setimg':
        return assets.setImage(ctx, options.images);
      case '!memes':
        return stickers.memes(ctx);
      case '!meme':
        return stickers.meme(ctx, rest);
      case '!report':
        return system.report(ctx, args);
      case '!net':
        return system.net(ctx);
      case '!diag':
        return system.diag(ctx);
      case '!memory':
        return memoryOps.memory(ctx, rest);
      case '!dev':
        return content.dev(ctx, rest);
      case '!remember':
        return memoryOps.remember(ctx, rest);
      case '!私密':
        return memoryOps.markPrivate(ctx, rest, true);
      case '!公开':
        return memoryOps.markPrivate(ctx, rest, false);
      case '!forget':
        return memoryOps.forget(ctx, rest);
      case '!denied':
        return proposals.denied(ctx);
      case '!proposals':
        return proposals.proposals(ctx);
      case '!like':
        return interests.interest(ctx, 'like', rest);
      case '!dislike':
        return interests.interest(ctx, 'dislike', rest);
      case '!interests':
        return interests.interests(ctx);
      case '!remind':
        return reminders.remind(ctx, rest);
      case '!reminders':
        return reminders.reminders(ctx);
      case '!unremind':
        return reminders.unremind(ctx, args[0]);
      case '!bili':
        return content.bili(ctx, rest);
      case '!speak':
        return voice.speak(ctx, rest);
      case '!voice':
        return voice.voice(ctx, args[0], args[1]);
      case '!yes':
        return proposals.decideProposal(ctx, args[0], 'approved');
      case '!no':
        return proposals.decideProposal(ctx, args[0], 'rejected');
      case '!stats':
        return memoryOps.stats(ctx);
      case '!quote':
        return memoryOps.quote(ctx);
      case '!黑话':
        return glossaryOps.teach(ctx, rest);
      case '!search':
      case '!查':
        return content.search(ctx, rest);
      case '!restart':
        return system.restart(ctx, args[0]);
      case '!logs':
        return system.logs(ctx, args[0], args[1]);
      case '!help':
        return { ok: true, text: HELP };
      default:
        return { ok: false, text: `未知指令 ${command}。\n${HELP}` };
    }
  }
}
