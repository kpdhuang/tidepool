import type { Turn } from '../core/types.js';

export interface LedgerSnapshot {
  v: 1;
  turns: Turn[];
}
