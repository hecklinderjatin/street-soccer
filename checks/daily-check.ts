import {
  saveFinisher,
  type FinisherStore,
} from '../src/server/core/finishBoard';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_MATCH_CONFIG,
  parseMatchConfig,
} from '../src/shared/matchConfig';
import {
  DAILY_LABEL,
  DAILY_MODES,
  resultLabel,
  eliminationIndex,
  challengeCleared,
  dailyPlans,
  resultRankScore,
  rankSurvivalFinishers,
  survivalRange,
  survivalUpgrade,
  startScore,
  withoutDailyMode,
} from '../src/shared/dailyMode';
import { DIFFICULTIES } from '../src/shared/types';
import { DAILY, FORMATIONS, MATCH, TACTICS } from '../src/shared/tuning';
import { casualConfig } from '../src/shared/casual';
import { MatchFlow } from '../src/client/systems/MatchFlow';
import {
  challengeFormFor,
  challengeFormData,
  readChallenge,
  DAILY_MODE_FORM,
  dailyModeForm,
} from '../src/server/core/challengeForm';
import { readStats, postConfig } from '../src/server/core/matchStats';
import { gameMinimumSeconds } from '../src/server/core/gamesPlayed';
import { statsLine } from '../src/server/core/scoreComment';
import { hitsTarget, targetAt, targetRadius } from '../src/shared/targetPractice';
import { chaosRules } from '../src/shared/chaos';
import { PITCH, TARGET } from '../src/shared/tuning';

const configs = DAILY_MODES.map((mode) => {
  const form = challengeFormFor('daily', mode);
  assert.ok(
    form.fields.some(
      (field) => field.type === 'select' && field.name === 'dailyMode'
    )
  );
  const result = readChallenge(
    challengeFormData({ matchType: ['daily'], dailyMode: [mode] }),
    parseMatchConfig
  );
  assert.notEqual(typeof result, 'string');
  if (typeof result === 'string') throw new Error(result);
  assert.equal(result.config.dailyMode, mode);
  assert.deepEqual(
    parseMatchConfig(JSON.parse(JSON.stringify(result.config))),
    result.config
  );
  assert.equal(
    postConfig({ matchType: 'daily', match: result.config })?.dailyMode,
    mode
  );
  assert.equal(
    postConfig({ matchType: 'classic', match: result.config })?.dailyMode,
    undefined
  );
  assert.equal(casualConfig(result.config).dailyMode, undefined);
  assert.equal(casualConfig(result.config).startGoalsFor, undefined);
  return result.config;
});
const comeback = configs[0],
  lead = configs[1],
  survival = configs[2];
assert.ok(comeback && lead && survival);
assert.deepEqual(startScore(comeback), { home: 0, away: 2 });
assert.deepEqual(startScore(lead), { home: 1, away: 0 });
assert.deepEqual(startScore(survival), { home: 0, away: 0 });
assert.equal(survival.difficulty, 'noob');
assert.ok(
  !challengeFormFor('daily', 'survival').fields.some(
    (field) =>
      field.type === 'select' &&
      ['difficulty', 'startGoalsAgainst', 'startGoalsFor'].includes(field.name)
  )
);
assert.ok(
  challengeFormFor('daily', 'hold-lead').fields.some(
    (field) => field.type === 'select' && field.name === 'startGoalsFor'
  )
);
assert.equal(dailyModeForm.fields[0]?.type, 'select');
const manifest = JSON.parse(readFileSync('devvit.json', 'utf8'));
assert.equal(manifest.forms[DAILY_MODE_FORM], '/internal/form/daily-mode');
assert.equal(
  typeof parseMatchConfig({ ...comeback, startGoalsAgainst: 0 }),
  'string'
);
assert.equal(typeof parseMatchConfig({ ...lead, startGoalsFor: 0 }), 'string');
assert.equal(
  typeof parseMatchConfig({ ...survival, difficulty: 'hard' }),
  'string'
);
assert.equal(
  typeof parseMatchConfig({ ...survival, dailyMode: 'chaos' }),
  'string'
);
assert.equal(withoutDailyMode(lead).dailyMode, undefined);

