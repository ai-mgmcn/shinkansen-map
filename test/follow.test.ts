import { describe, expect, it } from 'vitest';
import { FAST_JUMP_SPEED, followPlan } from '../src/follow';

describe('followPlan', () => {
  it('at real speed glides now and then, not on every tick', () => {
    expect(followPlan(1, 250)).toBeNull();
    expect(followPlan(1, 1500)).toBeNull();
    expect(followPlan(1, 1501)).toEqual({ duration: 1400 });
  });
  it('when the replay runs faster the camera follows on every tick', () => {
    expect(followPlan(60, 250)).toEqual({ duration: 200 });
    expect(followPlan(60, 200)).toEqual({ duration: 200 });
    expect(followPlan(60, 150)).toBeNull(); // not twice within one tick
  });
  it('from x600 up it jumps to the train instead of gliding behind it', () => {
    expect(followPlan(FAST_JUMP_SPEED - 1, 250)).toEqual({ duration: 200 });
    expect(followPlan(FAST_JUMP_SPEED, 250)).toEqual({ duration: 0 });
    expect(followPlan(3600, 250)).toEqual({ duration: 0 });
  });
});
