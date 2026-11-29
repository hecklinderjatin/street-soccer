import { context } from '@devvit/web/client';

// Target Practice is solo: the screens name the player, not a team.
export const playerName = () => context?.username ?? 'YOU';