// State-specific tactics are independent of the physics/difficulty row.
assert.equal(
  dailyPlans(comeback, { home: 0, away: 2 }, 90).away,
  TACTICS.defensive
);
assert.equal(
  dailyPlans(comeback, { home: 2, away: 2 }, 45).away,
  TACTICS.balanced
);
assert.equal(
  dailyPlans(comeback, { home: 3, away: 2 }, 20).away,
  TACTICS.attacking
);
assert.equal(
  dailyPlans(lead, { home: 1, away: 0 }, lead.durationSec).away,
  TACTICS.attacking
);
assert.equal(dailyPlans(lead, { home: 1, away: 0 }, 1).away, TACTICS.allOut);
assert.equal(
  dailyPlans(lead, { home: 1, away: 0 }, 45).home,
  TACTICS.defensive
);
assert.equal(
  dailyPlans(lead, { home: 1, away: 2 }, 45).away,
  TACTICS.defensive
);
assert.equal(
  dailyPlans(lead, { home: 1, away: 2 }, 45).home,
  TACTICS.attacking
);
for (const [goals, difficulty] of DIFFICULTIES.entries()) {
  assert.equal(
    dailyPlans(survival, { home: goals, away: 2 }, 30).difficulty,
    difficulty
  );
  assert.equal(
    dailyPlans(survival, { home: goals, away: 2 }, 30).away,
    TACTICS.balanced
  );
}
assert.equal(
  dailyPlans({ ...lead, mode: 'casual' }, { home: 1, away: 0 }, 1).away,
  TACTICS.balanced
);

for (let goals = 1; goals < DIFFICULTIES.length; goals++) {
  const from = DIFFICULTIES[goals - 1];
  assert.ok(from);
  assert.equal(survivalUpgrade(survival, goals, from), DIFFICULTIES[goals]);
}
assert.equal(
  survivalUpgrade({ ...survival, survivalGoals: 1 }, 1, 'noob'),
  null
);
assert.equal(
  survivalUpgrade({ ...survival, survivalGoals: 7 }, 5, 'pro'),
  null
);
assert.equal(survivalUpgrade(survival, 2, 'normal'), null);
assert.equal(survivalUpgrade(survival, 1, 'hard'), null);

for (const config of configs) {
  const flow = new MatchFlow(
    config.durationSec,
    startScore(config),
    config.dailyMode
  );
  flow.phase = 'live';
  flow.awaitingKickoff = false;
  flow.clockRunning = true;
  flow.score = { home: 1, away: 1 };
  flow.tickClock(config.durationSec);
  assert.equal(flow.phase, 'fulltime');
  assert.equal(flow.goldenGoal, false);
  assert.equal(flow.elapsedSec, config.durationSec);
}
const legacy = new MatchFlow(30);
legacy.phase = 'live';
legacy.clockRunning = true;
legacy.tickClock(30);
assert.equal(legacy.goldenGoal, true, 'legacy/Classic keep their golden goal');
const run = new MatchFlow(120, { home: 0, away: 0 }, 'survival');
for (let goal = 1; goal <= 5; goal++) {
  run.phase = 'live';
  run.awaitingKickoff = false;
  run.onGoal('home');
  assert.equal(run.phase, 'goal');
  assert.equal(
    run.update(MATCH.goalHitStopSec + MATCH.celebrationSec - 0.01),
    false
  );
  assert.equal(
    run.phase,
    'goal',
    'no kickoff/upgrade before goal feedback finishes'
  );
  const restart = run.update(0.02);
  assert.equal(
    restart,
    goal < 5,
    'only continuing goals trigger the upgrade kickoff'
  );
  assert.equal(run.phase, goal === 5 ? 'fulltime' : 'kickoff');
}
assert.equal(challengeCleared('survival', 5, 2), true);
assert.equal(
  challengeCleared('survival', 4, 3),
  false,
  'leading on score is not Survival success'
);
const failed = new MatchFlow(120, { home: 4, away: 2 }, 'survival');
failed.phase = 'live';
failed.onGoal('away');
failed.update(MATCH.goalHitStopSec + MATCH.celebrationSec);
assert.equal(failed.phase, 'fulltime');

