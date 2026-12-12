// What the side panel / bottom sheet covers of the map, as the camera's padding. With it, "centre on this train" means the
// middle of the part of the map you can still see, so a train that is flown to is never hidden behind the panel.

export interface Pad {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The part of the screen that must stay clear of the camera's centre: the top bar, and the panel (side on a desktop, bottom on a phone). */
export function viewPadding(panel: Box, viewport: { width: number; height: number }, narrow: boolean, minVisible = 140): Pad {
  const top = narrow ? 110 : 72; // the top bar(s)
  if (narrow) {
    const bottom = Math.min(Math.max(0, Math.round(viewport.height - panel.top)), Math.max(0, viewport.height - top - minVisible));
    return { top, right: 0, bottom, left: 0 };
  }
  const left = Math.min(Math.max(0, Math.round(panel.right)), Math.max(0, viewport.width - minVisible));
  return { top, right: 0, bottom: 0, left };
}

export const samePad = (a: Pad, b: Pad): boolean => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

/** The padding for fitting a whole route or fleet into view: what the panel covers, plus a margin of air on every side. */
export const framed = (pad: Pad, margin = 40): Pad => ({ top: pad.top + margin, right: pad.right + margin, bottom: pad.bottom + margin, left: pad.left + margin });
