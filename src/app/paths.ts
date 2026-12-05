/** 所有运行数据的路径集中在这里，别再散落在各 CLI 里。 */
export interface DataPaths {
  memory: string;
  events: string;
  defer: string;
  intents: string;
  sendState: string;
  sendHealth: string;
  dripState: string;
  cannedState: string;
  deferReplyState: string;
  intentState: string;
  relations: string;
  silenceOutcomes: string;
  outcomes: string;
  threads: string;
}

export function dataPaths(dir = 'data'): DataPaths {
  const base = dir.replace(/\/+$/, '');
  return {
    memory: `${base}/memory.json`,
    events: `${base}/events.jsonl`,
    defer: `${base}/defer.jsonl`,
    intents: `${base}/intents.jsonl`,
    sendState: `${base}/send-state.json`,
    sendHealth: `${base}/send-health.json`,
    dripState: `${base}/drip-state.json`,
    cannedState: `${base}/canned-state.json`,
    deferReplyState: `${base}/defer-state.json`,
    intentState: `${base}/intent-state.json`,
    relations: `${base}/relations.json`,
    silenceOutcomes: `${base}/silence-outcomes.jsonl`,
    outcomes: `${base}/outcomes.jsonl`,
    threads: `${base}/threads.json`,
  };
}

export const PATHS: DataPaths = dataPaths();