const stats = {
  difficulty: 'noob',
  goalsFor: 5,
  goalsAgainst: 1,
  shots: 10,
  passes: 8,
  tacklesWon: 2,
  elapsedSec: 40,
};
const clear = readStats(
  { ...stats, cleared: false, dailyMode: 'hold-lead' },
  survival
);
assert.ok(typeof clear !== 'string');
assert.equal(clear.cleared, true);
assert.equal(clear.dailyMode, 'survival');
const lost = readStats({ ...stats, goalsFor: 4, goalsAgainst: 3 }, survival);
assert.ok(typeof lost !== 'string');
assert.equal(lost.cleared, false);
assert.ok(statsLine(lost, survival).includes('Failed RAMPAGE'));
assert.equal(typeof readStats({ ...stats, goalsFor: 6 }, survival), 'string');
assert.equal(
  typeof readStats({ ...stats, goalsAgainst: 3 }, survival),
  'string'
);
assert.equal(
  typeof readStats({ ...stats, goalsFor: 2, goalsAgainst: 1 }, survival),
  'string',
  'cannot report a premature non-terminal run'
);
assert.equal(typeof readStats({ ...stats, elapsedSec: 0 }, survival), 'string');
assert.equal(
  typeof readStats({ ...stats, elapsedSec: 400 }, survival),
  'string'
);
const timeout = readStats(
  { ...stats, goalsFor: 4, goalsAgainst: 0, elapsedSec: survival.durationSec },
  survival
);
assert.ok(typeof timeout !== 'string');
assert.equal(timeout.cleared, false);
assert.deepEqual(
  readStats(clear, null, true),
  clear,
  'saved challenge metadata survives leaderboard reads'
);
assert.equal(
  typeof readStats(
    {
      ...stats,
      goalsFor: 1,
      goalsAgainst: 0,
      fastestGoalKmh: 100,
      elapsedSec: lead.durationSec,
    },
    lead
  ),
  'string',
  'starting goals cannot justify a speed record'
);
assert.ok(resultRankScore(clear) > resultRankScore(lost));
assert.ok(
  resultRankScore({ ...clear, goalsAgainst: 0, elapsedSec: 90 }) <
    resultRankScore({ ...clear, goalsAgainst: 1, elapsedSec: 20 })
);
assert.ok(
  resultRankScore({ ...clear, elapsedSec: 20 }) >
    resultRankScore({ ...clear, elapsedSec: 30 })
);
assert.equal(
  gameMinimumSeconds(survival, { matchType: 'daily', match: survival }),
  DAILY.earlyFinishMinSec
);
assert.equal(
  gameMinimumSeconds(casualConfig(), { matchType: 'daily', match: survival }),
  DEFAULT_MATCH_CONFIG.durationSec * 0.8
);
console.log(
  `Daily modes passed: ${Object.values(DAILY_LABEL).join(', ')}; forms, tactics, progression, endings, rankings, validation and early receipts`
);

const custom = { ...survival, survivalGoals: 7, survivalConceded: 2 };
const targetRun = new MatchFlow(300, { home: 6, away: 0 }, 'survival', 7, 2);
targetRun.phase = 'live';
targetRun.onGoal('home');
targetRun.update(MATCH.goalHitStopSec + MATCH.celebrationSec);
assert.equal(targetRun.phase, 'fulltime');
assert.equal(
  typeof parseMatchConfig({ ...custom, survivalGoals: 0 }),
  'string'
);
assert.equal(
  typeof parseMatchConfig({ ...custom, survivalConceded: 11 }),
  'string'
);
const customClear = readStats(
  { ...stats, goalsFor: 7, goalsAgainst: 1, elapsedSec: 50, survivalGoals: 1 },
  custom
);
assert.ok(typeof customClear !== 'string');
assert.equal(customClear.cleared, true);
assert.equal(customClear.survivalGoals, 7);
const customFail = readStats(
  { ...stats, goalsFor: 6, goalsAgainst: 2, elapsedSec: 30 },
  custom
);
assert.ok(typeof customFail !== 'string');
assert.equal(customFail.cleared, false);
assert.equal(survivalRange({ ...survival, survivalGoals: 3 }), 'NOOB-NORMAL');
assert.equal(
  gameMinimumSeconds(
    { ...custom, survivalConceded: 1 },
    { matchType: 'daily', match: { ...custom, survivalConceded: 1 } }
  ),
  4
);
const timeBoard = rankSurvivalFinishers(
  [
    {
      username: 'slow_clean',
      stats: { ...clear, elapsedSec: 90, goalsAgainst: 0 },
    },
    { username: 'fast', stats: { ...clear, elapsedSec: 20, goalsAgainst: 2 } },
    { username: 'fast', stats: { ...clear, elapsedSec: 40, goalsAgainst: 0 } },
    { username: 'failed', stats: lost },
  ],
  '2026-10-31',
  'slow_clean',
  3
);
assert.deepEqual(
  timeBoard.top.map((row) => row.username),
  ['fast', 'slow_clean']
);
assert.equal(timeBoard.me?.rank, 2);
assert.ok(
  !challengeFormFor('daily', 'survival').fields.some(
    (f) => f.type === 'select' && f.name === 'durationSec'
  )
);
assert.equal(survival.durationSec, 300);

