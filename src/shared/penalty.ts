// Free Kick Penalty (user request, 2026-11-29): the player and the computer
// take turns, the player shooting first. Each has the post's number of
// kicks, then one each (sudden death) until one is ahead.

export type ShootoutScore = {
  goals: number; // the player's
  shots: number;
  conceded: number; // the computer's goals
  faced: number; // the computer's kicks
};

// Where the shootout stands; it ends as soon as nobody can catch up.
export function shootout(
  turns: number,
  { goals, shots, conceded, faced }: ShootoutScore
): 'open' | 'won' | 'lost' {
  if (shots <= turns && faced <= turns) {
    if (goals + (turns - shots) < conceded) return 'lost';
    if (conceded + (turns - faced) < goals) return 'won';
    return 'open';
  }
  if (shots !== faced || goals === conceded) return 'open';
  return goals > conceded ? 'won' : 'lost';
}

export const penaltyTurn = ({ shots, faced }: ShootoutScore) =>
  faced < shots ? 'save' : 'shoot';

// A win's leaderboard value, so one number ranks by goal difference and then
// saves. Losses don't rank (0).
export const penaltyScore = (difference: number, saves: number) =>
  difference > 0 ? difference * 100 + Math.min(99, saves) : 0;

export const penaltyScoreLabel = (value: number) => {
  const saves = value % 100;
  return `+${Math.floor(value / 100)}, ${saves} ${saves === 1 ? 'save' : 'saves'}`;
};
