// A train runs on one line, or on a through route made of several. These say which lines it belongs to.
import type { Train } from './types';

/** The ids of the lines a train runs on, in travel order. */
export const trainLines = (t: Pick<Train, 'line' | 'lines'>): string[] => (t.lines && t.lines.length > 0 ? t.lines : [t.line]);

/** Whether a train runs on the given line (for a through train: any of its lines). */
export const onLine = (t: Pick<Train, 'line' | 'lines'>, lineId: string): boolean => trainLines(t).includes(lineId);
