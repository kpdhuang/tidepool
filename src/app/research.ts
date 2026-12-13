/**
 * 自主查资料的纯逻辑：把模型输出的「事实」清洗成能进记忆的短句。
 * 抓取/搜索/模型调用在 CLI 里，这里只做可测的解析和过滤。
 */

/** 工具指令、系统内部实现、广告导航这类不该进记忆的内容。 */
const JUNK =
  /(^|\s)![a-z]+|mock|token|谷价|限流|额度|接口|报错|docker|systemd|登录|注册|下载|APP|客户端|版权所有|免责声明|点击|关注|订阅|广告/iu;

/** 模型「没提炼出东西」时的自述，不能当成事实入库。 */
const NO_INFO = /无法(从材料)?(提炼|提取)|乱码|无有效信息|页面介绍|没有(具体|可验证)/u;

/** 无信息量的页面描述（"XX是XX的重要频道" 这种）。 */
const PAGE_FLUFF = /(是.{0,12}(重要|综合|知名|领先|专业).{0,10}(网站|平台|频道|媒体|社区|资讯)|为您提供|欢迎访问|首页|滚动报道)/u;

export const MAX_FACT_CHARS = 60;

/**
 * 从模型输出里取事实行：一行一条，去掉列表符号，过滤空行/内部机制/页面介绍。
 * 最多返回 limit 条，同文去重。
 */
export function parseResearchFacts(text: string, limit = 2): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split('\n')) {
    const line = raw
      .replace(/^\s*(?:[-*•]|\d+[.、)])\s*/u, '')
      .replace(/^["“「]|["”」]$/gu, '')
      .trim();
    if (line.length < 6 || line.length > MAX_FACT_CHARS) continue;
    if (JUNK.test(line) || PAGE_FLUFF.test(line) || NO_INFO.test(line)) continue;
    const key = line.replace(/[\s，。！？,.!?、；;:：]/gu, '').slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= limit) break;
  }
  return out;
}

/** 从模型输出里解析 JSON 查询列表（兼容被解释文字包住的情况）。 */
export function parseQueries(text: string, limit = 2): string[] {
  const match = /\{[\s\S]*\}/.exec(text);
  if (match === null) return [];
  try {
    const doc = JSON.parse(match[0]) as { queries?: unknown };
    if (!Array.isArray(doc.queries)) return [];
    return doc.queries
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().slice(0, 40))
      .filter((item) => item.length >= 2)
      .slice(0, limit);
  } catch {
    return [];
  }
}

function bigrams(text: string): Set<string> {
  const clean = text.replace(/[\s\p{P}]/gu, '').toLowerCase();
  const out = new Set<string>();
  for (let i = 0; i + 2 <= clean.length; i += 1) out.add(clean.slice(i, i + 2));
  return out;
}

/** 两条事实是不是在说同一件事（字面高度重合）。 */
export function isSimilarFact(a: string, b: string): boolean {
  const left = bigrams(a);
  const right = bigrams(b);
  if (left.size === 0 || right.size === 0) return false;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / Math.min(left.size, right.size) > 0.5;
}
