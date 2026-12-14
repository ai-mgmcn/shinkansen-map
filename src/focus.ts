// Redrawing a part of the panel replaces its buttons. Whoever was using one with the keyboard (or a screen reader) must not be
// thrown back to the top of the page: the same control is found again in the new HTML by its data attribute.

/** The data attributes that name a control in the panel, in order of preference. */
const KEYS = ['stop', 'stops', 'delay', 'hitStation', 'train', 'line', 'more', 'lang', 'speed'] as const;

/** `hitStation` (the dataset name) is `data-hit-station` in HTML. */
const attr = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const quote = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`;

/** A selector that finds the control again after a redraw, or null when the element is not one of ours. */
export function focusSelector(dataset: Record<string, string | undefined>): string | null {
  for (const k of KEYS) {
    const v = dataset[k];
    if (v !== undefined) return `[data-${attr(k)}=${quote(v)}]`;
  }
  return null;
}
