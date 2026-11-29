import {
  endlessJourney,
  type FreeKickChallengeConfig,
} from './freeKickChallenge';
import type { JourneySettings, JourneyResult } from './journeys';

export function freeKickJourneySettings(
  config: FreeKickChallengeConfig,
  practice: boolean,
  level: number,
  rematch: boolean
): JourneySettings {
  return {
    mode: practice
      ? 'freekick-practice'
      : // (Playground posts report as one-goal Challenges)
        config.mode === 'penalty'
        ? 'freekick-penalty'
        : (endlessJourney(config) ?? 'freekick-challenge'),
    difficulty: config.difficulty,
    durationSec: 0,
    rematch,
    level,
    goalTarget: practice ? 0 : config.goals,
    lives: practice ? 0 : config.lives,
  };
}
export function freeKickJourneyResult(
  practice: boolean,
  won: boolean,
  goals: number,
  shots: number,
  points: number,
  elapsed: number,
  quit: boolean,
  // The post's endless mode, if it has one.
  endless?: ReturnType<typeof endlessJourney>,
  penalty = false
): JourneyResult {
  return {
    mode: practice
      ? 'freekick-practice'
      : penalty
        ? 'freekick-penalty'
        : (endless ?? 'freekick-challenge'),
    outcome:
      quit || practice
        ? 'quit'
        : endless
          ? 'completed'
          : won
            ? 'cleared'
            : 'failed',
    goalsFor: goals,
    goalsAgainst: Math.max(0, shots - goals),
    points,
    elapsedSec: Math.ceil(Math.max(0, elapsed)),
  };
}
