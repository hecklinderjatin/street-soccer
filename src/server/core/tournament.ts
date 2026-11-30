import { context, reddit, redis } from '@devvit/web/server';
import { isT3 } from '@devvit/shared-types/tid.js';
import {
  advance,
  countsFor,
  entryOpen,
  live,
  matchView,
  matchFromJson,
  matchToJson,
  matchPoints,
  newMatch,
  rankTournament,
  FRIENDLY_CODE_CHARS,
  type DayLog,
  type Match,
  type MatchAction,
  type PlayResponse,
  type Side,
  type TournamentConfig,
  type TournamentRecord,
} from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';
import { boardExpiry, registerBoard } from './privacy';

// Tournament storage. The leaderboard is a board like the others, so
// "delete my data" erases it; matches, the queue and the daily log expire.
export const tournamentBoardKey = (post: string) => `tour-board:${post}`;
const queueKey = (post: string) => `tour:${post}:queue`;
const matchKey = (post: string, id: string) => `tour:${post}:match:${id}`;
const mineKey = (post: string, user: string) => `tour:${post}:of:${user}`;
const dayKey = (post: string, user: string, now: number) =>
  `tour:${post}:day:${new Date(now).toISOString().slice(0, 10)}:${user}`;
const countedKey = (post: string, id: string, user: string) =>
  `tour:${post}:counted:${id}:${user}`;
const OPEN = 'tour:open'; // posts waiting for their winner, scored by end
const friendKey = (post: string, code: string) => `tour:${post}:friend:${code}`;
const presenceKey = (post: string) => `tour:${post}:presence`;

// Presence is a short-lived heartbeat, not a cumulative visit count.
// Sorted-set members deduplicate tabs; stale visitors are removed on reads.
// The count excludes the signed-in viewer whose heartbeat was just added.
export async function tournamentPresence(
  post: string,
  username: string | null,
  now = Date.now()
) {
  const key = presenceKey(post);
  if (username) await redis.zAdd(key, { member: username, score: now });
  await redis.zRemRangeByScore(key, 0, now - T.presenceSec * 1000);
  await redis.expire(key, T.presenceSec * 2);
  return { players: Math.max(0, (await redis.zCard(key)) - (username ? 1 : 0)) };
}

const expiry = (now: number, seconds: number) => ({
  expiration: new Date(now + seconds * 1000),
});

function readMatch(raw: string | undefined): Match | null {
  if (!raw) return null;
  // (Written only by this file.)
  return matchFromJson(raw);
}
function readLog(raw: string | undefined): DayLog {
  const value: unknown = raw ? JSON.parse(raw) : null;
  const played: unknown =
    value && typeof value === 'object' ? Reflect.get(value, 'played') : 0;
  const vs: unknown =
    value && typeof value === 'object' ? Reflect.get(value, 'vs') : null;
  // (Logs from before the per-opponent count have no `vs`: none counted.)
  const counts: Record<string, number> = {};
  if (vs && typeof vs === 'object')
    for (const [name, n] of Object.entries(vs))
      if (typeof n === 'number') counts[name] = n;
  return { played: typeof played === 'number' ? played : 0, vs: counts };
}
function readRecord(raw: string | undefined): TournamentRecord {
  const stored: Partial<TournamentRecord> = raw ? JSON.parse(raw) : {};
  const wins = stored.wins ?? 0;
  const played = stored.played ?? 0;
  return {
    // (Records from before points: wins and finished losses.)
    points:
      stored.points ?? wins * T.winPoints + (played - wins) * T.lossPoints,
    wins,
    played,
    diff: stored.diff ?? 0,
    saves: stored.saves ?? 0,
  };
}

type Tx = Awaited<ReturnType<typeof redis.watch>>;

// Runs `body` against watched keys, again if one changed underneath it.
async function transaction<R>(
  keys: string[],
  body: (tx: () => Promise<Tx>) => Promise<R>
): Promise<R> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const watched = await redis.watch(...keys);
    let queued = false;
    try {
      const result = await body(async () => {
        await watched.multi();
        queued = true;
        return watched;
      });
      if (!queued) {
        await watched.unwatch();
        return result;
      }
      if ((await watched.exec()).length > 0) return result;
    } catch (error) {
      if (!queued) await watched.multi().catch(() => {});
      await watched.discard().catch(() => {});
      throw error;
    }
  }
  throw new Error('The tournament is busy; please try again');
}

