/** Animation length, or none when the user asks for reduced motion. */
export const motionMs = (ms: number, reduce: boolean): number => (reduce ? 0 : ms);
