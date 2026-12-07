/**
 * A card is held at the left or right edge of a board that shows one day per screen (a phone held upright). This decides when the board
 * steps to the next day, so it can never run away with the card:
 * - the first step comes after `firstMs` at the edge;
 * - while the hold goes on, the next step comes only after the board has been standing still for `nextMs`: the time it spends gliding
 *   to the new day does not count, so every day gets the same long, calm pause before the next one;
 * - moving the card away from the edge (or to the other edge) stops it, and coming back is a fresh first hold.
 */
export interface EdgeStepper {
  /**
   * Call on every frame. `dir`: -1 = held at the left edge, 1 = at the right edge, 0 = not at an edge. `moving`: the board is gliding now.
   * Returns the direction to step the board this frame (-1 / 1), or 0 for no step.
   */
  update(dir: -1 | 0 | 1, moving: boolean, now: number): -1 | 0 | 1;
}

export function createEdgeStepper(firstMs: number, nextMs: number): EdgeStepper {
  let edge = 0; // the side the card is held at now (0 = none)
  let since = 0; // when it got there, or the last moment the board was still moving
  let stepped = false; // already stepped a day during this hold
  return {
    update(dir, moving, now) {
      if (dir !== edge) {
        edge = dir;
        since = now;
        stepped = false;
        return 0;
      }
      if (!dir) return 0;
      if (moving) {
        since = now;
        return 0;
      }
      if (now - since >= (stepped ? nextMs : firstMs)) {
        since = now;
        stepped = true;
        return dir;
      }
      return 0;
    },
  };
}
