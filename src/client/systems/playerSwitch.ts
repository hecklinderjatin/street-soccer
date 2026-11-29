import type { Ball } from '../entities/Ball';
import type { Player } from '../entities/Player';
import { interceptPoint } from './ai';
import { AI, INPUT } from '../../shared/tuning';

export type SwitchCycle = {
  players: Player[];
  index: number;
  lastAt: number;
};

// Read-only planning shared by the preview and the actual button press.
export function nextSwitchSelection(
  teammates: Player[],
  controlled: Player,
  ball: Ball,
  preferred: Player | null,
  cycle: SwitchCycle,
  time: number
) {
  if (time - cycle.lastAt <= INPUT.switchCycleSec)
    for (let offset = 1; offset <= cycle.players.length; offset++) {
      const index = (cycle.index + offset) % cycle.players.length;
      const target = cycle.players[index];
      if (target && target !== controlled && target.role !== 'keeper')
        return { players: cycle.players, index, target };
    }
  // No cycle, or nobody left in it (it can hold only the player just picked,
  // and each press keeps it alive): start a fresh order.
  const players = switchOrder(teammates, controlled, ball, preferred);
  return { players, index: 0, target: players[0] ?? null };
}

// Only outfielders can be selected by SWITCH, including an AI priority pick.
export function switchOrder(
  teammates: Player[],
  controlled: Player,
  ball: Ball,
  preferred: Player | null
): Player[] {
  // Their carrier on the ball: teammates goal-side of him (who can still get
  // between him and our goal) come first, nearest first; ones he has already
  // got past (upfield of him, AI.beatenMargin) only after them.
  const carrier =
    ball.owner && ball.owner.team !== controlled.team ? ball.owner : null;
  const dir = controlled.team === 'home' ? 1 : -1; // +1: our goal at x = 0
  const beaten = (p: Player) =>
    carrier !== null && (p.x - carrier.x) * dir > AI.beatenMargin;
  const candidates = teammates
    .filter((p) => p !== controlled && p.role !== 'keeper')
    .map((p) => ({
      player: p,
      beaten: beaten(p),
      time: interceptPoint(p, ball).t,
    }))
    .sort((a, b) => Number(a.beaten) - Number(b.beaten) || a.time - b.time)
    .map(({ player }) => player);
  if (preferred && candidates.includes(preferred))
    return [preferred, ...candidates.filter((p) => p !== preferred)];
  return candidates;
}
