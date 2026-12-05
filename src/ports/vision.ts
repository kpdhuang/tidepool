import type { ImageRef } from '../core/types.js';

/** 识图端口：OCR / 本地 VLM / 云端视觉都实现它。 */
export interface VisionPort {
  /** 返回可读的图片描述；识别不出时返回空字符串。 */
  describe(images: readonly ImageRef[], hint?: string): Promise<string>;
}
