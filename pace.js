// Keeps the game fluent on a computer that cannot keep up: first the picture gets a little less sharp, and only if that is not enough the graphics go to Fast. Told once every few seconds how long a picture took.
// A slow screen or a browser that only shows 60 pictures a second is not a slow computer: under 55 it starts, and a step that does not make the game faster is taken back at once.
export const SLOW = 1000 / 55, GOOD = 1000 / 100, STEPS = [1, 0.85, 0.7, 0.55];
export function pacer() {
  let at = 0, slow = 0, good = 0, tried = 0, ups = 0, stuck = false, crawl = 0;
  return {
    get scale() { return STEPS[at]; },
    /** `ms`: the average time of a picture over the last few seconds of a fight. Returns 'scale' when the sharpness changed, 'fast' when the graphics should go to Fast, else ''. */
    seen(ms) {
      if (tried) { const was = tried; tried = 0; slow = 0; if (ms > was * 0.93) { at--; stuck = true; return 'scale'; } } // it did not help: something else holds the game up
      crawl = ms > 30 && (stuck || at === STEPS.length - 1) ? crawl + 1 : 0; if (crawl >= 2) { crawl = 0; return 'fast'; }
      if (ms > SLOW && !stuck && at < STEPS.length - 1) { good = 0; if (++slow >= 2) { slow = 0; tried = ms; at++; return 'scale'; } return ''; }
      slow = 0;
      if (ms < GOOD && at > 0 && ups < 3) { if (++good >= 4) { good = 0; ups++; at--; return 'scale'; } } else good = 0; // whatever was in the way is over
      return '';
    },
    /** The player chose the graphics: start again from sharp. */
    reset() { at = slow = good = tried = ups = crawl = 0; stuck = false; },
  };
}
