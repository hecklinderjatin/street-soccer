import { casualConfig } from './casual';
import { CHAOS_EFFECTS, type ChaosEffect } from './chaos';
import {
  FREE_KICK_CHALLENGE_DEFAULT,
  parseFreeKickChallenge,
  type FreeKickChallengeConfig,
} from './freeKickChallenge';
import { parseMatchConfig } from './matchConfig';
import { CHAOS, DAILY, FREE_KICK as FK } from './tuning';
import { DIFFICULTIES, type Difficulty, type MatchConfig } from './types';

// The Custom game screen (user request, 2026-11-30): one unranked setup
// screen with three tabs. Match is the old Custom match. Chaos plays a
// Custom match with one twist: a Chaos effect, Turndown or Target. Free
// kick plays any Free Kick mode with the player's own settings. Nothing
// here ranks or saves to a leaderboard.

export const CUSTOM_TABS = ['match', 'chaos', 'freekick'] as const;
export type CustomTab = (typeof CUSTOM_TABS)[number];

export const CHAOS_PICKS = [...CHAOS_EFFECTS, 'turndown', 'target'] as const;
export type ChaosPick = (typeof CHAOS_PICKS)[number];

export const FREE_KICK_PICKS = [
  'challenge',
  'infinity',
  'shrink',
  'target',
  'penalty',
] as const;
export type FreeKickPick = (typeof FREE_KICK_PICKS)[number];

export type CustomFreeKick = {
  pick: FreeKickPick;
  goals: number; // Challenge: goals to win
  kicks: number; // Penalty: kicks each
  lives: number; // Challenge, Infinity, Shrink, Target
  distanceM: number; // Challenge
  wallGapM: number; // Challenge
  difficulty: Difficulty; // Challenge, Shrink, Penalty
};

export type CustomState = {
  tab: CustomTab;
  match: MatchConfig; // kits, shapes, AI level and length (Match and Chaos)
  chaos: { pick: ChaosPick; strength: number };
  freeKick: CustomFreeKick;
};

export const CUSTOM_STORAGE_KEY = 'street-soccer:custom:v1';
// A Play pressed for a game the other page hosts: that page starts it.
export const CUSTOM_LAUNCH_KEY = 'street-soccer:custom:launch';
export const CUSTOM_LAUNCH_MS = 60_000; // older launch requests are ignored

export const CHAOS_STRENGTH_STEP = 10;
export const chaosStrengthRange = (pick: ChaosPick) =>
  pick === 'slippery'
    ? { min: 100, max: CHAOS.maxPercent }
    : { min: CHAOS.minPercent, max: CHAOS.maxPercent };
// Only the three effects have a strength.
export const chaosHasStrength = (pick: ChaosPick): pick is ChaosEffect =>
  CHAOS_EFFECTS.some((effect) => effect === pick);

export const CUSTOM_FREE_KICK_CHOICES = {
  goals: range(1, FK.challengeMaxGoals),
  kicks: range(1, FK.penaltyTurns.max),
  lives: range(1, FK.challengeMaxLives),
  distances: FK.challengeDistanceChoicesM,
  wallGaps: FK.challengeWallGapChoicesM,
  difficulties: DIFFICULTIES,
};

export function customDefaults(): CustomState {
  return {
    tab: 'match',
    match: casualConfig(),
    chaos: { pick: 'power', strength: 120 },
    freeKick: {
      pick: 'challenge',
      goals: FREE_KICK_CHALLENGE_DEFAULT.goals,
      kicks: FK.penaltyTurns.default,
      lives: FREE_KICK_CHALLENGE_DEFAULT.lives,
      distanceM: FREE_KICK_CHALLENGE_DEFAULT.distanceM,
      wallGapM: FREE_KICK_CHALLENGE_DEFAULT.wallGapM,
      difficulty: FREE_KICK_CHALLENGE_DEFAULT.difficulty,
    },
  };
}

// Saved state (or anything else) as a valid state: unknown or out-of-range
// parts fall back to the defaults one by one.
export function parseCustomState(value: unknown): CustomState {
  const base = customDefaults();
  if (typeof value !== 'object' || value === null) return base;
  const get = (key: string): unknown => Reflect.get(value, key);
  const tab = CUSTOM_TABS.find((t) => t === get('tab')) ?? base.tab;
  const match = casualConfig(get('match'));
  const chaosRaw = get('chaos');
  const chaosGet = (key: string): unknown =>
    typeof chaosRaw === 'object' && chaosRaw !== null
      ? Reflect.get(chaosRaw, key)
      : undefined;
  const pick =
    CHAOS_PICKS.find((p) => p === chaosGet('pick')) ?? base.chaos.pick;
  const strength = clampStrength(pick, chaosGet('strength'));
  const fkRaw = get('freeKick');
  const fkGet = (key: string): unknown =>
    typeof fkRaw === 'object' && fkRaw !== null
      ? Reflect.get(fkRaw, key)
      : undefined;
  const c = CUSTOM_FREE_KICK_CHOICES;
  const one = <T>(choices: readonly T[], key: string, fallback: T) =>
    choices.find((choice) => choice === fkGet(key)) ?? fallback;
  const fk = base.freeKick;
  return {
    tab,
    match,
    chaos: { pick, strength },
    freeKick: {
      pick: one(FREE_KICK_PICKS, 'pick', fk.pick),
      goals: one(c.goals, 'goals', fk.goals),
      kicks: one(c.kicks, 'kicks', fk.kicks),
      lives: one(c.lives, 'lives', fk.lives),
      distanceM: one(c.distances, 'distanceM', fk.distanceM),
      wallGapM: one(c.wallGaps, 'wallGapM', fk.wallGapM),
      difficulty: one(c.difficulties, 'difficulty', fk.difficulty),
    },
  };
}

export function clampStrength(pick: ChaosPick, value: unknown) {
  const { min, max } = chaosStrengthRange(pick);
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 100;
  const stepped = Math.round(n / CHAOS_STRENGTH_STEP) * CHAOS_STRENGTH_STEP;
  return Math.min(max, Math.max(min, stepped));
}

// The Chaos tab's match: the Match tab's teams and level with its twist.
// Turndown always runs to its five-minute cap.
export function customChaosConfig(state: CustomState): MatchConfig {
  const { pick, strength } = state.chaos;
  const raw = {
    ...state.match,
    mode: 'casual',
    ...(chaosHasStrength(pick)
      ? {
          dailyMode: 'chaos',
          chaosEffect: pick,
          chaosStrength: clampStrength(pick, strength),
        }
      : { dailyMode: pick }),
    ...(pick === 'turndown' ? { durationSec: DAILY.turndownCapSec } : {}),
  };
  const parsed = parseMatchConfig(raw);
  return typeof parsed === 'string' ? state.match : parsed;
}

// The Free kick tab's run. Kits come from the Match tab: the kicker wears
// your kit, the wall the opponent's.
export function customFreeKickConfig(
  state: CustomState
): FreeKickChallengeConfig {
  const fk = state.freeKick;
  const parsed = parseFreeKickChallenge({
    mode: fk.pick,
    kicker: state.match.home.jersey,
    wall: state.match.away.jersey,
    lives: fk.lives,
    goals: fk.pick === 'penalty' ? fk.kicks : fk.goals,
    distanceM: fk.distanceM,
    wallGapM: fk.wallGapM,
    difficulty: fk.difficulty,
  });
  return typeof parsed === 'string' ? FREE_KICK_CHALLENGE_DEFAULT : parsed;
}

function range(lo: number, hi: number) {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}
