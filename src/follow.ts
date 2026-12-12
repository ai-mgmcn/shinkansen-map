/**
 * How the camera follows the train. At real speed the train barely moves, so the camera glides to it now and then.
 * When the replay runs faster the train covers kilometres between two looks, so the camera has to be moved on every tick
 * (a glide from where the train was 1.5 s ago would trail far behind it), and from x600 up the steps are so large that
 * the camera jumps straight to the train instead of gliding.
 */
export const FAST_JUMP_SPEED = 600;

/** `null` = do nothing this tick. `duration` 0 = jump, otherwise glide that many milliseconds. */
export function followPlan(speed: number, sinceLastMs: number): { duration: number } | null {
  if (speed <= 1) return sinceLastMs > 1500 ? { duration: 1400 } : null;
  if (sinceLastMs < 200) return null;
  return { duration: speed >= FAST_JUMP_SPEED ? 0 : 200 };
}
