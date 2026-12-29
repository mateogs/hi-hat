// The turntable's proportions, in centimeters, seen from above: x runs to the
// right and z toward the viewer, with the middle of the deck at 0, 0.

export const DECK = { width: 46, depth: 36 };
export const PLATTER = { x: -5.2, z: 0, radius: 16.9 };
export const RECORD = { radius: 15.1, labelRadius: 5, grooveStart: 14.5, grooveEnd: 6.3 };
export const ARM = { x: 13, z: -11.3, length: 23 };
export const FADER = { x: 18.8, z: 6, travel: 5 };
/** The knob turns this far each way from straight up. */
export const VOLUME = { x: 18.8, z: -5.4, radius: 1.6, turn: 0.75 * Math.PI };

/** Seconds of music in one turn at 33⅓ rpm. */
export const SECONDS_PER_TURN = 1.8;
/** The fader goes this far each way, as on most DJ decks. */
export const PITCH_RANGE = 0.08;

const toSpindle = { x: PLATTER.x - ARM.x, z: PLATTER.z - ARM.z };
const spindleDistance = Math.hypot(toSpindle.x, toSpindle.z);
const spindleAngle = Math.atan2(toSpindle.x, toSpindle.z);

/** Turn of the arm that puts the needle this far from the spindle. 0 points at the viewer. */
export function armAngleAt(radius: number) {
  const cos =
    (spindleDistance ** 2 + ARM.length ** 2 - radius ** 2) /
    (2 * spindleDistance * ARM.length);
  return spindleAngle + Math.acos(Math.min(1, Math.max(-1, cos)));
}

/** Distance from needle to spindle for a turn of the arm. */
export function needleRadiusAt(angle: number) {
  return Math.sqrt(
    spindleDistance ** 2 +
      ARM.length ** 2 -
      2 * spindleDistance * ARM.length * Math.cos(angle - spindleAngle),
  );
}

/** Where the needle sits when this share of the song (0 to 1) has played. */
export function radiusAtProgress(progress: number) {
  return RECORD.grooveStart + (RECORD.grooveEnd - RECORD.grooveStart) * progress;
}

export function progressAtRadius(radius: number) {
  const progress =
    (RECORD.grooveStart - radius) / (RECORD.grooveStart - RECORD.grooveEnd);
  return Math.min(1, Math.max(0, progress));
}

/** Shortest signed turn from one angle to another. */
export function turnBetween(from: number, to: number) {
  const turn = (to - from) % (2 * Math.PI);
  if (turn > Math.PI) return turn - 2 * Math.PI;
  if (turn < -Math.PI) return turn + 2 * Math.PI;
  return turn;
}