// Atomic time records: two runs for the same player must keep the faster one.
const hashes = new Map<string, string>(),
  versions = new Map<string, number>(),
  scores = new Map<string, number>();
const markers = new Map<string, string>();
const change = (key: string) => versions.set(key, (versions.get(key) ?? 0) + 1);
let failCommit = false,
  deleteAtCommit = false;
const finishStore: FinisherStore = {
  get: async (key) => markers.get(key),
  hGet: async (key, name) => hashes.get(`${key}:${name}`),
  watch: async (...keys) => {
    const snapshot = keys.map((key) => versions.get(key) ?? 0),
      ops: (() => number)[] = [];
    let queued = false;
    return {
      multi: async () => {
        queued = true;
      },
      discard: async () => {
        assert.ok(queued);
        ops.length = 0;
      },
      zAdd: async (key, value) => {
        ops.push(() => {
          scores.set(key, value.score);
          change(key);
          return 1;
        });
      },
      hSet: async (key, value) => {
        ops.push(() => {
          for (const [name, json] of Object.entries(value))
            hashes.set(`${key}:${name}`, json);
          change(key);
          return 1;
        });
      },
      expire: async () => {
        ops.push(() => 1);
      },
      exec: async () => {
        assert.ok(queued);
        if (failCommit) {
          failCommit = false;
          throw new Error('commit failed');
        }
        if (deleteAtCommit) {
          deleteAtCommit = false;
          markers.set('deleting', '1');
          change('deleting');
        }
        if (keys.some((key, i) => (versions.get(key) ?? 0) !== snapshot[i]))
          return [];
        return ops.map((fn) => fn());
      },
    };
  },
};
const saveTime = (time: number) =>
  saveFinisher(
    finishStore,
    'board',
    'alice',
    { ...clear, elapsedSec: time },
    10000,
    ['deleting'],
    0
  );
await Promise.all([saveTime(50), saveTime(20)]);
assert.equal(
  JSON.parse(hashes.get('board:stats:alice') ?? '{}').elapsedSec,
  20
);
await saveTime(80);
assert.equal(
  JSON.parse(hashes.get('board:stats:alice') ?? '{}').elapsedSec,
  20
);
assert.equal(
  scores.get('board'),
  resultRankScore({ ...clear, elapsedSec: 20 })
);
failCommit = true;
await assert.rejects(saveTime(10), /commit failed/);
assert.equal(
  JSON.parse(hashes.get('board:stats:alice') ?? '{}').elapsedSec,
  20
);
deleteAtCommit = true;
await saveTime(10);
assert.equal(
  JSON.parse(hashes.get('board:stats:alice') ?? '{}').elapsedSec,
  20
);
await saveFinisher(finishStore, 'failed', 'alice', lost, 10000, [], 0);
assert.equal(scores.has('failed'), false);
console.log(
  'Survival fastest-finisher records passed: time-first ordering, failed exclusion, legacy rows, concurrent writes, failure and deletion'
);

