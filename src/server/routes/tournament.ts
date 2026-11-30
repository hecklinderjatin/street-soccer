import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import { postType } from '../../shared/postType';
import {
  parseDive,
  parseFriendlyCode,
  parseStrike,
  parseTournament,
  type MatchAction,
} from '../../shared/tournament';
import {
  cancelFriendly,
  findMatch,
  hostFriendly,
  joinFriendly,
  leaveQueue,
  playMatch,
  tournamentLeaders,
  tournamentPresence,
  waitFriendly,
} from '../core/tournament';

export const tournamentApi = new Hono();
tournamentApi.use('*', async (c, next) => {
  if (
    !context.postId ||
    postType(context.postData) !== 'tournament' ||
    !parseTournament(context.postData)
  )
    return c.json({ error: 'Tournament post required' }, 400);
  c.header('Cache-Control', 'no-store');
  await next();
});

tournamentApi.get('/board', async (c) => {
  try {
    return c.json(
      await tournamentLeaders(
        context.postId!,
        (await reddit.getCurrentUsername()) ?? null
      )
    );
  } catch {
    return c.json({ error: 'Leaderboard unavailable' }, 503);
  }
});

tournamentApi.post('/presence', async (c) => {
  try {
    return c.json(
      await tournamentPresence(
        context.postId!,
        (await reddit.getCurrentUsername()) ?? null
      )
    );
  } catch {
    return c.json({ error: 'Live player count unavailable' }, 503);
  }
});

function readAction(body: object): MatchAction | null {
  const type: unknown = Reflect.get(body, 'action');
  if (type === 'poll' || type === 'ready' || type === 'leave') return { type };
  const round: unknown = Reflect.get(body, 'round');
  if (typeof round !== 'number' || !Number.isInteger(round)) return null;
  if (type === 'watched') return { type, round };
  if (type === 'shot') {
    const strike = parseStrike(Reflect.get(body, 'strike'));
    return strike ? { type, round, strike } : null;
  }
  if (type !== 'dive') return null;
  const raw: unknown = Reflect.get(body, 'dive');
  const dive = parseDive(raw);
  return raw === null || dive ? { type, round, dive } : null;
}

// One endpoint for everything a phone does: find a match, cancel the search,
// and each check-in, ready, shot, dive or leave on a match.
tournamentApi.post('/sync', async (c) => {
  try {
    const username = await reddit.getCurrentUsername();
    if (!username) return c.json({ error: 'Log in to play' }, 401);
    const config = parseTournament(context.postData)!;
    const body: unknown = await c.req.json();
    if (!body || typeof body !== 'object')
      return c.json({ error: 'Invalid request' }, 400);
    const action: unknown = Reflect.get(body, 'action');
    if (action === 'find')
      return c.json(await findMatch(context.postId!, username, config));
    if (action === 'cancel') {
      await leaveQueue(context.postId!, username);
      return c.json({ state: 'idle' });
    }
    // Friendlies: host (a new code), wait on it, join one, or cancel it.
    if (action === 'friend-host')
      return c.json(await hostFriendly(context.postId!, username));
    if (
      action === 'friend-wait' ||
      action === 'friend-join' ||
      action === 'friend-cancel'
    ) {
      const code = parseFriendlyCode(Reflect.get(body, 'code'));
      if (!code) return c.json({ error: 'Enter the 5-character code' }, 400);
      if (action === 'friend-wait')
        return c.json(await waitFriendly(context.postId!, username, code));
      if (action === 'friend-cancel') {
        await cancelFriendly(context.postId!, username, code);
        return c.json({ state: 'idle' });
      }
      try {
        return c.json(await joinFriendly(context.postId!, username, code));
      } catch (error) {
        return c.json(
          { error: error instanceof Error ? error.message : 'Could not join' },
          400
        );
      }
    }
    const id: unknown = Reflect.get(body, 'id');
    const parsed = readAction(body);
    if (typeof id !== 'string' || id.length > 64 || !parsed)
      return c.json({ error: 'Invalid request' }, 400);
    return c.json(
      await playMatch(context.postId!, username, id, parsed, config)
    );
  } catch (error) {
    console.error('POST /api/tournament/sync error:', error);
    return c.json({ error: 'Tournament unavailable; retrying' }, 503);
  }
});
