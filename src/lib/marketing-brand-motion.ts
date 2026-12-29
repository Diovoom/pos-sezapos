const SLIDE_DISTANCE = 120;
const MARK_TRAVEL = 54;

function clampProgress(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** The shell's viewport position reflects both window and body scrolling. */
export function brandScrollProgress(shellTop: number): number {
  return clampProgress(-shellTop / SLIDE_DISTANCE);
}

/** Slide the upright mark left as the page moves down, and back on reverse scroll. */
export function brandMotion(value: number) {
  const progress = clampProgress(value);
  return {
    markX: MARK_TRAVEL * (1 - progress),
    // Reveal the complete name only after the mark reaches its left position.
    // Never paint a partial or translucent wordmark over the centered logo.
    wordmarkVisible: progress === 1,
  };
}
