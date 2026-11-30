// The Penalty Tournament: real match rules, storage and routes, two players.
import assert from 'node:assert/strict';
import { loadTournament } from './tournament-mock.mjs';

// (privacy.ts imports the Playground keys; the mock covers all of it.)
const { state, api, core, match, erase } = await loadTournament(
  'node_modules/.cache/tournament'
);
const post = 't3_tour';
const start = Date.parse('2026-12-01T10:00:00Z');
const config = { mode: 'penalty', endsAt: start + 7 * 86_400_000 };
let now = start;

const find = (name) => core.findMatch(post, name, config, now);
const act = (name, id, action) =>
  core.playMatch(post, name, id, action, config, now);
const poll = (name, id) => act(name, id, { type: 'poll' });

// A kick straight at a corner, found with the same rules the server uses.
const strike = (side) => ({
  power: 0.7,
  targetY: match.tournamentSetup().keeperY + side * 110,
  contact: { x: 0, y: -0.2 },
});
const goalStrike = strike(1);
assert.equal(match.tournamentOutcome(goalStrike, null), 'goal');
const save = { at: 0.03, side: 1, reach: 140, high: false, jump: false };
const saveAt = (at) => match.tournamentOutcome(goalStrike, { ...save, at });
assert.equal(saveAt(0.03), 'saved', 'a dive on time saves it');
assert.equal(saveAt(-0.25), 'saved', 'a slightly early dive still counts');
assert.equal(saveAt(-0.8), 'goal', 'a far too early dive reaches nothing');
assert.equal(saveAt(0.6), 'goal', 'a late dive misses it');

async function pair(a, b) {
  assert.equal((await find(a)).state, 'waiting');
  const joined = await find(b);
  assert.equal(joined.state, 'match');
  const id = joined.match.id;
  assert.equal((await find(a)).match.id, id, 'the waiting player is told');
  assert.equal(joined.match.opponent, a);
  return id;
}
async function bothReady(a, b, id) {
  await act(a, id, { type: 'ready' });
  const view = (await act(b, id, { type: 'ready' })).match;
  assert.equal(view.status, 'shoot');
}
// Plays a whole match: `winner` lets nothing in, the other never dives. Both
// shoot, then both save.
async function playOut(a, b, id, winner) {
  for (let i = 0; i < 20; i++) {
    now += 1000;
    const round = (await poll(a, id)).match.round;
    if ((await poll(b, id)).match.status === 'done') return;
    const first = await act(a, id, { type: 'shot', round, strike: goalStrike });
    assert.equal(first.match.incoming, null);
    assert.equal(first.match.turn, 'wait');
    assert.equal(
      (await poll(b, id)).match.incoming,
      null,
      'nobody sees a kick before taking their own'
    );
    const both = await act(b, id, { type: 'shot', round, strike: goalStrike });
    assert.deepEqual(both.match.incoming, goalStrike);
    assert.deepEqual((await poll(a, id)).match.incoming, goalStrike);
    for (const keeper of [a, b])
      await act(keeper, id, {
        type: 'dive',
        round,
        dive: keeper === winner ? save : null,
      });
  }
  assert.fail('the match never ended');
}

// A match saved by an earlier version is ignored, not a crash.
state.values.set('tour:t3_tour:of:olive', 'old');
state.values.set(
  'tour:t3_tour:match:old',
  JSON.stringify({ id: 'old', players: ['olive', 'pat'], status: 'shoot', seen: [now, now], shots: [0, 0], strike: null })
);
assert.equal((await act('olive', 'old', { type: 'poll' })).state, 'idle');
assert.equal((await find('olive')).state, 'waiting');
await core.leaveQueue(post, 'olive');

