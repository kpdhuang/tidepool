/** B 站视频解析端口：只暴露行为层需要的两件事。 */
export interface BilibiliPort {
  extractBvid(text: string): Promise<string | null>;
  describe(text: string): Promise<string | null>;
}
