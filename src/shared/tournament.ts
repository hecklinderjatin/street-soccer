// The Penalty Tournament (user request, 2026-11-29): two players on their own
// phones, taking turns: one shoots, the other saves, then the shooter
// watches the resolved kick before they swap. This file is the whole match, with
// no network or storage, so checks/tournament-check.ts drives it.

import {
  GOAL_Y,
  ballContact,
  penaltyKick,
  playToEnd,
  startPlay,
  type Dive,
  type Outcome,
  type Strike,
} from './freeKickRules';
import {
  FREE_KICK_CHALLENGE_DEFAULT,
  type FreeKickChallengeConfig,
} from './freeKickChallenge';
import { shootout, type ShootoutScore } from './penalty';
import { FREE_KICK as FK, TOURNAMENT as T } from './tuning';
import type { JerseyColor } from './types';

// ---- The post ---------------------------------------------------------------

export type TournamentConfig = { mode: 'penalty'; endsAt: number };

export function parseTournament(postData: unknown): TournamentConfig | null {
  if (!postData || typeof postData !== 'object') return null;
  const raw: unknown = Reflect.get(postData, 'tournament');
  if (!raw || typeof raw !== 'object') return null;
  const endsAt: unknown = Reflect.get(raw, 'endsAt');
  return Reflect.get(raw, 'mode') === 'penalty' && typeof endsAt === 'number'
    ? { mode: 'penalty', endsAt }
    : null;
}

// The shootout everyone plays (also what the post's Practice uses).
export const tournamentKickConfig = (
  kicker: JerseyColor,
  wall: JerseyColor
): FreeKickChallengeConfig => ({
  ...FREE_KICK_CHALLENGE_DEFAULT,
  mode: 'penalty',
  kicker,
  wall,
  lives: 1,
  goals: T.kicksEach,
  difficulty: T.difficulty,
});

export const tournamentSetup = () =>
  penaltyKick(
    tournamentKickConfig(
      FREE_KICK_CHALLENGE_DEFAULT.kicker,
      FREE_KICK_CHALLENGE_DEFAULT.wall
    )
  );

export const entryOpen = (endsAt: number, now: number) =>
  now < endsAt - T.lastEntryMin * 60_000;

export function timeLeft(endsAt: number, now: number) {
  const minutes = Math.max(0, Math.ceil((endsAt - now) / 60_000));
  if (!minutes) return 'ENDED';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days
    ? `${days}D ${hours}H LEFT`
    : hours
      ? `${hours}H ${minutes % 60}M LEFT`
      : `${minutes}M LEFT`;
}

// ---- A match ----------------------------------------------------------------

export type Side = 0 | 1;
export const otherSide = (side: Side): Side => (side === 0 ? 1 : 0);

export type PlayedKick = {
  round: number;
  strike: Strike | null; // null: the shooter ran out of time
  dive: Dive | null; // null: the keeper stayed in the middle
  outcome: Outcome;
};

type Pair<T> = [T, T];

export type Match = {
  id: string;
  players: Pair<string>;
  status: 'ready' | 'shoot' | 'dive' | 'replay' | 'done' | 'void';
  shooter: Side; // only this player shoots; the other saves
  ready: Pair<boolean>;
  seen: Pair<number>; // when each player's phone last checked in
  deadline: number; // for the current status
  round: number;
  goals: Pair<number>;
  saves: Pair<number>;
  // This round, by shooter: the kick taken, and the dive made against it
  // (undefined while still awaited).
  strikes: Pair<Strike | null | undefined>;
  dives: Pair<Dive | null | undefined>;
  last: Pair<PlayedKick | null> | null; // latest resolved kick by each shooter
  winner: Side | null;
  reason: 'score' | 'away' | null;
  // A friendly (user request, 2026-11-30): two players joined by an invite
  // code; it is never recorded on the leaderboard.
  friendly?: boolean;
};

export type MatchAction =
  | { type: 'poll' }
  | { type: 'ready' }
  | { type: 'shot'; round: number; strike: Strike }
  | { type: 'dive'; round: number; dive: Dive | null }
  | { type: 'watched'; round: number }
  | { type: 'leave' };

