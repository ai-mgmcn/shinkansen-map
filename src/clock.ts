// The app's clock. Live by default; it can also be set to a time of day and run faster, to replay a day.
import { jstSeconds } from './position';

export const MAX_SPEED = 3600;
const DAY_MS = 86_400_000;
const JST_MS = 9 * 3_600_000;

/** Epoch milliseconds of 00:00 JST on the JST day that contains `ms`. */
export const jstMidnight = (ms: number): number => Math.floor((ms + JST_MS) / DAY_MS) * DAY_MS - JST_MS;

export interface Clock {
  now(): Date;
  isLive(): boolean;
  speed(): number;
  /** Seconds since 00:00 JST of the clock's current time. */
  daySec(): number;
  /** Jump to a time of day (seconds since 00:00 JST, today). Stops following real time. */
  goTo(daySec: number): void;
  /** Run at `n` times real speed (0 pauses). From the live clock this starts a replay at the current time. */
  setSpeed(n: number): void;
  /** Back to real time. */
  live(): void;
}

export function createClock(wall: () => number = Date.now): Clock {
  let isLive = true;
  let base = 0; // simulated epoch ms at wallAt
  let wallAt = 0;
  let spd = 1;
  const nowMs = () => (isLive ? wall() : base + (wall() - wallAt) * spd);
  return {
    now: () => new Date(nowMs()),
    isLive: () => isLive,
    speed: () => (isLive ? 1 : spd),
    daySec: () => jstSeconds(new Date(nowMs())),
    goTo(daySec) {
      const sec = Math.min(Math.max(Number.isFinite(daySec) ? daySec : 0, 0), 2 * 86400 - 1);
      base = jstMidnight(nowMs()) + sec * 1000;
      wallAt = wall();
      isLive = false;
    },
    setSpeed(n) {
      const v = Math.min(Math.max(Number.isFinite(n) ? n : 1, 0), MAX_SPEED);
      base = nowMs(); // keep the current time when the speed changes
      wallAt = wall();
      spd = v;
      isLive = false;
    },
    live() {
      isLive = true;
      spd = 1;
    },
  };
}