// ---- A whole ranked match ------------------------------------------------
let id = await pair('alice', 'bob');
assert.equal((await act('mallory', id, { type: 'ready' })).state, 'idle');
await bothReady('alice', 'bob', id);
// Stale rounds and early dives change nothing; a kick can't be retaken.
await act('bob', id, { type: 'shot', round: 3, strike: goalStrike });
await act('alice', id, { type: 'dive', round: 0, dive: save });
let opening = (await poll('alice', id)).match;
assert.deepEqual([opening.status, opening.turn], ['shoot', 'shoot']);
await act('alice', id, { type: 'shot', round: 0, strike: strike(-1) });
await act('alice', id, { type: 'shot', round: 0, strike: goalStrike });
await act('bob', id, { type: 'shot', round: 0, strike: goalStrike });
assert.deepEqual((await poll('bob', id)).match.incoming, strike(-1));
// "No dive", sent at once after a check-in, is still stored.
await poll('bob', id);
const stayed = await act('bob', id, { type: 'dive', round: 0, dive: null });
assert.equal(stayed.match.turn, 'wait');
assert.equal((await poll('bob', id)).match.turn, 'wait');
assert.equal((await poll('alice', id)).match.score.goals, 0, 'not decided yet');
const decided = (await act('alice', id, { type: 'dive', round: 0, dive: save })).match;
assert.deepEqual(
  [decided.round, decided.score.goals, decided.score.conceded, decided.saves],
  [1, 1, 0, 1]
);
assert.equal(decided.last.outcome, 'goal', 'last is the player2019s own kick');
assert.equal((await poll('bob', id)).match.last.outcome, 'saved');
await playOut('alice', 'bob', id, 'alice');
const done = await poll('alice', id);
assert.equal(done.match.won, true);
assert.equal(done.counted, true);
assert.equal((await poll('bob', id)).match.won, false);
let board = await core.tournamentLeaders(post, 'bob');
assert.deepEqual(
  board.top.map((r) => [r.rank, r.username, r.points, r.wins, r.played]),
  [
    [1, 'alice', 3, 1, 1],
    [2, 'bob', 1, 0, 1],
  ],
  'a win is 3 points, a finished loss 1'
);
assert.equal(board.me.rank, 2);
await poll('alice', id);
await poll('bob', id);
assert.equal((await core.tournamentLeaders(post, null)).top[0].wins, 1, 'once');

assert.ok(
  [...state.boards.values()].some((set) => set.has(core.tournamentBoardKey(post))),
  "delete my data can find the board"
);

// Up to five matches a day against the same player count; the sixth doesn't.
for (let n = 2; n <= 6; n++) {
  now += 60_000;
  id = await pair('alice', 'bob');
  await bothReady('alice', 'bob', id);
  await playOut('alice', 'bob', id, 'alice');
  assert.equal((await poll('alice', id)).counted, n <= 5, `match ${n}`);
}
board = await core.tournamentLeaders(post, null);
assert.deepEqual(
  [board.top[0].wins, board.top[0].points, board.top[1].points],
  [5, 15, 5]
);

// ---- Time limits and disconnects -----------------------------------------
// Neither presses Ready: cancelled.
now += 60_000;
id = await pair('carol', 'dan');
for (let i = 0; i < 25; i++) {
  now += 1000;
  await poll('carol', id);
  await poll('dan', id);
}
assert.equal((await poll('carol', id)).match.status, 'void');

// A player who waits too long misses that kick; the other's is still saved.
now += 60_000;
id = await pair('carol', 'dan');
await bothReady('carol', 'dan', id);
await act('carol', id, { type: 'shot', round: 0, strike: goalStrike });
for (let i = 0; i < 16; i++) {
  now += 1000;
  await poll('carol', id);
  await poll('dan', id);
}
let view = (await poll('carol', id)).match;
assert.deepEqual([view.status, view.turn, view.incoming], ['dive', 'wait', null]);
view = (await act('dan', id, { type: 'dive', round: 0, dive: null })).match;
assert.deepEqual([view.round, view.status], [1, 'shoot']);
assert.deepEqual([view.last.strike, view.last.outcome], [null, 'wide']);
// Neither shooting in time moves straight to the next round.
for (let i = 0; i < 27; i++) {
  now += 1000;
  await poll('carol', id);
  await poll('dan', id);
}
assert.equal((await poll('carol', id)).match.round, 2);

// The opponent goes quiet: the player still here wins after 30 seconds.
for (let i = 0; i < 20; i++) {
  now += 1000;
  view = (await poll('carol', id)).match;
}
assert.equal(view.status === 'done', false);
assert.ok(view.awaySec > 0 && view.awaySec <= 15, String(view.awaySec));
for (let i = 0; i < 15; i++) {
  now += 1000;
  view = (await poll('carol', id)).match;
}
assert.deepEqual([view.status, view.won, view.reason], ['done', true, 'away']);
assert.equal(
  (await core.tournamentLeaders(post, 'carol')).me.wins,
  1,
  'a disconnect win counts'
);
// The one who left sees they lost, and can queue again.
assert.equal((await poll('dan', id)).match.won, false);
assert.equal((await find('dan')).state, 'waiting');
await core.leaveQueue(post, 'dan');

// Both gone: nobody wins, and coming back starts a new search.
now += 60_000;
id = await pair('erin', 'finn');
await bothReady('erin', 'finn', id);
now += 45_000;
assert.equal((await poll('erin', id)).match.status, 'void');
assert.equal((await find('erin')).state, 'waiting');

// A player who stopped waiting isn't paired with.
now += 10_000;
assert.equal((await find('gail')).state, 'waiting');
// Two joining at once make one match.
await core.leaveQueue(post, 'gail');
await find('hana');
const raced = await Promise.all([find('ivan'), find('judy')]);
assert.equal(raced.filter((r) => r.state === 'match').length, 1);

// Leaving a started match gives the other player the win.
now += 60_000;
id = await pair('kim', 'lee');
await bothReady('kim', 'lee', id);
await act('kim', id, { type: 'leave' });
assert.equal((await poll('lee', id)).match.won, true);

