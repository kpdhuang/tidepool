/** 一个可被“好奇心循环”消费的内容条目。 */
export interface ContentItem {
  id: string;
  title: string;
  url: string;
  source: string;
  author?: string;
  description?: string;
  category?: string;
  tags?: string[];
  views?: number;
  durationSeconds?: number;
  publishedAt?: string;
}

/** 新软件（B站/RSS/GitHub/播客）只要实现这个接口。 */
export interface ContentSource {
  readonly name: string;
  fetch(): Promise<ContentItem[]>;
}
