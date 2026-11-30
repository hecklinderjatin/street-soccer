import {
  endlessFreeKick,
  infinitySkill,
  shrinkShare,
  type FreeKickChallengeConfig,
} from '../../shared/freeKickChallenge';
import { FREE_KICK as FK } from '../../shared/tuning';

// The exact post kicks Practice can load (user request, 2026-11-11): every
// Challenge round, or Infinity's kick after N goals at points through its
// climb and deep into Pro+. `round` is the 0-based round / goals scored.
export type PracticePick = { round: number; label: string };

export function practicePicks(config: FreeKickChallengeConfig): PracticePick[] {
  if (config.mode === 'custom') return [];
  // A shootout practises one side: shooting is the default, this is saving.
  if (config.mode === 'penalty') return [{ round: 1, label: 'SAVING' }];
  if (config.mode === 'target')
    return FK.aimPracticeGoals.map((goals) => ({
      round: goals,
      label: `BULLSEYE ${goals + 1}`,
    }));
  if (config.mode === 'shrink')
    return FK.shrinkPracticeGoals.map((goals) => ({
      round: goals,
      label: `SHRINK GOAL ${goals + 1} (SIZE ${Math.round(shrinkShare(goals).width * 100)}%)`,
    }));
  if (endlessFreeKick(config))
    return FK.infinityPracticeGoals.map((goals) => ({
      round: goals,
      label: `INFINITY GOAL ${goals + 1} (${infinitySkill(goals)})`,
    }));
  return Array.from({ length: config.goals }, (_, round) => ({
    round,
    label: `CHALLENGE ROUND ${round + 1}`,
  }));
}

// What the on-screen button that moves Practice on is called.
export const practiceNextLabel = (
  config: FreeKickChallengeConfig,
  round: number | null
) =>
  config.mode === 'penalty'
    ? 'NEXT KICK'
    : round === null
    ? 'NEW SPOT'
    : endlessFreeKick(config)
      ? 'NEXT GOAL'
      : 'NEXT ROUND';
