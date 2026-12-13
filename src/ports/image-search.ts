/** 图片搜索：给「找张图」用，返回直链和来源页。 */
export interface ImageHit {
  url: string;
  title?: string;
  pageUrl?: string;
  thumbnail?: string;
}

export interface ImageSearchPort {
  search(query: string, limit?: number): Promise<ImageHit[]>;
}
