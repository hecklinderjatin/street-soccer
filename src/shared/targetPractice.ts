import { BALL, PITCH, TARGET } from './tuning';

// Target Practice: one target at a time on the far wall (y = 0). A post's
// sequence is fixed, so every player on it gets the same targets in order.

export type WallTarget = {
  x: number; // along the wall, world px
  z: number; // centre height
  radius: number;
};

// Smaller every few hits, down to a minimum.
export const targetRadius = (index: number) =>
  Math.max(
    TARGET.minRadius,
    TARGET.firstRadius -
      Math.floor(index / TARGET.hitsPerSize) * TARGET.radiusStep
  );

// A small seeded generator (mulberry32) from a text seed.
function seeded(text: string) {
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The sequence's target number `index` (0 = first). Each lands between
// TARGET.minStepX and maxStepX along the wall from the one before.
export function targetAt(seed: string, index: number): WallTarget {
  const rand = seeded(seed);
  const lo = PITCH.width * TARGET.edgeShare;
  const span = PITCH.width - 2 * lo;
  let x = PITCH.width / 2;
  let height = 0;
  for (let i = 0; i <= index; i++) {
    // Uniform over the stretches of wall in range, left and right of the
    // previous target.
    const leftLo = Math.max(lo, x - TARGET.maxStepX);
    const rightLo = Math.min(lo + span, x + TARGET.minStepX);
    const left = Math.max(0, x - TARGET.minStepX - leftLo);
    const right = Math.min(lo + span, x + TARGET.maxStepX) - rightLo;
    const pick = rand() * (left + right);
    x = pick < left ? leftLo + pick : rightLo + pick - left;
    height = rand();
  }
  const radius = targetRadius(index);
  const bottom = radius + TARGET.floorGap;
  return { x, z: bottom + height * Math.max(0, TARGET.maxZ - bottom), radius };
}

type BallPoint = { x: number; y: number; z: number };

// Whether a ball that went from `from` into the far wall at `to` struck the
// target: where its centre met the wall, a graze counting.
export function hitsTarget(
  from: BallPoint,
  to: BallPoint,
  target: WallTarget
) {
  const travel = from.y - to.y;
  const share =
    travel > 0
      ? Math.min(1, Math.max(0, (from.y - BALL.radius) / travel))
      : 1;
  const x = from.x + (to.x - from.x) * share;
  const z = from.z + (to.z - from.z) * share + BALL.radius;
  return (
    Math.hypot(x - target.x, z - target.z) <=
    target.radius + BALL.radius * TARGET.grazeShare
  );
}
