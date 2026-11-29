import { FREE_KICK as FK } from '../../shared/tuning';
import type { Difficulty } from '../../shared/types';
import {
  GOAL_X,
  GOAL_Y,
  ballContact,
  crossing,
  strikeBall,
  type Dive,
  type KickSetup,
  type ScreenPoint,
  type Strike,
} from './rules';

// The computer's side of a Penalty shootout, and the player's dive swipe.
// Pure, so checks/freekick-check.ts drives it. Directions are world y:
// seen from behind the shooter, +y is the left of the screen.

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

// A shot that crosses the goal line at (y, z): the lift is found by halving,
// as the ball ends higher the lower it is struck.
export function strikeAt(
  setup: KickSetup,
  y: number,
  z: number,
  power: number
): Strike {
  let lo = -1;
  let hi = 1;
  let strike: Strike = { power, targetY: y, contact: ballContact(0, 0) };
  for (let i = 0; i < 14; i++) {
    const loft = (lo + hi) / 2;
    strike = { power, targetY: y, contact: ballContact(0, loft) };
    const at = crossing(strikeBall(setup.spot, strike), GOAL_X);
    if (at && at.z < z) lo = loft;
    else hi = loft;
  }
  return strike;
}

// The computer's next penalty. Every roll is made here, so one seeded
// stream gives everyone on a post the same kick and the same hint.
export function botKick(
  difficulty: Difficulty,
  setup: KickSetup,
  rand: () => number
) {
  const { half, barZ } = setup.goal;
  const centre = rand() < FK.penaltyCentreChance;
  const side = rand() < 0.5 ? -1 : 1;
  const [near = 0, far = 1] = FK.penaltySpread[difficulty];
  const share = centre ? rand() * 0.2 : lerp(near, far, rand());
  let y = GOAL_Y + side * share * half;
  const [low = 0, high = 0] = FK.penaltyHeight;
  let z = lerp(low, high, rand());
  const missed = rand() < FK.penaltyMiss[difficulty];
  const over = rand() < 0.5;
  const beyond = lerp(25, 60, rand());
  if (missed && over) z = barZ + beyond;
  else if (missed) y = GOAL_Y + side * (half + beyond);
  const [soft = 0, hard = 0] = FK.penaltyPower;
  const power = lerp(soft, hard, rand());
  // The run-up's hint: the side the shot is going, unless it bluffs.
  const heading: -1 | 0 | 1 =
    Math.abs(y - GOAL_Y) < half * 0.25 ? 0 : y > GOAL_Y ? 1 : -1;
  const truthful = rand() < FK.penaltyHintTruth[difficulty];
  const wrong: (-1 | 0 | 1)[] = ([-1, 0, 1] as const).filter(
    (s) => s !== heading
  );
  const hint = truthful ? heading : (wrong[Math.floor(rand() * 2)] ?? 0);
  return {
    y,
    z,
    power,
    hint,
    strike: strikeAt(setup, y, z, power),
  };
}
export type BotKick = ReturnType<typeof botKick>;

// Dive too early and the computer puts the ball the other way.
export function botStrike(
  setup: KickSetup,
  kick: BotKick,
  dive: Dive | null
): Strike {
  if (
    !dive ||
    dive.side === 0 ||
    dive.at >= -FK.penaltyEarlySec ||
    (kick.y - GOAL_Y) * dive.side < 0 // already going the other way
  )
    return kick.strike;
  const wide = Math.max(Math.abs(kick.y - GOAL_Y), setup.goal.half * 0.6);
  return strikeAt(setup, GOAL_Y - dive.side * wide, kick.z, kick.power);
}

// The computer's keeper against the player's shot: sometimes it reads where
// the ball is going, otherwise it guesses.
export function botDive(
  difficulty: Difficulty,
  setup: KickSetup,
  strike: Strike,
  rand: () => number
): Dive {
  const reads = rand() < FK.penaltyKeeperRead[difficulty];
  const guess = rand();
  const guessReach = lerp(100, setup.level.diveReach, rand());
  const guessHigh = rand() < 0.4;
  const at = FK.penaltyKeeperDelaySec[difficulty];
  const ball = reads
    ? crossing(strikeBall(setup.spot, strike), GOAL_X - FK.keeperLineOff)
    : null;
  if (!ball) {
    const side = guess < 0.42 ? -1 : guess < 0.84 ? 1 : 0;
    return { at, side, reach: guessReach, high: guessHigh, jump: false };
  }
  const off = ball.y - GOAL_Y;
  if (Math.abs(off) <= FK.keeperStandReach)
    return {
      at,
      side: 0,
      reach: 0,
      high: true,
      jump: ball.z > FK.keeperStandReachZ,
    };
  return {
    at,
    side: off < 0 ? -1 : 1,
    reach: clamp(Math.abs(off) + 8, FK.penaltyDiveMin, setup.level.diveReach),
    high: ball.z > FK.penaltyDiveSplitZ,
    jump: false,
  };
}

// The player's dive from a swipe: sideways dives that way (further with a
// longer swipe, high if angled up) and straight up jumps. Too short: none.
export function readDive(
  points: readonly ScreenPoint[]
): Omit<Dive, 'at'> | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  const dx = last.x - first.x;
  const up = first.y - last.y;
  const length = Math.hypot(dx, up);
  if (length < FK.penaltySwipeMinPx) return null;
  const angle = (Math.atan2(up, Math.abs(dx)) * 180) / Math.PI;
  if (angle >= FK.penaltyJumpDeg)
    return { side: 0, reach: 0, high: true, jump: true };
  if (angle <= -FK.penaltyJumpDeg) return null; // straight down
  const share = clamp(
    (length - FK.penaltySwipeMinPx) /
      (FK.penaltySwipeFullPx - FK.penaltySwipeMinPx),
    0,
    1
  );
  return {
    side: dx > 0 ? -1 : 1, // screen right is world -y
    reach: lerp(FK.penaltyDiveMin, FK.keeperDiveReach[1] ?? 160, share),
    high: angle >= FK.penaltyHighDeg,
    jump: false,
  };
}

export const hintText = (hint: -1 | 0 | 1) =>
  `THEIR EYES: ${hint === 0 ? 'MIDDLE' : hint > 0 ? '<< LEFT' : 'RIGHT >>'}`;
