import { describe, expect, it } from 'vitest';
import { onLine, trainLines } from '../src/membership';

describe('trainLines / onLine', () => {
  it('is the train\'s own line when it runs on one', () => {
    expect(trainLines({ line: 'tokaido' })).toEqual(['tokaido']);
    expect(onLine({ line: 'tokaido' }, 'tokaido')).toBe(true);
    expect(onLine({ line: 'tokaido' }, 'sanyo')).toBe(false);
  });
  it('is every line of a through train, in travel order', () => {
    const t = { line: 'tokaido+sanyo', lines: ['tokaido', 'sanyo'] };
    expect(trainLines(t)).toEqual(['tokaido', 'sanyo']);
    expect(onLine(t, 'tokaido')).toBe(true);
    expect(onLine(t, 'sanyo')).toBe(true);
    expect(onLine(t, 'kyushu')).toBe(false);
  });
  it('ignores an empty list of lines', () => {
    expect(trainLines({ line: 'x', lines: [] })).toEqual(['x']);
  });
});