// Turndown: removal order, early finish, the five-minute cap and ranking.
{
  const turndown = configs.find((config) => config.dailyMode === 'turndown');
  assert.ok(turndown);
  assert.equal(turndown.durationSec, DAILY.turndownCapSec);
  assert.deepEqual(startScore(turndown), { home: 0, away: 0 });
  assert.equal(typeof parseMatchConfig({ ...turndown, durationSec: 180 }), 'string');
  assert.equal(typeof parseMatchConfig({ ...turndown, startGoalsAgainst: 1 }), 'string');

  // Every shape loses defenders first and its kickoff forward last.
  const rank = { def: 0, mid: 1, fwd: 2 };
  for (const shape of Object.values(FORMATIONS)) {
    const left = [...shape];
    const forward = left[left.length - 1];
    let previous = 0;
    while (left.length > 1) {
      const [out] = left.splice(eliminationIndex(left), 1);
      assert.ok(out && rank[out.line] >= previous);
      previous = rank[out.line];
    }
    assert.equal(left[0], forward);
  }

  // The fourth goal against either side ends the match.
  for (const scorer of ['home', 'away'] as const) {
    const flow = new MatchFlow(300, { home: 0, away: 0 }, 'turndown');
    for (let goal = 1; goal <= DAILY.turndownGoals; goal++) {
      flow.phase = 'live';
      flow.onGoal(scorer);
      flow.update(10);
      assert.equal(flow.phase, goal < DAILY.turndownGoals ? 'kickoff' : 'fulltime');
    }
  }

  const body = {
    difficulty: turndown.difficulty,
    goalsFor: 4,
    goalsAgainst: 1,
    shots: 9,
    passes: 12,
    tacklesWon: 3,
    elapsedSec: 80,
  };
  const win = readStats(body, turndown);
  assert.ok(typeof win !== 'string');
  assert.equal(win.cleared, true);
  assert.equal(resultLabel(win), '1:20');
  const slower = readStats({ ...body, elapsedSec: 90, goalsAgainst: 0 }, turndown);
  const tighter = readStats({ ...body, goalsAgainst: 0 }, turndown);
  assert.ok(typeof slower !== 'string' && typeof tighter !== 'string');
  assert.ok(resultRankScore(tighter) > resultRankScore(win));
  assert.ok(resultRankScore(win) > resultRankScore(slower));
  // At the whistle more players wins; level fails and stays off the board.
  const capped = readStats({ ...body, goalsFor: 2, elapsedSec: 300 }, turndown);
  const level = readStats({ ...body, goalsFor: 1, elapsedSec: 300 }, turndown);
  assert.ok(typeof capped !== 'string' && typeof level !== 'string');
  assert.equal(capped.cleared, true);
  assert.equal(level.cleared, false);
  assert.deepEqual(
    rankSurvivalFinishers(
      [
        { username: 'slow', stats: slower },
        { username: 'fast', stats: win },
        { username: 'level', stats: level },
      ],
      '2026-11-29',
      null
    ).top.map((row) => row.username),
    ['fast', 'slow']
  );
  for (const invalid of [
    { ...body, goalsFor: 2 }, // early finish without a lone keeper
    { ...body, goalsFor: 5 },
    { ...body, goalsAgainst: 4 },
  ])
    assert.equal(typeof readStats(invalid, turndown), 'string');
  assert.equal(
    gameMinimumSeconds(turndown, { postType: 'daily', match: turndown }),
    DAILY.turndownGoals * DAILY.minSecPerTerminalGoal
  );
  console.log('Turndown rules passed: removal order, finish, cap, validation and ranking');
}