// Joins the queue, or pairs with whoever is waiting. Also how a player
// returns to a match still running.
export async function findMatch(
  post: string,
  username: string,
  config: TournamentConfig,
  now = Date.now()
): Promise<PlayResponse> {
  const mine = mineKey(post, username);
  return transaction([queueKey(post), mine], async (begin) => {
    const currentId = await redis.get(mine);
    if (currentId) {
      const current = readMatch(await redis.get(matchKey(post, currentId)));
      const side: Side = current?.players[0] === username ? 0 : 1;
      // (A match both phones left long ago is over, whatever it says.)
      if (
        current &&
        live(current) &&
        now - Math.max(...current.seen) <= T.offlineSec * 1000
      )
        return { state: 'match', match: matchView(current, side, now) };
    }
    if (!entryOpen(config.endsAt, now)) return { state: 'closed' };
    const raw = await redis.get(queueKey(post));
    const waiting: { username: string; at: number } | null = raw
      ? JSON.parse(raw)
      : null;
    if (
      waiting &&
      waiting.username !== username &&
      now - waiting.at <= T.queueStaleSec * 1000
    ) {
      const match = newMatch(
        crypto.randomUUID(),
        [waiting.username, username],
        now
      );
      await openTournament(post, config.endsAt);
      // So "delete my data" reaches the board before anything is on it.
      await registerBoard(
        tournamentBoardKey(post),
        new Date(config.endsAt).toISOString().slice(0, 10)
      );
      const tx = await begin();
      await tx.del(queueKey(post));
      await tx.set(
        matchKey(post, match.id),
        matchToJson(match),
        expiry(now, T.matchTtlSec)
      );
      for (const player of match.players)
        await tx.set(
          mineKey(post, player),
          match.id,
          expiry(now, T.matchTtlSec)
        );
      return { state: 'match', match: matchView(match, 1, now) };
    }
    const tx = await begin();
    await tx.set(
      queueKey(post),
      JSON.stringify({ username, at: now }),
      expiry(now, T.queueStaleSec)
    );
    return { state: 'waiting' };
  });
}

export async function leaveQueue(post: string, username: string) {
  await transaction([queueKey(post)], async (begin) => {
    const raw = await redis.get(queueKey(post));
    const waiting: { username: string } | null = raw ? JSON.parse(raw) : null;
    if (waiting?.username === username)
      await (await begin()).del(queueKey(post));
  });
}

// One check-in on a match. The check-in that ends it also records it, in the
// same transaction, so it counts exactly once.
export async function playMatch(
  post: string,
  username: string,
  id: string,
  action: MatchAction,
  config: TournamentConfig,
  now = Date.now()
): Promise<PlayResponse> {
  const key = matchKey(post, id);
  const board = tournamentBoardKey(post);
  const endDay = new Date(config.endsAt).toISOString().slice(0, 10);
  const first = readMatch(await redis.get(key));
  if (!first || !first.players.includes(username)) return { state: 'idle' };
  const guards = first.players.map((player) => `privacy:deleting:${player}`);
  const logs = first.players.map((player) => dayKey(post, player, now));
  const result = await transaction(
    [key, `${board}:stats`, ...logs, ...guards],
    async (begin): Promise<PlayResponse> => {
      const match = readMatch(await redis.get(key));
      if (!match) return { state: 'idle' };
      const side: Side = match.players[0] === username ? 0 : 1;
      const next = advance(match, side, action, now);
      const view: PlayResponse = {
        state: 'match',
        match: matchView(next, side, now),
      };
      // A plain check-in is stored only every few seconds.
      const unchanged =
        matchToJson({ ...next, seen: match.seen }) === matchToJson(match);
      if (
        unchanged &&
        next.seen[side] - match.seen[side] < T.seenEverySec * 1000
      )
        return view;
      const ended = live(match) && next.status === 'done';
      const rows: {
        username: string;
        record: TournamentRecord;
        log: DayLog;
        logKey: string;
      }[] = [];
      if (
        ended &&
        !next.friendly &&
        now <= config.endsAt + T.closeGraceMin * 60_000
      )
        for (const who of [0, 1] as const) {
          const player = next.players[who];
          const opponent = next.players[who === 0 ? 1 : 0];
          const logKey = dayKey(post, player, now);
          const log = readLog(await redis.get(logKey));
          const won = next.winner === who;
          if (
            (await redis.get(`privacy:deleting:${player}`)) ||
            !countsFor(log, opponent)
          )
            continue;
          const record = readRecord(await redis.hGet(`${board}:stats`, player));
          rows.push({
            username: player,
            logKey,
            log: {
              played: log.played + 1,
              vs: { ...log.vs, [opponent]: (log.vs[opponent] ?? 0) + 1 },
            },
            record: {
              points: record.points + matchPoints(won, next.reason),
              wins: record.wins + (won ? 1 : 0),
              played: record.played + 1,
              diff:
                record.diff + next.goals[who] - next.goals[who === 0 ? 1 : 0],
              saves: record.saves + next.saves[who],
            },
          });
        }
      const tx = await begin();
      await tx.set(key, matchToJson(next), expiry(now, T.matchTtlSec));
      for (const row of rows) {
        await tx.zAdd(board, {
          member: row.username,
          score: row.record.points,
        });
        await tx.hSet(`${board}:stats`, {
          [row.username]: JSON.stringify(row.record),
        });
        await tx.set(row.logKey, JSON.stringify(row.log), expiry(now, 172_800));
        await tx.set(
          countedKey(post, id, row.username),
          '1',
          expiry(now, T.matchTtlSec)
        );
      }
      if (rows.length) {
        const ttl = Math.ceil((boardExpiry(endDay) - now) / 1000);
        await tx.expire(board, ttl);
        await tx.expire(`${board}:stats`, ttl);
      }
      return view;
    }
  );
  if (result.state === 'match' && result.match.status === 'done')
    result.counted = Boolean(await redis.get(countedKey(post, id, username)));
  return result;
}