export const newMatch = (
  id: string,
  players: Pair<string>,
  now: number,
  friendly = false
): Match => ({
  id,
  players,
  ...(friendly ? { friendly: true } : {}),
  status: 'ready',
  shooter: 0,
  ready: [false, false],
  seen: [now, now],
  deadline: now + T.readySec * 1000,
  round: 0,
  goals: [0, 0],
  saves: [0, 0],
  strikes: [undefined, undefined],
  dives: [undefined, undefined],
  last: null,
  winner: null,
  reason: null,
});

export const live = (match: Match) =>
  match.status !== 'done' && match.status !== 'void';

export const sideScore = (match: Match, side: Side): ShootoutScore => ({
  goals: match.goals[side],
  shots: match.round + (match.last?.[side]?.round === match.round ? 1 : 0),
  conceded: match.goals[otherSide(side)],
  faced:
    match.round +
    (match.last?.[otherSide(side)]?.round === match.round ? 1 : 0),
});

// JSON turns an awaited (undefined) kick or dive into null, so the stored
// match says which are in.
const clearRound = (match: Match) => {
  match.strikes = [undefined, undefined];
  match.dives = [undefined, undefined];
};

const finish = (match: Match, winner: Side, reason: 'score' | 'away') => {
  match.status = 'done';
  match.winner = winner;
  match.reason = reason;
  clearRound(match);
};
const cancel = (match: Match) => {
  match.status = 'void';
  clearRound(match);
};

// Complete the cycle after the shooter watches, or the replay allowance
// expires. Continue itself is local UI: it never submits a shot.
function nextTurn(match: Match, now: number) {
  const state = shootout(T.kicksEach, sideScore(match, 0));
  if (state !== 'open') finish(match, state === 'won' ? 0 : 1, 'score');
  else if (match.shooter === 1 && match.round + 1 >= T.maxRounds) cancel(match);
  else {
    if (match.shooter === 1) match.round++;
    match.shooter = otherSide(match.shooter);
    clearRound(match);
    match.status = 'shoot';
    match.deadline = now + T.turnSec * 1000;
  }
}

// The same strike and dive play out on both phones (tournamentReplay).
function resolve(match: Match, now: number) {
  const shooter = match.shooter;
  const strike = match.strikes[shooter] ?? null;
  const dive = match.dives[shooter] ?? null;
  const outcome = strike ? tournamentOutcome(strike, dive) : 'wide';
  if (outcome === 'goal') match.goals[shooter]++;
  if (outcome === 'saved') match.saves[otherSide(shooter)]++;
  match.last ??= [null, null];
  match.last[shooter] = { round: match.round, strike, dive, outcome };
  match.status = 'replay';
  match.deadline = now + T.replaySec * 1000;
  // An untaken kick has no animation to watch.
  if (!strike) nextTurn(match, now);
}

// A player this long without a check-in has gone quiet.
const quiet = (match: Match, side: Side, now: number) =>
  now - match.seen[side] > T.seenEverySec * 3000;

// Delivers the shot immediately, then awaits its keeper and shooter replay.
// Time never runs out on a quiet player: they come back, or lose as away.
function progress(match: Match, now: number) {
  const late =
    now > match.deadline && !quiet(match, 0, now) && !quiet(match, 1, now);
  if (match.status === 'shoot') {
    if (match.strikes[match.shooter] === undefined) {
      if (!late) return;
      match.strikes[match.shooter] = null;
    }
    if (!match.strikes[match.shooter]) {
      resolve(match, now);
      return;
    }
    match.status = 'dive';
    match.deadline = now + T.turnSec * 1000;
  } else if (
    match.status === 'dive' &&
    (late || match.dives[match.shooter] !== undefined)
  )
    resolve(match, now);
  else if (match.status === 'replay' && late) nextTurn(match, now);
}

// A ball and keeper for one tournament kick. A dive begun far too early
// reaches nothing: the kick is already stored, so it can't change sides.
export function tournamentReplay(strike: Strike, dive: Dive | null) {
  const play = startPlay(tournamentSetup(), { ...strike, at: 0 }, () => 0.5);
  if (dive) play.dive = judgedDive(dive);
  return play;
}
export const judgedDive = (dive: Dive): Dive =>
  dive.at < -FK.penaltyEarlySec ? { ...dive, spent: true } : dive;

export const tournamentOutcome = (strike: Strike, dive: Dive | null): Outcome =>
  playToEnd(tournamentReplay(strike, dive)).outcome ?? 'wide';

