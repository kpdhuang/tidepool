export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

/** 联网搜索端口：实现可以是 Bing、SearXNG 或付费 API。 */
export interface WebSearchPort {
  search(query: string, limit?: number): Promise<SearchHit[]>;
}
