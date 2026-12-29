const ROLL_DISTANCE = 120;
const MARK_TRAVEL = 54;
const WORDMARK_GAP = 58;

function clampProgress(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** The shell's viewport position reflects both window and body scrolling. */
export function brandScrollProgress(shellTop: number): number {
  return clampProgress(-shellTop / ROLL_DISTANCE);
}

/** Scroll-linked motion: centered mark, one leftward roll, then a clean wordmark reveal. */
export function brandMotion(value: number) {
  const progress = clampProgress(value);
  const markX = MARK_TRAVEL * (1 - progress);
  const reveal = clampProgress((progress - 0.65) / 0.35);
  return {
    markX,
    rotation: -360 * progress,
    // The text never crosses underneath the moving mark.
    wordmarkX: markX + WORDMARK_GAP,
    // Delay opacity until the complete wordmark has space to appear.
    wordmarkOpacity: reveal * reveal * (3 - 2 * reveal),
  };
}