// One check-in from `side`: first whatever time has decided, then its action.
// Returns the match as it now stands; the argument is not changed.
export function advance(
  before: Match,
  side: Side,
  action: MatchAction,
  now: number
): Match {
  const match: Match = structuredClone(before);
  if (!live(match)) return match;
  const other = otherSide(side);
  const away = (who: Side) => now - match.seen[who] > T.offlineSec * 1000;
  // Both silent: nobody wins. Only the other one: the player here does.
  if (away(side) && away(other)) {
    cancel(match);
    return match;
  }
  if (away(other) || away(side)) {
    if (match.status === 'ready') cancel(match);
    else finish(match, away(other) ? side : other, 'away');
    return match;
  }
  match.seen[side] = now;
  if (match.status === 'ready' && now > match.deadline) {
    cancel(match);
    return match;
  }
  if (match.status !== 'ready' && now > match.deadline) progress(match, now);
  if (!live(match)) return match;

  if (action.type === 'leave') {
    if (match.status === 'ready') cancel(match);
    else finish(match, other, 'away');
  } else if (action.type === 'ready' && match.status === 'ready') {
    match.ready[side] = true;
    if (match.ready[0] && match.ready[1]) {
      match.status = 'shoot';
      match.deadline = now + T.turnSec * 1000;
    }
  } else if (
    action.type === 'shot' &&
    match.status === 'shoot' &&
    side === match.shooter &&
    action.round === match.round &&
    match.strikes[side] === undefined
  ) {
    match.strikes[side] = action.strike;
    progress(match, now);
  } else if (
    action.type === 'dive' &&
    match.status === 'dive' &&
    side !== match.shooter &&
    action.round === match.round &&
    // The dive is stored against the kick it faces.
    match.dives[other] === undefined
  ) {
    match.dives[other] = action.dive;
    progress(match, now);
  } else if (
    action.type === 'watched' &&
    match.status === 'replay' &&
    side === match.shooter &&
    action.round === match.round
  ) {
    nextTurn(match, now);
  }
  return match;
}

// ---- Stored matches ---------------------------------------------------------

// JSON has no undefined: an awaited kick or dive is stored as 'wait'.
export const matchToJson = (match: Match) =>
  JSON.stringify(match, (_, value: unknown) =>
    value === undefined ? 'wait' : value
  );
// null: saved by an earlier version of the match (records last an hour).
export function matchFromJson(raw: string): Match | null {
  const match: Match = JSON.parse(raw);
  if (
    !Array.isArray(match.strikes) ||
    !Array.isArray(match.dives) ||
    (match.shooter !== 0 && match.shooter !== 1)
  )
    return null;
  const awaited = (value: unknown) => value === 'wait';
  for (const side of [0, 1] as const) {
    if (awaited(match.strikes[side])) match.strikes[side] = undefined;
    if (awaited(match.dives[side])) match.dives[side] = undefined;
  }
  return match;
}

// ---- What a phone is told ---------------------------------------------------

export type MatchView = {
  id: string;
  you: Side;
  opponent: string;
  status: Match['status'];
  youReady: boolean;
  theyReady: boolean;
  round: number;
  turn: 'shoot' | 'dive' | 'wait';
  incoming: Strike | null; // delivered as soon as the shooter's swipe ends
  score: ShootoutScore;
  saves: number;
  last: PlayedKick | null; // the player's latest resolved kick
  secondsLeft: number;
  // Seconds until a silent opponent loses (null while they're checking in).
  awaySec: number | null;
  won: boolean | null;
  reason: Match['reason'];
  friendly: boolean;
};

export function matchView(match: Match, side: Side, now: number): MatchView {
  const other = otherSide(side);
  const turn =
    match.status === 'shoot' && side === match.shooter
      ? 'shoot'
      : match.status === 'dive' && side !== match.shooter
        ? 'dive'
        : 'wait';
  const silent = (now - match.seen[other]) / 1000;
  return {
    id: match.id,
    you: side,
    opponent: match.players[other],
    status: match.status,
    youReady: match.ready[side],
    theyReady: match.ready[other],
    round: match.round,
    turn,
    incoming: turn === 'dive' ? (match.strikes[other] ?? null) : null,
    score: sideScore(match, side),
    saves: match.saves[side],
    last: match.last?.[side] ?? null,
    secondsLeft: Math.max(0, Math.ceil((match.deadline - now) / 1000)),
    awaySec:
      live(match) && quiet(match, other, now)
        ? Math.max(0, Math.ceil(T.offlineSec - silent))
        : null,
    won: match.status === 'done' ? match.winner === side : null,
    reason: match.reason,
    friendly: match.friendly === true,
  };
}