// ---- Friendlies --------------------------------------------------------------
// A code joins two players in a match that never reaches the leaderboard.
now += 60_000;
const hosted = await core.hostFriendly(post, 'pia', now);
assert.equal(hosted.state, 'friend');
assert.match(hosted.code, /^[A-Z2-9]{5}$/);
assert.equal(match.parseFriendlyCode(` ${hosted.code.toLowerCase()} `), hosted.code);
assert.equal(match.parseFriendlyCode('AB1'), null);
assert.deepEqual(await core.waitFriendly(post, 'pia', hosted.code, now), hosted);
await assert.rejects(core.joinFriendly(post, 'pia', hosted.code, now), /own code/);
await assert.rejects(core.joinFriendly(post, 'quinn', 'ZZZZZ', now), /wrong or has expired/);
const joined = await core.joinFriendly(post, 'quinn', hosted.code, now);
assert.deepEqual([joined.match.friendly, joined.match.opponent], [true, 'pia']);
const hostView = await core.waitFriendly(post, 'pia', hosted.code, now);
assert.equal(hostView.match.id, joined.match.id, 'the host is told');
assert.equal(hostView.match.opponent, 'quinn');
await assert.rejects(core.joinFriendly(post, 'rob', hosted.code, now), /wrong or has expired/, 'a code is used once');
await bothReady('pia', 'quinn', joined.match.id);
await playOut('pia', 'quinn', joined.match.id, 'pia');
assert.equal((await poll('pia', joined.match.id)).counted, false);
assert.equal((await core.tournamentLeaders(post, 'pia')).me, null, 'friendlies never rank');
const second = await core.hostFriendly(post, 'pia', now);
await core.cancelFriendly(post, 'pia', second.code);
assert.equal((await core.waitFriendly(post, 'pia', second.code, now)).state, 'idle');

// ---- Input checks --------------------------------------------------------
assert.equal(match.parseStrike({ power: 2, targetY: 480, contact: { x: 0, y: 0 } }), null);
assert.equal(match.parseStrike({ power: 0.5, targetY: NaN, contact: { x: 0, y: 0 } }), null);
assert.equal(match.parseDive({ ...save, reach: 9000 }), null);
assert.equal(match.parseDive({ ...save, side: 4 }), null);
assert.equal(match.parseDive({ ...save, spent: false }).spent, undefined);

// ---- Routes ----------------------------------------------------------------
const request = async (body) => {
  const res = await api.request('/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return [res.status, await res.json()];
};
state.context.postData = { matchType: 'freekick' };
assert.equal((await request({ action: 'find' }))[0], 400);
state.context.postData = {
  matchType: 'tournament',
  tournament: { mode: 'penalty', endsAt: Date.now() + 86_400_000 },
};
state.name = null;
assert.equal((await request({ action: 'find' }))[0], 401);
state.name = 'mona';
assert.deepEqual(await request({ action: 'find' }), [200, { state: 'waiting' }]);
assert.deepEqual(await request({ action: 'cancel' }), [200, { state: 'idle' }]);
assert.equal((await request({ action: 'dive', id: 'x', kick: 0, dive: 5 }))[0], 400);
assert.equal((await request({ action: 'win', id: 'x' }))[0], 400);
assert.equal((await api.request('/board')).status, 200);

// ---- Erasure, the deadline and the winner ----------------------------------
await erase.removePlayerResults(
  {
    zRem: async (k, members) => members.forEach((m) => state.boards.get(k)?.delete(m)),
    hDel: async (k, fields) => fields.forEach((f) => state.hashes.get(k)?.delete(f)),
    del: async () => {},
  },
  [core.tournamentBoardKey(post)],
  'bob'
);
assert.equal((await core.tournamentLeaders(post, 'bob')).me, null);

now = config.endsAt - 5 * 60_000;
assert.equal((await find('nina')).state, 'closed', 'no new matches at the end');

// (Registered by its matches alone: nothing here calls openTournament.)
await core.closeTournaments(config.endsAt + 60_000);
assert.equal(state.comments.length, 0, 'matches in progress get to finish');
state.commentError = true;
await core.closeTournaments(config.endsAt + 11 * 60_000);
state.commentError = false;
await core.closeTournaments(config.endsAt + 21 * 60_000);
await core.closeTournaments(config.endsAt + 31 * 60_000);
assert.equal(state.comments.length, 1, 'announced once, after a retry');
assert.equal(state.comments[0].id, post);
assert.match(state.comments[0].text, /Tournament over!.*u\/alice/);

console.log(
  'Tournament passed: dive timing, pairing, a full match, turn checks, points, daily and per-opponent limits, timeouts, disconnect wins, races, friendlies, input checks, routes, erasure, deadline and winner'
);
