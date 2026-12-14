import { describe, expect, it } from 'vitest';
import { focusSelector } from '../src/focus';

describe('focusSelector', () => {
  it('names a control by its data attribute, so it can be found again after a redraw', () => {
    expect(focusSelector({ stop: '東京' })).toBe('[data-stop="東京"]');
    expect(focusSelector({ delay: '+1' })).toBe('[data-delay="+1"]');
    expect(focusSelector({ train: 'tokaido-down-1430' })).toBe('[data-train="tokaido-down-1430"]');
    expect(focusSelector({ line: '' })).toBe('[data-line=""]'); // the "all lines" button
    expect(focusSelector({ hitStation: '新大阪' })).toBe('[data-hit-station="新大阪"]'); // a station in the search results
  });
  it('prefers the most specific attribute', () => {
    expect(focusSelector({ train: 't', stop: 's' })).toBe('[data-stop="s"]');
  });
  it('quotes what would break the selector', () => {
    expect(focusSelector({ stop: 'a"b\\c' })).toBe('[data-stop="a\\"b\\\\c"]');
  });
  it('is null for an element that is not one of the panel controls', () => {
    expect(focusSelector({})).toBeNull();
    expect(focusSelector({ other: 'x' })).toBeNull();
  });
});