// ---- Checking what a phone sends --------------------------------------------

const within = (value: unknown, lo: number, hi: number): number | null =>
  typeof value === 'number' && value >= lo && value <= hi ? value : null;

export function parseStrike(raw: unknown): Strike | null {
  if (!raw || typeof raw !== 'object') return null;
  const contact: unknown = Reflect.get(raw, 'contact');
  if (!contact || typeof contact !== 'object') return null;
  const power = within(Reflect.get(raw, 'power'), 0, 1);
  const targetY = within(
    Reflect.get(raw, 'targetY'),
    GOAL_Y - 2000,
    GOAL_Y + 2000
  );
  const x = within(Reflect.get(contact, 'x'), -1, 1);
  const y = within(Reflect.get(contact, 'y'), -1, 1);
  if (power === null || targetY === null || x === null || y === null)
    return null;
  return { power, targetY, contact: ballContact(x, y) };
}

export function parseDive(raw: unknown): Dive | null {
  if (!raw || typeof raw !== 'object') return null;
  const at = within(Reflect.get(raw, 'at'), -3, 2);
  const side = ([-1, 0, 1] as const).find(
    (s) => s === Reflect.get(raw, 'side')
  );
  const reach = within(
    Reflect.get(raw, 'reach'),
    0,
    Math.max(...FK.keeperDiveReach)
  );
  const high: unknown = Reflect.get(raw, 'high');
  const jump: unknown = Reflect.get(raw, 'jump');
  if (
    at === null ||
    side === undefined ||
    reach === null ||
    typeof high !== 'boolean' ||
    typeof jump !== 'boolean'
  )
    return null;
  return { at, side, reach, high, jump };
}

// ---- The leaderboard --------------------------------------------------------

export type TournamentRecord = {
  points: number; // winPoints a win, lossPoints a finished loss
  wins: number;
  played: number;
  diff: number; // goals scored less goals let in
  saves: number;
};

// Leaderboard points for one finished match.
export const matchPoints = (won: boolean, reason: Match['reason']) =>
  won ? T.winPoints : reason === 'away' ? 0 : T.lossPoints;
export type TournamentLeader = TournamentRecord & {
  rank: number;
  username: string;
};
export type TournamentBoard = {
  top: TournamentLeader[];
  me: TournamentLeader | null;
};

const compare = (a: TournamentRecord, b: TournamentRecord) =>
  b.points - a.points ||
  b.wins - a.wins ||
  b.wins / Math.max(1, b.played) - a.wins / Math.max(1, a.played) ||
  b.diff - a.diff ||
  b.saves - a.saves;

export function rankTournament(
  rows: readonly (TournamentRecord & { username: string })[],
  username: string | null,
  limit: number
): TournamentBoard {
  const sorted = [...rows].sort(
    (a, b) => compare(a, b) || a.username.localeCompare(b.username)
  );
  let rank = 0;
  const ranked = sorted.map((row, i) => {
    const previous = sorted[i - 1];
    if (!previous || compare(previous, row) !== 0) rank = i + 1;
    return { ...row, rank };
  });
  return {
    top: ranked.slice(0, limit),
    me: ranked.find((row) => row.username === username) ?? null,
  };
}

// Who a finished match counts for: only a day's first matches, and at most
// matchesPerOpponent of them against the same player.
export type DayLog = { played: number; vs: Record<string, number> };
export const countsFor = (log: DayLog, opponent: string) =>
  log.played < T.dailyMatches && (log.vs[opponent] ?? 0) < T.matchesPerOpponent;

// A friendly's invite code: letters and digits that can't be mistaken for
// each other.
export const FRIENDLY_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const parseFriendlyCode = (raw: unknown) => {
  if (typeof raw !== 'string') return null;
  const code = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return code.length === T.friendlyCodeLength &&
    [...code].every((c) => FRIENDLY_CODE_CHARS.includes(c))
    ? code
    : null;
};

export type PlayResponse =
  | { state: 'waiting' }
  | { state: 'friend'; code: string } // hosting a friendly, not yet joined
  | { state: 'closed' }
  | { state: 'idle' }
  | { state: 'match'; match: MatchView; counted?: boolean };