// ---- Friendlies -------------------------------------------------------------
// A player hosts a friendly and shares its code; whoever enters it plays
// them. Friendlies never touch the leaderboard or the daily counts.

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(T.friendlyCodeLength));
  return [...bytes]
    .map((b) => FRIENDLY_CODE_CHARS[b % FRIENDLY_CODE_CHARS.length])
    .join('');
}

export async function hostFriendly(
  post: string,
  username: string,
  now = Date.now()
): Promise<PlayResponse> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    const key = friendKey(post, code);
    const created = await transaction([key], async (begin) => {
      if (await redis.get(key)) return false;
      const tx = await begin();
      await tx.set(
        key,
        JSON.stringify({ host: username, at: now }),
        expiry(now, T.friendlyCodeSec)
      );
      return true;
    });
    if (created) return { state: 'friend', code };
  }
  throw new Error('Could not make a code; please try again');
}

// The host's check-in while their code waits: the match, once joined.
export async function waitFriendly(
  post: string,
  username: string,
  code: string,
  now = Date.now()
): Promise<PlayResponse> {
  const currentId = await redis.get(mineKey(post, username));
  if (currentId) {
    const current = readMatch(await redis.get(matchKey(post, currentId)));
    if (current?.friendly && live(current)) {
      const side: Side = current.players[0] === username ? 0 : 1;
      return { state: 'match', match: matchView(current, side, now) };
    }
  }
  const raw = await redis.get(friendKey(post, code));
  const invite: { host: string } | null = raw ? JSON.parse(raw) : null;
  return invite?.host === username
    ? { state: 'friend', code }
    : { state: 'idle' };
}

export async function joinFriendly(
  post: string,
  username: string,
  code: string,
  now = Date.now()
): Promise<PlayResponse> {
  const key = friendKey(post, code);
  return transaction([key], async (begin) => {
    const raw = await redis.get(key);
    const invite: { host: string } | null = raw ? JSON.parse(raw) : null;
    if (!invite) throw new Error('That code is wrong or has expired');
    if (invite.host === username)
      throw new Error('That is your own code: send it to a friend');
    const match = newMatch(
      crypto.randomUUID(),
      [invite.host, username],
      now,
      true
    );
    const tx = await begin();
    await tx.del(key);
    await tx.set(
      matchKey(post, match.id),
      matchToJson(match),
      expiry(now, T.matchTtlSec)
    );
    for (const player of match.players)
      await tx.set(mineKey(post, player), match.id, expiry(now, T.matchTtlSec));
    return { state: 'match', match: matchView(match, 1, now) };
  });
}

export async function cancelFriendly(
  post: string,
  username: string,
  code: string
) {
  const key = friendKey(post, code);
  await transaction([key], async (begin) => {
    const raw = await redis.get(key);
    const invite: { host: string } | null = raw ? JSON.parse(raw) : null;
    if (invite?.host === username) await (await begin()).del(key);
  });
}

export async function tournamentLeaders(
  post: string,
  username: string | null,
  limit = 10
) {
  // shortcut: reads every player's record; page it if a post draws thousands.
  const stats = await redis.hGetAll(`${tournamentBoardKey(post)}:stats`);
  return rankTournament(
    Object.entries(stats).map(([player, raw]) => ({
      username: player,
      ...readRecord(raw),
    })),
    username,
    limit
  );
}

export async function openTournament(post: string, endsAt: number) {
  await redis.zAdd(OPEN, { member: post, score: endsAt });
}

// Scheduled: names the winner of each tournament that has ended.
export async function closeTournaments(now = Date.now()) {
  for (const { member, score } of await redis.zRange(OPEN, 0, -1, {
    by: 'rank',
  })) {
    if (now < score + T.closeGraceMin * 60_000 || !isT3(member)) continue;
    try {
      const { top } = await tournamentLeaders(member, null, 50);
      const winners = top.filter((row) => row.rank === 1 && row.wins > 0);
      const best = winners[0];
      await reddit.submitComment({
        id: member,
        text:
          winners.length && best
            ? `Tournament over! ${winners.map((w) => `u/${w.username}`).join(' and ')} ${winners.length > 1 ? 'share first place' : 'wins'} with ${best.points} ${best.points === 1 ? 'point' : 'points'} (${best.wins} ${best.wins === 1 ? 'win' : 'wins'}).`
            : 'Tournament over! No ranked match was won this time.',
      });
      await redis.zRem(OPEN, [member]);
    } catch (error) {
      console.error(
        `Could not close tournament in ${context.subredditName}:`,
        error
      );
    }
  }
}
