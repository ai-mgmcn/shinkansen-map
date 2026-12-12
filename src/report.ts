// Sending a report to the shared backend. The device token is random and kept on this device only; it is
// how the backend counts "different people" without knowing who they are.
import type { NetLine, Train } from './types';
import { trainLines } from './membership';

export const DEVICE_KEY = 'shinkansen.device';

export interface TokenStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export type Report =
  | { kind: 'delay'; trainId: string; delayMin: number }
  | { kind: 'suspension'; line: string; from?: string; to?: string; clear?: boolean };

/** This device's random token (created on first use). Matches what the backend accepts: 16-64 of A-Z a-z 0-9 _ -. */
export function deviceToken(store: TokenStore, random: () => number = Math.random): string {
  try {
    const t = store.getItem(DEVICE_KEY);
    if (t && /^[A-Za-z0-9_-]{16,64}$/.test(t)) return t;
  } catch {
    /* storage blocked: a token for this page view only */
  }
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const t = Array.from({ length: 32 }, () => chars[Math.floor(random() * chars.length) % chars.length]).join('');
  try {
    store.setItem(DEVICE_KEY, t);
  } catch {
    /* ignored */
  }
  return t;
}

/** The line a suspended section belongs to: the first of the train's lines that has both stations. */
export function sectionLine(lines: NetLine[], train: Pick<Train, 'line' | 'lines'>, from: string, to: string): string | null {
  for (const id of trainLines(train)) {
    const l = lines.find((x) => x.id === id);
    if (l && l.stations.some((s) => s.name === from) && l.stations.some((s) => s.name === to)) return id;
  }
  return null;
}

export type SendResult = 'sent' | 'limited' | 'failed';
type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number }>;

export async function sendReport(baseUrl: string, token: string, report: Report, fetchFn: FetchFn = fetch as unknown as FetchFn): Promise<SendResult> {
  try {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, '')}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device': token },
      body: JSON.stringify(report),
    });
    return res.status === 204 || res.status === 200 ? 'sent' : res.status === 429 ? 'limited' : 'failed';
  } catch {
    return 'failed';
  }
}
