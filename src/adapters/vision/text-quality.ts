const PRINTABLE =
  /^[\p{L}\p{N}\s.,!?'"“”‘’\-:;()\[\]…、。！？；：（）【】《》]+$/u;

/** 过滤 OCR 在插画/照片上产生的大段随机字符，保留可读中文或英文行。 */
export function cleanReadableText(text: string): string {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => {
      if (line.length < 2) return false;
      const cjk = (line.match(/[\u4e00-\u9fff]/g) ?? []).length;
      const visible = line.replace(/\s/g, '').length;
      if (visible === 0) return false;
      if (cjk >= 2 && cjk / visible >= 0.3) return true;
      if (!PRINTABLE.test(line)) return false;
      const words = line.match(/[A-Za-z]{3,}/g) ?? [];
      const letters = (line.match(/[A-Za-z]/g) ?? []).length;
      const ratio = letters / visible;
      return words.length >= 2 && ratio >= 0.55;
    })
    .join('\n')
    .trim();
}