{
  const target = configs.find((config) => config.dailyMode === 'target');
  assert.ok(target);
  assert.equal(typeof parseMatchConfig({ ...target, durationSec: 60 }), 'object');
  assert.equal(typeof parseMatchConfig({ ...target, startGoalsFor: 1 }), 'string');
  assert.notEqual(target.home.jersey, target.away.jersey);

  // No team to set up: the form asks only for the player's kit.
  const asked = challengeFormFor('daily', 'target').fields.flatMap((field) =>
    field.type === 'group' ? field.fields : [field]
  );
  assert.deepEqual(
    asked
      .map((field) => ('name' in field ? field.name : ''))
      .filter((name) => /^(home|away)/.test(name)),
    ['homeJersey']
  );
  const bare = challengeFormData({
    matchType: ['daily'],
    dailyMode: ['target'],
  });
  delete bare.homeName;
  delete bare.homeFormation;
  const made = readChallenge(bare, parseMatchConfig);
  assert.ok(typeof made !== 'string', String(made));
  const line = statsLine(
    {
      dailyMode: 'target',
      difficulty: 'normal',
      goalsFor: 3,
      goalsAgainst: 0,
      shots: 5,
      passes: 0,
      tacklesWon: 0,
    },
    made.config
  );
  assert.ok(!line.includes(' vs ') && !line.includes(' AI'));
  const rules = chaosRules(target);
  assert.equal(rules.pitch.goalMouth, 0);
  assert.equal(rules.movement, 1.2);
  assert.equal(rules.power, 1.5);

  // One fixed sequence per post, on the wall, apart and shrinking.
  const sequence = (seed: string) =>
    Array.from({ length: 40 }, (_, i) => targetAt(seed, i));
  const first = sequence('t3_one');
  assert.deepEqual(first, sequence('t3_one'));
  assert.notDeepEqual(first, sequence('t3_two'));
  first.forEach((mark, i) => {
    assert.equal(mark.radius, targetRadius(i));
    assert.ok(mark.x >= PITCH.width * TARGET.edgeShare);
    assert.ok(mark.x <= PITCH.width * (1 - TARGET.edgeShare));
    assert.ok(mark.z - mark.radius >= TARGET.floorGap);
    const previous = i ? first[i - 1] : undefined;
    if (previous) {
      const step = Math.abs(mark.x - previous.x);
      assert.ok(step >= TARGET.minStepX - 1e-6);
      assert.ok(step <= TARGET.maxStepX + 1e-6);
    }
  });
  assert.equal(TARGET.maxStepX, PITCH.width / 2);
  // The range holds across many posts, not just one.
  for (let post = 0; post < 200; post++)
    sequence(`t3_${post}`).forEach((mark, i, all) => {
      const step = Math.abs(mark.x - (all[i - 1]?.x ?? PITCH.width / 2));
      assert.ok(step >= TARGET.minStepX - 1e-6, `post ${post} target ${i}`);
      assert.ok(step <= TARGET.maxStepX + 1e-6, `post ${post} target ${i}`);
    });
  assert.equal(DAILY_LABEL.target, 'TARGET');
  assert.equal(targetRadius(0), TARGET.firstRadius);
  assert.equal(targetRadius(100), TARGET.minRadius);

  // The ball counts where it met the wall, not where it bounced to.
  const mark = { x: 800, z: 80, radius: 40 };
  const from = { x: 800, y: 30, z: 70 };
  assert.ok(hitsTarget(from, { x: 800, y: -10, z: 70 }, mark));
  assert.ok(!hitsTarget(from, { x: 800, y: -10, z: 70 }, { ...mark, x: 900 }));
  assert.ok(!hitsTarget(from, { x: 800, y: -10, z: 150 }, { ...mark, z: 20 }));

  // The clock runs from the off, and a hit does not stop play.
  const flow = new MatchFlow(60, { home: 0, away: 0 }, 'target');
  for (let i = 0; i < 600 && flow.phase !== 'live'; i++) flow.update(1 / 60);
  const before = flow.clock;
  flow.tickClock(1);
  assert.ok(flow.clock < before);
  flow.onTargetHit();
  assert.equal(flow.score.home, 1);
  assert.equal(flow.phase, 'live');

  const body = {
    difficulty: target.difficulty,
    goalsFor: 20,
    goalsAgainst: 0,
    shots: 25,
    passes: 0,
    tacklesWon: 0,
    elapsedSec: target.durationSec,
  };
  const run = readStats(body, target);
  assert.ok(typeof run !== 'string');
  assert.equal(run.cleared, true);
  assert.equal(resultLabel(run), '20 HITS / 25 SHOTS');
  const none = readStats({ ...body, goalsFor: 0, shots: 0 }, target);
  assert.ok(typeof none !== 'string' && none.cleared);
  // Hits first, then fewer shots.
  assert.ok(resultRankScore(run) > resultRankScore({ ...run, goalsFor: 19, shots: 19 }));
  assert.ok(resultRankScore({ ...run, shots: 22 }) > resultRankScore(run));
  for (const invalid of [
    { ...body, goalsFor: 26 }, // more hits than shots
    { ...body, goalsAgainst: 1 },
    { ...body, elapsedSec: 20 }, // left before the whistle
    { ...body, goalsFor: target.durationSec + 1, shots: 999 },
  ])
    assert.equal(typeof readStats(invalid, target), 'string');
  console.log('Target Practice rules passed: sequence, hits, clock, validation and ranking');
}
