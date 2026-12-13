/** 「帮我找张图」这类请求的识别和取词（纯函数，方便单测）。 */

const IMAGE_NOUN = /(图片|照片|图像|截图|示意图|结构图|原理图|流程图|架构图|框图|效果图|实物图|全景图|路线图|图表|海报|壁纸|头像|长什么样|啥样)/u;
/** 「来张 XX 图」这类没有固定名词的请求 */ 
const GENERIC_REQUEST = /(?:找|来|发|搜|要|给)(?:一张|张|一个|个)?[^，。！？\n]{0,20}图/u;
const REQUEST_WORD = /(找|搜|来|发|给|要|弄|整|看看|看一下|看下|想看)/u;

export function looksLikeImageRequest(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  if (!IMAGE_NOUN.test(trimmed)) {
    return GENERIC_REQUEST.test(trimmed);
  }
  if (REQUEST_WORD.test(trimmed)) return true;
  // 「Darknet-53 结构图？」这种短问句也算
  return trimmed.length <= 30 && /[？?]/u.test(trimmed);
}

/** 取搜索词：「找一张 Darknet-53 的结构图」→「Darknet-53 的结构图」。 */
export function extractImageQuery(text: string): string {
  let trimmed = text.trim();
  trimmed = trimmed.replace(
    /^(?:帮我|给我|替我|麻烦你?|你)?\s*(?:找|搜|来|发|要|弄|整)(?:一下|一张|张|个|一个)?\s*/u,
    '',
  );
  trimmed = trimmed.replace(/^(?:看看|看一下|看下|给我看看|想看)\s*/u, '');
  trimmed = trimmed.replace(/[？?。！!]+$/u, '').trim();
  const query = trimmed.length >= 2 ? trimmed : text.trim();
  return query.slice(0, 40);
}
