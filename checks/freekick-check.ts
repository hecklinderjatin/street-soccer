import { readFileSync } from 'node:fs';
import {
  readFreeKickStats,
  rankFreeKicks,
  freeKickMaxKmh,
  freeKickGoalMax,
  freeKickGoalMin,
} from '../src/shared/freeKick';
import { practiceLevel } from '../src/client/freekick/mode';
import { penaltyScore, shootout, penaltyTurn } from '../src/shared/penalty';
import {
  botDive,
  botKick,
  botStrike,
  readDive,
  strikeAt,
} from '../src/client/freekick/penalty';
import { launchSpeedKmh } from '../src/shared/goalSpeed';
import { postType, competitiveResultAllowed } from '../src/shared/postType';
import { challengeFormFor, readChallenge } from '../src/server/core/challengeForm';
import { parseMatchConfig } from '../src/shared/matchConfig';
import {
  FREE_KICK_CHALLENGE_DEFAULT,
  challengeOutcome,
  challengeRoundLevel,
  challengeRandom,
  freeKickRoundLevel,
  infinitySkill,
  infinityTier,
  parseFreeKickChallenge,
  shrinkShare,
  endlessFreeKick,
  freeKickRankedMode,
  postFreeKickChallenge,
} from '../src/shared/freeKickChallenge';
import { DIFFICULTIES } from '../src/shared/types';
import {
  CUSTOM_KICK_DEFAULT,
  customMaxAngle,
  customMaxWallGap,
  parseCustomKick,
  parseCustomSetup,
} from '../src/shared/freeKickCustom';
import {
  freeKickControls,
  freeKickGesture,
} from '../src/client/freekick/controls';
import assert from 'node:assert/strict';
import { FREE_KICK as FK, PITCH } from '../src/shared/tuning';
import {
  GOAL_X,
  GOAL_Y,
  POST_HALF,
  STEP,
  aimAtGoalLine,
  ballContact,
  challengeKick,
  customKick,
  postKick,
  playToEnd,
  practiceKick,
  curvedStrike,
  swipeBow,
  crossing,
  levelFor,
  makeKick,
  powerBand,
  goalPoints,
  goalSway,
  wallAt,
  restingBall,
  readSwipe,
  retryXg,
  scoreGoal,
  shotXgot,
  spotXg,
  startPlay,
  stepPlay,
  strikeBall,
  wallTop,
  type KickSetup,
  type Strike,
} from '../src/client/freekick/rules';

// Free Kick rules (src/client/freekick/rules.ts): the swipe, the strike,
// the flight and how kicks end.

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log('ok  ' + name);
}

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
const steady = () => 0.5; // keeper with no misread and no jitter
const centre = ballContact(0, 0);

function playOut(setup: KickSetup, strike: Strike) {
  const play = startPlay(setup, strike, steady);
  while (play.outcome === null) stepPlay(play, STEP);
  return play;
}

check(
  'Playground time ranking: lowest milliseconds and shared tie ranks',
  () => {
    const board = rankFreeKicks(
      [
        { member: 'c', score: 15000 },
        { member: 'b', score: 12347 },
        { member: 'a', score: 12347 },
        { member: 'pending', score: -1 },
        { member: 'b', score: 16000 },
        { member: 'old', score: NaN },
      ],
      'c',
      25,
      true
    );
    assert.deepEqual(
      board.top.map((row) => [row.username, row.rank, row.value]),
      [
        ['a', 1, 12347],
        ['b', 1, 12347],
        ['c', 3, 15000],
      ]
    );
    assert.equal(board.me?.rank, 3);
  }
);

check(
  'controls: left shot selector stays below the power bar and outside shooting area',
  () => {
    for (const [width, height] of [
      [720, 1280],
      [720, 1560],
      [960, 1280],
    ]) {
      const layout = freeKickControls(width!, height!);
      const { contact, power, shooting } = layout;
      assert.ok(
        contact.y - contact.frame > power.bottom + 58,
        'touch targets do not overlap'
      );
      assert.ok(
        contact.x + contact.frame < shooting.left,
        'selector is outside swipe area'
      );
      assert.ok(
        contact.y + contact.frame + 48 < height! - 124,
        'style label clears the bottom hint'
      );
      assert.equal(freeKickGesture(contact, layout), 'contact');
      assert.equal(
        freeKickGesture(
          { x: power.x, y: (power.top + power.bottom) / 2 },
          layout
        ),
        'power'
      );
      assert.equal(
        freeKickGesture({ x: width! * 0.7, y: height! * 0.65 }, layout),
        'swipe'
      );
      assert.equal(
        freeKickGesture({ x: width! / 2, y: 80 }, layout),
        null,
        'HUD cannot shoot'
      );
      assert.equal(
        freeKickGesture({ x: 15, y: height! - 10 }, layout),
        null,
        'unused left edge cannot shoot'
      );
    }
  }
);
check(
  'controls: the physical ball and clear pitch now start shooting swipes',
  () => {
    const layout = freeKickControls(720, 1280);
    assert.equal(freeKickGesture({ x: 390, y: 1030 }, layout), 'swipe');
    assert.equal(freeKickGesture({ x: 510, y: 640 }, layout), 'swipe');

  }
);
check('Free Kick posts ask for challenge settings, not match settings, and reject match leaderboards', () => {
  const form = challengeFormFor('freekick');
  assert.ok(!form.fields.some(field => ['dailyMode', 'difficulty', 'durationSec', 'homeJersey'].includes(field.name)));
  const names = form.fields.flatMap(field => field.type === 'group' ? field.fields.map(f => f.name) : [field.name]);
  for (const name of ['fkKicker', 'fkWall', 'fkLives', 'fkGoals', 'fkDistance', 'fkWallDistance', 'fkDifficulty'])
    assert.ok(names.includes(name), name);
  const values = { matchType: ['freekick'], title: 'Free Kick', description: 'Beat the wall', fkKicker: ['red'], fkWall: ['white'], fkLives: ['4'], fkGoals: ['6'], fkDistance: ['30'], fkWallDistance: ['12'], fkDifficulty: ['noob'] };
  const created = readChallenge(values, parseMatchConfig);
  assert.ok(typeof created !== 'string');
  assert.deepEqual(created.freeKick, { kicker: 'red', wall: 'white', lives: 4, goals: 6, distanceM: 30, wallGapM: 12, difficulty: 'noob' });
  assert.equal(created.matchType, 'freekick');
  // A wall gap off the choices, the same kit twice, or out of range: rejected.
  for (const bad of [{ fkWallDistance: ['8'] }, { fkWallDistance: ['24'] }, { fkWall: ['red'] }, { fkLives: ['0'] }, { fkGoals: ['99'] }, { fkDistance: ['27'] }])
    assert.equal(typeof readChallenge({ ...values, ...bad }, parseMatchConfig), 'string', JSON.stringify(bad));
  assert.equal(postType({ matchType: 'freekick' }), 'freekick');
  assert.equal(competitiveResultAllowed({ matchType: 'freekick' }, { mode: 'competitive' }), false);
});
check('practice levels accept the supported whole levels only', () => {
  for (let level = 1; level <= FK.maxLevel; level++) assert.equal(practiceLevel(level), level);
  for (const value of [0, -1, FK.maxLevel + 1, 1.5, '3', null, undefined, Infinity]) assert.equal(practiceLevel(value), 1);
});
check('swipe: a tap or a downward swipe is no shot', () => {
  const up = (length: number) => [
    { x: 300, y: 900 },
    { x: 300, y: 900 - length / 2 },
    { x: 300, y: 900 - length },
  ];
  assert.equal(readSwipe([{ x: 1, y: 1 }]), null);
  assert.equal(readSwipe(up(FK.swipeMinPx - 1)), null);
  assert.equal(readSwipe(up(-200)), null);
  assert.deepEqual(readSwipe(up(FK.swipeMinPx)), { dirX: 0, dirY: -1 });
  assert.deepEqual(readSwipe(up(300)), readSwipe(up(FK.swipeMinPx)));
});

check('swipe: only the direction between the endpoints changes the aim', () => {
  const swipe = (side: number) => [
    { x: 300, y: 900 },
    { x: 300 + side * 70, y: 750 },
    { x: 200, y: 600 },
  ];
  assert.deepEqual(readSwipe(swipe(1)), readSwipe(swipe(-1)));
  assert.ok((readSwipe(swipe(1))?.dirX ?? 0) < 0);
});

check('aim: the swipe direction picks the goal-line point it crosses', () => {
  const a = { sx: 100, sy: 100, y: GOAL_Y - POST_HALF };
  const b = { sx: 500, sy: 100, y: GOAL_Y + POST_HALF };
  assert.equal(aimAtGoalLine({ x: 300, y: 500 }, 0, -1, a, b), GOAL_Y);
  const left = aimAtGoalLine({ x: 300, y: 500 }, -0.2, -0.98, a, b);
  assert.ok(left !== null && left < GOAL_Y);
  assert.equal(aimAtGoalLine({ x: 300, y: 500 }, 0, 1, a, b), null);
});

check('strike: contact controls flight while the swipe keeps the launch heading', () => {
  const spot = { x: GOAL_X - 600, y: GOAL_Y + 120 };
  const targetY = GOAL_Y - 80;
  const shot = (x: number, y: number, power = 0.65) =>
    strikeBall(spot, { power, targetY, contact: ballContact(x, y) });
  const drive = shot(0, 0);
  const chip = shot(0, 1);
  const low = shot(0, -1);
  const blend = shot(1, 1);
  const end = crossing(drive, GOAL_X);
  assert.ok(end && Math.abs(end.y - targetY) < 0.5);
  assert.equal(drive.spin, 0);
  assert.ok(chip.vz > drive.vz && low.vz < drive.vz);
  assert.ok(drive.vx > chip.vx && shot(0, 0, 1).vx > shot(0, 0, 0).vx);
  assert.ok(blend.vz > drive.vz && blend.spin > 0);
  assert.ok(Math.abs(blend.vy / blend.vx - drive.vy / drive.vx) < 1e-9);
  assert.ok(Math.abs(Math.hypot(blend.spin / FK.curlMax, ballContact(1, 1).y) - 1) < 1e-9);
});

check('strike: full power at maximum range displays 197 km/h', () => {
  const ball = strikeBall(
    { x: GOAL_X - FK.maxDistance, y: GOAL_Y },
    { power: 1, targetY: GOAL_Y, contact: ballContact(0, 0) }
  );
  const speed = launchSpeedKmh(ball.vx, ball.vy, ball.vz);
  assert.equal(speed, 197);
  assert.ok(speed <= freeKickMaxKmh);
});

check('strike: each side bends away from the selected contact', () => {
  const spot = { x: GOAL_X - 600, y: GOAL_Y };
  const at = (x: number) =>
    crossing(strikeBall(spot, { power: 0.65, targetY: GOAL_Y, contact: ballContact(x, 0) }), GOAL_X)?.y;
  assert.ok((at(1) ?? GOAL_Y) > GOAL_Y + 10);
  assert.ok((at(-1) ?? GOAL_Y) < GOAL_Y - 10);
});

check('levels: up every two goals, capped', () => {
  assert.equal(levelFor(0).level, 1);
  assert.equal(levelFor(FK.goalsPerLevel).level, 2);
  assert.equal(levelFor(1000).level, FK.maxLevel);
  assert.ok(levelFor(1000).reactSec < levelFor(0).reactSec);
});

check('kicks: outside the box, the wall between ball and goal', () => {
  const rand = seeded(7);
  for (let goals = 0; goals < 20; goals++) {
    const level = levelFor(goals);
    for (let i = 0; i < 20; i++) {
      const kick = makeKick(level, rand);
      assert.ok(kick.spot.x < GOAL_X - PITCH.boxDepth);
      assert.ok(kick.distance >= FK.minDistance - 1);
      assert.ok(kick.distance <= level.maxDistance + 1);
      assert.equal(kick.wall.men.length + Number(kick.wall.lyer), level.wallMen);
      assert.ok(level.wallMen <= 4);
      assert.ok(kick.wall.x > kick.spot.x && kick.wall.x < GOAL_X);
      assert.ok(Math.abs(kick.keeperY - GOAL_Y) < POST_HALF);
    }
  }
});

check('outcomes: a soft drive hits the wall, a full-power chip is too high', () => {
  const rand = seeded(3);
  for (let i = 0; i < 20; i++) {
    const kick = makeKick(levelFor(0), rand);
    const mid = kick.wall.men.reduce((s, m) => s + m, 0) / kick.wall.men.length;
    const targetY =
      kick.spot.y +
      ((mid - kick.spot.y) * (GOAL_X - kick.spot.x)) /
        (kick.wall.x - kick.spot.x);
    assert.equal(playOut(kick, { power: 0, targetY, contact: centre }).outcome, 'wall');
    const chip = playOut(kick, { power: 1, targetY, contact: ballContact(0, 1) });
    assert.ok(chip.outcome === 'over' || chip.outcome === 'post');
  }
});

check('Shrink: endless at one difficulty, a smaller goal after every goal', () => {
  const config = parseFreeKickChallenge({ mode: 'shrink', kicker: 'pink', wall: 'blue', lives: 2, difficulty: 'normal' });
  assert.ok(typeof config !== 'string', String(config));
  assert.equal(typeof parseFreeKickChallenge({ ...config, difficulty: 'x' }), 'string');
  assert.equal(typeof parseFreeKickChallenge({ ...config, lives: 0 }), 'string');
  assert.ok(endlessFreeKick(config));
  assert.equal(freeKickRankedMode(config), 'shrink');

  let previous = challengeKick(config, 0, 't3_shrink');
  assert.equal(previous.goal.half, POST_HALF);
  for (let goals = 1; goals <= 25; goals++) {
    const kick = challengeKick(config, goals, 't3_shrink');
    assert.ok(kick.goal.half <= previous.goal.half);
    assert.ok(kick.goal.barZ <= previous.goal.barZ);
    assert.equal(kick.level.level, previous.level.level);
    // The same post gives everyone the same kick.
    assert.deepEqual(kick, challengeKick(config, goals, 't3_shrink'));
    previous = kick;
  }
  assert.equal(previous.goal.half, POST_HALF * FK.shrinkMinWidth);
  assert.equal(shrinkShare(1000).height, FK.shrinkMinHeight);

  // A shot on target at full size misses a small goal.
  const wide = { ...previous, wall: { ...previous.wall, men: [], lyer: false } };
  const strike = { power: 0.6, targetY: GOAL_Y + POST_HALF * 0.85, contact: ballContact(0, 0) };
  const noKeeper = (setup: KickSetup) => {
    const play = startPlay(setup, strike, seeded(1));
    play.keeper.x = GOAL_X + 10_000; // out of the way: only the posts decide
    while (play.outcome === null) stepPlay(play, STEP);
    return play;
  };
  const small = noKeeper(wide);
  const big = noKeeper({ ...wide, goal: challengeKick(config, 0, 't3_shrink').goal });
  assert.ok(['wide', 'post'].includes(String(small.outcome)), String(small.outcome));
  assert.equal(big.outcome, 'goal');

  // There is always a way through at the smallest size.
  for (let post = 0; post < 6; post++) {
    const id = `t3_gap_${post}`;
    const kick = challengeKick(config, 12, id);
    let scored = false;
    for (let p = 4; p <= 20 && !scored; p++)
      for (let a = -10; a <= 10 && !scored; a += 2)
        for (const cx of [-0.8, -0.4, 0, 0.4, 0.8])
          for (const cy of [-0.4, 0, 0.5]) {
            if (scored) break;
            const play = startPlay(kick, { power: p / 20, targetY: GOAL_Y + (a / 10) * kick.goal.half, contact: ballContact(cx, cy) }, challengeRandom(id, 'defence:12'));
            while (play.outcome === null) stepPlay(play, STEP);
            scored = play.outcome === 'goal';
          }
    assert.ok(scored, `no way to score post ${post}`);
  }

  // Saved like Infinity: it ends on lives, at the post's difficulty.
  const stats = { mode: 'shrink', score: freeKickGoalMin * 2, goals: 2, shots: 4, bestStreak: 2, level: challengeRoundLevel('normal'), fastestGoalKmh: 100, elapsedSec: 30, greatSaves: 0, xg: 100 };
  assert.ok(readFreeKickStats(stats, config));
  assert.equal(readFreeKickStats({ ...stats, shots: 3 }, config), null);
  assert.equal(readFreeKickStats({ ...stats, mode: 'infinity' }, config), null);
});

check('Playground mods: off for old kicks, validated, on one repeating beat', () => {
  const { invisibleWall, wallBeat, movingGoal, ...old } = CUSTOM_KICK_DEFAULT;
  assert.deepEqual([invisibleWall, wallBeat, movingGoal], ['off', 'medium', 'off']);
  assert.deepEqual(parseCustomKick(old), CUSTOM_KICK_DEFAULT);
  for (const bad of [{ invisibleWall: 'x' }, { wallBeat: 'off' }, { movingGoal: 1 }])
    assert.equal(typeof parseCustomKick({ ...old, ...bad }), 'string');

  const plain = customKick(CUSTOM_KICK_DEFAULT);
  const centre = ballContact(0, 0);
  const strike = { power: 0.5, targetY: GOAL_Y, contact: centre };
  for (const sec of [0, 1, 2.5, 9]) {
    assert.equal(goalSway(plain, sec), 0);
    assert.deepEqual(wallAt(plain, plain.wall, sec).men, plain.wall.men);
  }

  const [shown, hidden] = FK.wallBeatSec.medium;
  assert.ok(shown !== undefined && hidden !== undefined);
  const full = customKick({ ...CUSTOM_KICK_DEFAULT, wallMen: 4, lyer: true, invisibleWall: 'full' });
  const half = customKick({ ...CUSTOM_KICK_DEFAULT, wallMen: 4, invisibleWall: 'half' });
  for (const beat of [0, 1, 7]) {
    const start = beat * (shown + hidden);
    assert.equal(wallAt(full, full.wall, start + shown / 2).men.length, 3);
    assert.deepEqual(wallAt(full, full.wall, start + shown + hidden / 2), { men: [], lyer: false });
    assert.equal(wallAt(half, half.wall, start + shown + hidden / 2).men.length, 2);
  }

  // The same shot at the wall: blocked while it is there, through while gone.
  const man = full.wall.men[1] ?? 0;
  const reach = (GOAL_X - full.spot.x) / (full.wall.x - full.spot.x);
  const atMan = { power: 0.3, targetY: full.spot.y + (man - full.spot.y) * reach, contact: centre };
  const outcomeAt = (at: number) => {
    const play = startPlay(full, { ...atMan, at }, seeded(1));
    while (play.outcome === null) stepPlay(play, STEP);
    return play;
  };
  assert.equal(outcomeAt(0).outcome, 'wall');
  assert.notEqual(outcomeAt(shown).outcome, 'wall');

  // The moving goal: posts, goal line and keeper slide together.
  const moving = customKick({ ...CUSTOM_KICK_DEFAULT, movingGoal: 'medium' });
  const quarter = FK.goalSwaySec.medium / 4;
  assert.ok(Math.abs(goalSway(moving, quarter) - FK.goalSwayPx) < 1e-6);
  assert.ok(Math.abs(goalSway(moving, 3 * quarter) + FK.goalSwayPx) < 1e-6);
  const play = startPlay(moving, { ...strike, at: quarter }, seeded(1));
  assert.ok(Math.abs(play.keeper.y - moving.keeperY - FK.goalSwayPx) < 1e-6);
  // A ball just inside the slid post, outside where the post stands still.
  const lineShot = (at: number) => {
    const shot = startPlay(moving, { ...strike, at }, seeded(1));
    shot.keeper.x = GOAL_X + 10_000;
    shot.wall.men = [];
    const y = GOAL_Y + FK.goalSwayPx + POST_HALF - 30;
    shot.ball = { ...restingBall({ x: GOAL_X - 20, y }), z: 40, vx: 1500 };
    while (shot.outcome === null) stepPlay(shot, STEP);
    return shot.outcome;
  };
  assert.equal(lineShot(quarter), 'goal');
  assert.notEqual(lineShot(3 * quarter), 'goal');
  // The goal stops once the kick is decided.
  const done = startPlay(moving, { ...strike, at: 0.4 }, seeded(2));
  while (done.outcome === null) stepPlay(done, STEP);
  const stopped = done.goalShift;
  for (let i = 0; i < 60; i++) stepPlay(done, STEP);
  assert.equal(done.goalShift, stopped);
});

check('Target: no keeper or wall, and every ring can be hit past its obstacles', () => {
  const config = parseFreeKickChallenge({ mode: 'target', kicker: 'pink', wall: 'blue', lives: 3 });
  assert.ok(typeof config !== 'string', String(config));
  assert.ok(endlessFreeKick(config));
  assert.equal(freeKickRankedMode(config), 'target');
  let wanted = 0;
  let placed = 0;
  let radius = Infinity;
  for (let post = 0; post < 60; post++)
    for (let round = 0; round < 22; round++) {
      const id = `t3_aim_${post}`;
      const kick = challengeKick(config, round, id);
      const { aim, obstacles = [] } = kick;
      assert.ok(aim);
      assert.deepEqual(kick, challengeKick(config, round, id));
      assert.equal(kick.wall.men.length, 0);
      assert.ok(Math.abs(aim.y - GOAL_Y) + aim.radius <= kick.goal.half + 1e-6, `ring in frame ${id} ${round}`);
      assert.ok(aim.z - aim.radius >= -1e-6 && aim.z + aim.radius <= kick.goal.barZ + 1e-6);
      const play = startPlay(kick, aim.strike, seeded(1));
      while (play.outcome === null) stepPlay(play, STEP);
      assert.equal(play.outcome, 'goal', `post ${post} target ${round}: ${play.outcome}`);
      const stage = Math.min(FK.aimObstacles.length - 1, Math.floor(round / FK.aimGoalsPerStage));
      wanted += (FK.aimObstacles[stage] ?? []).reduce((a, b) => a + b, 0);
      placed += obstacles.length;
      if (round < FK.aimGoalsPerStage) assert.equal(obstacles.length, 0);
      else if (stage <= 2) assert.ok(obstacles.every((o) => o.kind === 'mannequin'));
      else if (stage <= 4) assert.ok(obstacles.every((o) => o.kind === 'board'));
      if (post === 0) {
        assert.ok(aim.radius <= radius);
        radius = aim.radius;
      }
    }
  assert.ok(placed > wanted * 0.95, `obstacles placed ${placed}/${wanted}`);
  assert.equal(radius, FK.aimRadius[2]);

  // In the net but outside the ring is a miss; an obstacle stops the ball.
  const kick = challengeKick(config, 0, 't3_aim_0');
  const aim = kick.aim;
  assert.ok(aim);
  const play = startPlay({ ...kick, aim: { ...aim, y: aim.y + (aim.y > GOAL_Y ? -100 : 100) } }, aim.strike, seeded(1));
  while (play.outcome === null) stepPlay(play, STEP);
  assert.equal(play.outcome, 'offtarget');
  const x = (kick.spot.x + GOAL_X) / 2;
  const y = kick.spot.y + ((aim.y - kick.spot.y) * (x - kick.spot.x)) / (GOAL_X - kick.spot.x);
  const blocked = startPlay({ ...kick, obstacles: [{ kind: 'board', x, y, half: 200, bottom: 0, top: 600 }] }, aim.strike, seeded(1));
  while (blocked.outcome === null) stepPlay(blocked, STEP);
  assert.equal(blocked.outcome, 'wall');
  assert.equal(blocked.blockedBy, 'obstacle');

  // Practice's random spot is a Target kick too.
  assert.ok(practiceKick(config, 5, seeded(4)).aim);
  const stats = { mode: 'target', score: freeKickGoalMin * 2, goals: 2, shots: 5, bestStreak: 2, level: challengeRoundLevel('easy'), fastestGoalKmh: 100, elapsedSec: 30, greatSaves: 0, xg: 100 };
  assert.ok(readFreeKickStats(stats, config));
  assert.equal(readFreeKickStats({ ...stats, shots: 4 }, config), null);
});

check('penalty: the shootout alternates and ends when it is decided', () => {
  const at = (goals: number, shots: number, conceded: number, faced: number) =>
    shootout(5, { goals, shots, conceded, faced });
  assert.equal(at(0, 0, 0, 0), 'open');
  assert.equal(penaltyTurn({ goals: 0, shots: 0, conceded: 0, faced: 0 }), 'shoot');
  assert.equal(penaltyTurn({ goals: 0, shots: 1, conceded: 0, faced: 0 }), 'save');
  assert.equal(at(3, 3, 0, 3), 'won'); // two each left, three behind
  assert.equal(at(0, 4, 3, 3), 'lost');
  assert.equal(at(4, 5, 4, 4), 'open');
  assert.equal(at(4, 5, 4, 5), 'open'); // level: sudden death
  assert.equal(at(5, 6, 4, 5), 'open'); // sudden death waits for the pair
  assert.equal(at(5, 6, 4, 6), 'won');
  assert.equal(at(4, 6, 5, 6), 'lost');
  assert.equal(penaltyScore(-1, 3), 0);
  assert.ok(penaltyScore(2, 0) > penaltyScore(1, 9));
});

check('penalty: settings and a finished run are validated', () => {
  const raw = { mode: 'penalty', kicker: 'pink', wall: 'blue', goals: 5, difficulty: 'hard' };
  const config = parseFreeKickChallenge(raw);
  assert.ok(typeof config !== 'string');
  assert.equal(typeof parseFreeKickChallenge({ ...raw, goals: 11 }), 'string');
  const won = {
    mode: 'penalty', goals: 4, shots: 5, conceded: 2, faced: 5, greatSaves: 2,
    score: penaltyScore(2, 2), bestStreak: 3, level: challengeRoundLevel('hard'),
    fastestGoalKmh: 70, elapsedSec: 60, xg: 0,
  };
  assert.ok(readFreeKickStats(won, config));
  for (const bad of [
    { score: penaltyScore(4, 2) },
    { faced: 3 }, // not a possible turn order
    { conceded: 4, score: 0 }, // level: not over
    { greatSaves: 4 },
  ])
    assert.equal(readFreeKickStats({ ...won, ...bad }, config), null);
  assert.ok(readFreeKickStats({ ...won, goals: 1, bestStreak: 1, conceded: 4, greatSaves: 1, score: 0 }, config));
});

check('penalty: swipes, saves and punished early dives', () => {
  const swipe = (dx: number, dy: number) =>
    readDive([{ x: 360, y: 900 }, { x: 360 + dx, y: 900 + dy }]);
  assert.equal(swipe(5, -5), null);
  assert.equal(swipe(0, 200), null);
  assert.equal(swipe(0, -200)?.jump, true);
  assert.deepEqual([swipe(200, 0)?.side, swipe(200, 0)?.high], [-1, false]);
  assert.deepEqual([swipe(-200, -150)?.side, swipe(-200, -150)?.high], [1, true]);
  assert.ok((swipe(-300, 0)?.reach ?? 0) > (swipe(-80, 0)?.reach ?? 0));
  for (const difficulty of DIFFICULTIES) {
    const config = { ...FREE_KICK_CHALLENGE_DEFAULT, mode: 'penalty' as const, difficulty };
    const setup = postKick(config, 0, 'post');
    assert.equal(setup.wall.men.length, 0);
    const kick = botKick(difficulty, setup, challengeRandom('post', 'a'));
    assert.deepEqual(botKick(difficulty, setup, challengeRandom('post', 'a')), kick);
    // The computer's keeper dives at a corner shot it reads.
    const corner = strikeAt(setup, GOAL_Y + 100, 40, 0.5);
    const at = crossing(strikeBall(setup.spot, corner), GOAL_X);
    assert.ok(at && Math.abs(at.y - (GOAL_Y + 100)) < 8 && Math.abs(at.z - 40) < 8);
    assert.equal(botDive(difficulty, setup, corner, () => 0).side, 1);
    // A dive the right way, in time, saves it; standing still does not.
    const result = (dive: ReturnType<typeof botDive> | null) => {
      const play = startPlay(setup, corner, () => 0.5);
      if (dive) play.dive = dive;
      playToEnd(play);
      return play.outcome;
    };
    assert.equal(result(null), 'goal');
    assert.equal(result({ at: 0.05, side: 1, reach: 130, high: false, jump: false }), 'saved');
    assert.equal(result({ at: 0.05, side: -1, reach: 130, high: false, jump: false }), 'goal');
    // Dived far too early toward the ball's side: a sharp taker switches.
    const toward = { at: -1, side: 1 as const, reach: 130, high: false, jump: false };
    const sent = { ...kick, y: GOAL_Y + 80 };
    assert.notEqual(botStrike(setup, sent, toward), sent.strike);
    assert.equal(botStrike(setup, sent, { ...toward, at: -0.1 }), sent.strike);
    // On time, full speed: swiped just before the strike to 0.32 s after.
    for (const release of [-0.15, 0, 0.15, 0.32]) {
      const at = release - FK.penaltySwipeGraceSec;
      assert.ok(at >= -FK.penaltyEarlySec);
      assert.equal(result({ at, side: 1, reach: 130, high: false, jump: false }), 'saved', `${release}`);
    }
    assert.equal(result({ at: 0.6 - FK.penaltySwipeGraceSec, side: 1, reach: 130, high: false, jump: false }), 'goal');
  }
});

check('outcomes: inside the power band a shot clears the wall', () => {
  const rand = seeded(11);
  for (let i = 0; i < 20; i++) {
    const kick = makeKick(levelFor(0), rand);
    const contact = ballContact(0, 0.55);
    const band = powerBand(kick, contact);
    assert.ok(band && band.hi >= band.lo, 'a level 1 kick has a band');
    const mid = kick.wall.men.reduce((s, m) => s + m, 0) / kick.wall.men.length;
    const targetY = Math.max(
      GOAL_Y - POST_HALF + 20,
      Math.min(
        GOAL_Y + POST_HALF - 20,
        kick.spot.y +
          ((mid - kick.spot.y) * (GOAL_X - kick.spot.x)) /
            (kick.wall.x - kick.spot.x)
      )
    );
    const play = playOut(kick, {
      power: (band.lo + band.hi) / 2,
      targetY,
      contact,
    });
    assert.ok(play.overWall, 'went over the wall');
    assert.notEqual(play.outcome, 'wall');
    assert.notEqual(play.outcome, 'over');
  }
});

check('outcomes: every level 1 kick can be scored', () => {
  const rand = seeded(5);
  for (let i = 0; i < 12; i++) {
    const kick = makeKick(levelFor(0), rand);
    let scored = false;
    for (const contact of [centre, ballContact(0, 0.6), ballContact(0.6, 0.35), ballContact(-0.6, 0.35)])
      for (let p = 0.3; p <= 0.8 && !scored; p += 0.05)
        for (let f = -0.85; f <= 0.85 && !scored; f += 0.17)
          scored =
            playOut(kick, { power: p, targetY: GOAL_Y + f * POST_HALF, contact })
              .outcome === 'goal';
    assert.ok(scored, `kick ${i} has a way in`);
  }
});

check('keeper: a shot straight at it is saved', () => {
  const kick = makeKick(levelFor(0), seeded(9));
  // Clear the wall out of the way: only the keeper stands in it.
  const open = { ...kick, wall: { ...kick.wall, men: [] } };
  const play = playOut(open, { power: 0.3, targetY: kick.keeperY, contact: centre });
  assert.equal(play.outcome, 'saved');
  assert.equal(play.saveKind, 'standing');
});

check('scoring: xG x finish x a capped streak; tags are labels only', () => {
  const kick = makeKick(levelFor(0), seeded(13));
  const open = { ...kick, wall: { ...kick.wall, men: [] } };
  const play = startPlay(
    open,
    { power: 0.5, targetY: GOAL_Y, contact: ballContact(0.9, 0) },
    steady
  );
  const base = (FK.pointsPerXg / 0.1) * (FK.finishBase + 0.5);
  assert.deepEqual(scoreGoal(play, 1, 0.1, 0.5), {
    points: Math.round(base),
    tags: ['CURLER'],
  });
  assert.equal(scoreGoal(play, 3, 0.1, 0.5).points, Math.round(base * 1.5));
  assert.equal(
    scoreGoal(play, 99, 0.1, 0.5).points,
    Math.round(base * FK.streakMax)
  );
  // Harder spots and better finishes are worth more.
  assert.ok(goalPoints(0.05, 0.5, 1) > goalPoints(0.2, 0.5, 1));
  assert.ok(goalPoints(0.1, 0.9, 1) > goalPoints(0.1, 0.1, 1));
  assert.equal(goalPoints(0.1, 1, 1), goalPoints(0.1, 0, 1) * 3);
  // Every goal lies within the bounds the server accepts.
  for (const xg of [FK.xgMin, 0.05, FK.xgMax, FK.xgRetryMax])
    for (const xgot of [0, 1])
      for (const streak of [1, 99]) {
        const points = goalPoints(xg, xgot, streak);
        assert.ok(points >= freeKickGoalMin && points <= freeKickGoalMax);
      }
});

check('xG: harder levels give lower spot xG, retries raise it', () => {
  const mean = (goals: number) => {
    const rand = seeded(21);
    let sum = 0;
    for (let i = 0; i < 6; i++) sum += spotXg(makeKick(levelFor(goals), rand));
    return sum / 6;
  };
  const easy = mean(0);
  const hard = mean((FK.maxLevel - 1) * FK.goalsPerLevel);
  assert.ok(easy > hard * 2, `level 1 ${easy} vs top ${hard}`);
  assert.ok(easy >= FK.xgMin && easy <= FK.xgMax);
  // Seeded by the spot: the same spot always shows the same xG.
  const kick = makeKick(levelFor(0), seeded(5));
  assert.equal(spotXg(kick), spotXg(kick));
  assert.equal(retryXg(0.1, 0), 0.1);
  assert.ok(Math.abs(retryXg(0.1, 1) - 0.1 * FK.xgRetryScale) < 1e-9);
  assert.equal(retryXg(0.1, 20), FK.xgRetryMax);
});

check('xGOT: 0 off target, higher for a corner than at the keeper', () => {
  const kick = makeKick(levelFor(0), seeded(9));
  const open = { ...kick, wall: { ...kick.wall, men: [] } };
  const atKeeper = playOut(open, {
    power: 0.3,
    targetY: kick.keeperY,
    contact: centre,
  });
  assert.equal(atKeeper.outcome, 'saved');
  const wide = playOut(open, {
    power: 0.6,
    targetY: GOAL_Y + 2.5 * POST_HALF,
    contact: centre,
  });
  assert.notEqual(wide.outcome, 'goal');
  assert.equal(shotXgot(wide), 0);
  // The best of a sweep of corner shots beats the keeper most of the time.
  let best = 0;
  for (const side of [-1, 1])
    for (const power of [0.5, 0.7, 0.9])
      for (const cx of [-0.8, 0, 0.8]) {
        const play = playOut(open, {
          power,
          targetY: GOAL_Y + side * (POST_HALF - 20),
          contact: ballContact(cx, 0),
        });
        best = Math.max(best, shotXgot(play));
      }
  assert.ok(best > shotXgot(atKeeper) + 0.3, `corner ${best}`);
  assert.ok(best <= 1);
});

// A low drive at the middle of the wall: struck through the middle or
// over the top of the ball (lowAtWall's `top` 0..1).
function lowAtWall(kick: KickSetup, power: number, top = 0.5): Strike {
  const mid = kick.wall.men.reduce((s, m) => s + m, 0) / kick.wall.men.length;
  return {
    power,
    targetY:
      kick.spot.y +
      ((mid - kick.spot.y) * (GOAL_X - kick.spot.x)) /
        (kick.wall.x - kick.spot.x),
    contact: ballContact(0, -top),
  };
}
// Low strikes to try, softest first.
const LOW_TRIES = [0, 0.5, 1].flatMap((top) =>
  Array.from({ length: 13 }, (_, i) => ({ top, power: i * 0.05 }))
);
const always = (v: number) => () => v;

check('wall: a low drive slips under the jumping wall, not a standing one', () => {
  const rand = seeded(21);
  let under = 0;
  for (let i = 0; i < 20; i++) {
    const kick = makeKick(levelFor(0), rand);
    for (const { top, power } of LOW_TRIES) {
      const strike = lowAtWall(kick, power, top);
      // 0.5: the wall jumps (chance 0.85 at level 1), the keeper doesn't guess.
      const jumped = startPlay(kick, strike, steady);
      while (jumped.outcome === null) stepPlay(jumped, STEP);
      if (!jumped.underWall) continue;
      under++;
      assert.notEqual(jumped.outcome, 'wall');
      assert.ok(scoreGoal(jumped, 1).tags.includes('UNDER THE WALL'));
      // 0.99: the wall stays down and blocks the same shot.
      const stood = startPlay(kick, strike, always(0.99));
      assert.equal(stood.wall.jumpAt, Infinity);
      while (stood.outcome === null) stepPlay(stood, STEP);
      assert.equal(stood.outcome, 'wall');
      assert.equal(stood.blockedBy, 'wall');
      break;
    }
  }
  assert.ok(under >= 10, `low drives got under on ${under} of 20 kicks`);
});

check('wall: a man lying behind it stops the low drive', () => {
  const rand = seeded(21);
  let stopped = 0;
  for (let i = 0; i < 20; i++) {
    const base = makeKick(levelFor(0), rand);
    const kick = { ...base, wall: { ...base.wall, lyer: true } };
    for (const { top, power } of LOW_TRIES) {
      const strike = lowAtWall(base, power, top);
      const free = playOut(base, strike);
      if (!free.underWall) continue;
      const play = startPlay(kick, strike, always(0.99));
      assert.equal(play.wall.jumpAt, FK.wallReactSec, 'a wall with a lyer jumps');
      while (play.outcome === null) stepPlay(play, STEP);
      assert.equal(play.outcome, 'wall');
      assert.equal(play.blockedBy, 'lyer');
      assert.equal(play.underWall, false);
      stopped++;
      break;
    }
  }
  assert.ok(stopped >= 10);
});

check('variety: lyers and cheating keepers appear only as levels rise', () => {
  const rand = seeded(31);
  let lyers = 0;
  let cheats = 0;
  for (let i = 0; i < 200; i++) {
    assert.equal(makeKick(levelFor(0), rand).wall.lyer, false);
    const top = makeKick(levelFor(1000), rand);
    if (top.wall.lyer) lyers++;
    if (top.keeperStyle === 'cheat') cheats++;
  }
  assert.ok(lyers > 40 && lyers < 120, `${lyers} lyers in 200 top-level kicks`);
  assert.ok(cheats > 40 && cheats < 110, `${cheats} cheats in 200`);
});

check('keeper: a cheating keeper stands nearer the wall', () => {
  // The same spot: the cheat roll is the last one makeKick makes.
  const rolls = (cheat: boolean) => {
    const base = seeded(41);
    let n = 0;
    return () => (++n === 4 ? (cheat ? 0 : 0.99) : base());
  };
  const line = makeKick(levelFor(0), rolls(false));
  const cheat = makeKick(levelFor(0), rolls(true));
  assert.equal(line.keeperStyle, 'line');
  assert.equal(cheat.keeperStyle, 'cheat');
  assert.deepEqual(cheat.spot, line.spot);
  // Toward the near side (where the wall stands).
  assert.ok((cheat.keeperY - line.keeperY) * cheat.nearSide > 5);
});

check('keeper: a guessing keeper drifts to its corner before reading', () => {
  const kick = makeKick(levelFor(0), seeded(9));
  const open = { ...kick, wall: { ...kick.wall, men: [] } };
  // 0.01: it guesses (chance 0.1 at level 1), choosing the near corner.
  const play = startPlay(open, { power: 0.5, targetY: GOAL_Y, contact: centre }, always(0.01));
  const guess = play.keeper.guessY;
  assert.ok(guess !== null && (guess - GOAL_Y) * kick.nearSide > 0);
  const from = play.keeper.y;
  while (play.t <= FK.keeperGuessSec) stepPlay(play, STEP);
  assert.equal(play.keeper.stepDir, kick.nearSide);
  while (play.t < play.keeper.reactSec - STEP && play.outcome === null)
    stepPlay(play, STEP);
  assert.ok((play.keeper.y - from) * kick.nearSide > 10, 'moved toward the guess');
});

check('keeper: higher levels allow for part of the curl', () => {
  const kick = makeKick(levelFor(0), seeded(9));
  // Start wide of the ball so both reads have room to affect the dive.
  const open = {
    ...kick,
    keeperY: GOAL_Y - POST_HALF * 0.65,
    wall: { ...kick.wall, men: [] },
  };
  // A curler that bends well off its launch line but stays inside the posts.
  const keeperX = GOAL_X - FK.keeperLineOff;
  const strikes = Array.from({ length: 40 }, (_, i) => ({
    power: 0.5,
    targetY: GOAL_Y - POST_HALF + i * 8,
    contact: ballContact(1, 0),
  }));
  const strike = strikes.find((s) => {
    const c = crossing(strikeBall(kick.spot, s), keeperX);
    return c && Math.abs(c.y - GOAL_Y) < POST_HALF - 40 && Math.abs(c.y - s.targetY) > 40;
  });
  assert.ok(strike, 'a curler inside the posts');
  const real = crossing(strikeBall(kick.spot, strike), keeperX);
  assert.ok(real);
  const readAt = (curlRead: number) => {
    const setup = { ...open, level: { ...open.level, keeperCurlRead: curlRead } };
    const play = startPlay(setup, strike, steady);
    while (!play.keeper.read && play.outcome === null) stepPlay(play, STEP);
    return play.keeper.mode === 'dive' ? play.keeper.toY : play.keeper.y;
  };
  const blind = Math.abs(readAt(0) - real.y);
  const reading = Math.abs(readAt(0.6) - real.y);
  assert.ok(reading < blind - 5, `read ${reading} vs blind ${blind}`);
});


check('historical Play receipts remain readable and boards keep two independent bests', () => {
  const result={mode:'play',score:500,goals:2,shots:5,bestStreak:2,level:2,fastestGoalKmh:100,elapsedSec:20};
  assert.ok(readFreeKickStats(result));
  for(const change of [{mode:'practice'},{shots:4},{score:100000},{goals:0},{level:10},{fastestGoalKmh:freeKickMaxKmh+1},{elapsedSec:0},{bestStreak:3}]) assert.equal(readFreeKickStats({...result,...change}),null);
  // Great saves are extra shots that cost no life; xG must fit the shots.
  const xgRun={...result,shots:6,greatSaves:1,xg:60,elapsedSec:30};
  assert.deepEqual(readFreeKickStats(xgRun),{...xgRun});
  assert.equal(readFreeKickStats({...result})?.greatSaves,0,'older runs read as no great saves');
  for(const change of [{greatSaves:0},{xg:1},{xg:600},{score:2*freeKickGoalMax+21}]) assert.equal(readFreeKickStats({...xgRun,...change}),null);
  assert.ok(readFreeKickStats({...xgRun,score:2*freeKickGoalMax+20}));
  assert.equal(readFreeKickStats({...xgRun,score:2*freeKickGoalMin-1}),null);
  const board=rankFreeKicks([{member:'alice',score:400},{member:'alice',score:500},{member:'bob',score:500},{member:'zero',score:0}],'zero');
  assert.equal(board.top[0]?.username,'alice');
  assert.equal(board.top[1]?.username,'bob');
  assert.equal(board.me?.value,0);
});

check('challenge: won on the post goals, lost when the lives run out', () => {
  const config = { ...FREE_KICK_CHALLENGE_DEFAULT, goals: 3, lives: 2 };
  // Plays kicks (true = goal) until the challenge is decided.
  const run = (kicks: boolean[]) => {
    let goals = 0;
    let lives = config.lives;
    for (const goal of kicks) {
      assert.equal(challengeOutcome(goals, lives, config), 'open', 'already decided');
      if (goal) goals++;
      else lives--;
    }
    return challengeOutcome(goals, lives, config);
  };
  assert.equal(run([true, true, true]), 'won');
  assert.equal(run([false, true, true, true]), 'won');
  assert.equal(run([false, false]), 'lost');
  assert.equal(run([true, false, true, false]), 'lost');
  assert.equal(run([true, false, true]), 'open');
});

check('challenge settings: saved on the post, defaults for older posts', () => {
  const saved = { kicker: 'teal', wall: 'black', lives: 1, goals: 20, distanceM: 35, wallGapM: 15, difficulty: 'pro' };
  assert.deepEqual(postFreeKickChallenge({ matchType: 'freekick', freeKick: saved }), saved);
  assert.deepEqual(postFreeKickChallenge({ matchType: 'freekick' }), FREE_KICK_CHALLENGE_DEFAULT);
  assert.deepEqual(postFreeKickChallenge({ freeKick: { ...saved, wallGapM: 16 } }), FREE_KICK_CHALLENGE_DEFAULT);
  assert.equal(typeof parseFreeKickChallenge(FREE_KICK_CHALLENGE_DEFAULT), 'object');
  // Older posts saved the wall's distance from goal: read as the gap it
  // left at the base distance, capped at the furthest choice.
  const { wallGapM: _gap, ...legacy } = saved;
  assert.equal(_gap, 15);
  const old = (fromGoal: number, distanceM: number) =>
    postFreeKickChallenge({ freeKick: { ...legacy, distanceM, wallFromGoalM: fromGoal } }).wallGapM;
  assert.equal(old(14, 25), 11);
  assert.equal(old(6, 35), 15);
  assert.equal(old(16, 25), 9);
  assert.deepEqual(postFreeKickChallenge({ freeKick: { ...legacy, wallFromGoalM: 30 } }), FREE_KICK_CHALLENGE_DEFAULT);
});

check('challenge levels: one fixed level per difficulty, whatever the goal target', () => {
  for (const difficulty of DIFFICULTIES)
    for (const goals of [1, 2, 3, 5, 10, 20]) {
      const config = { ...FREE_KICK_CHALLENGE_DEFAULT, difficulty, goals };
      for (let round = 0; round < goals; round++)
        assert.equal(freeKickRoundLevel(config, round), FK.difficultyLevels[difficulty]);
    }
});

check('challenge kicks: spots around the post distance from new angles, wall at its distance from the ball', () => {
  for (const distanceM of FK.challengeDistanceChoicesM)
    for (const wallGapM of FK.challengeWallGapChoicesM) {
      const config = { ...FREE_KICK_CHALLENGE_DEFAULT, distanceM, wallGapM };
      const angles = new Set<number>();
      for (let round = 0; round < 6; round++) {
        const kick = challengeKick(config, round, 't3_fixed');
        const metres = kick.distance / FK.pxPerMetre;
        assert.ok(metres >= Math.max(FK.challengeNearestM, distanceM - FK.challengeDistanceRangeM) - 1e-9, `${distanceM} m: ${metres}`);
        assert.ok(metres <= Math.min(FK.maxDistance / FK.pxPerMetre, distanceM + FK.challengeDistanceRangeM) + 1e-9, `${distanceM} m: ${metres}`);
        assert.equal(kick.level.level, challengeRoundLevel(config.difficulty));
        // The wall: the post's distance from the ball along the shot line,
        // unless that would put it nearer goal than challengeWallFromGoalM.
        const toGoal = Math.hypot(GOAL_X - kick.spot.x, GOAL_Y - kick.spot.y);
        const gap = ((kick.wall.x - kick.spot.x) / (GOAL_X - kick.spot.x)) * toGoal;
        const expected = Math.max(
          Math.min(wallGapM * FK.pxPerMetre, toGoal - FK.challengeWallFromGoalM * FK.pxPerMetre),
          FK.challengeWallGapM * FK.pxPerMetre
        );
        assert.ok(Math.abs(gap - expected) < 1e-6, `wall gap ${gap} vs ${expected}`);
        angles.add(Math.round(Math.atan2(kick.spot.y - GOAL_Y, GOAL_X - kick.spot.x) * 1000));
      }
      assert.ok(angles.size > 1, 'rounds come from different angles');
    }
});

check('aim: seen at an angle, the far half of the goal line is shorter on screen', () => {
  // The near post twice as close as the far one: the screen midpoint of the
  // line is a third of the way from the near post in the world.
  const a = { sx: 200, sy: 300, y: GOAL_Y - POST_HALF, d: 500 };
  const b = { sx: 500, sy: 300, y: GOAL_Y + POST_HALF, d: 1000 };
  const mid = aimAtGoalLine({ x: 350, y: 800 }, 0, -1, a, b);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid - (GOAL_Y - POST_HALF / 3)) < 1e-6, String(mid));
  // Beyond the far post it still runs out to the wide limit, never back.
  const wide = aimAtGoalLine({ x: 5000, y: 800 }, 0, -1, a, b);
  assert.equal(wide, GOAL_Y + 3 * POST_HALF);
});

check('swipe: a curved path curls the ball along it and still ends where it pointed', () => {
  // Up the screen, bulging to one side by `bulge` px at the middle.
  const arc = (bulge: number) =>
    Array.from({ length: 21 }, (_, i) => ({
      x: 300 + bulge * Math.sin((Math.PI * i) / 20),
      y: 900 - i * 15,
    }));
  assert.equal(swipeBow(arc(0)), 0);
  assert.ok(swipeBow(arc(-60)) < 0 && swipeBow(arc(60)) > 0);
  assert.equal(swipeBow(arc(-60)), -swipeBow(arc(60)), 'both sides read alike');
  const spot = { x: GOAL_X - 620, y: GOAL_Y + 60 };
  const base = { power: 0.7, targetY: GOAL_Y - 40, contact: ballContact(0, 0) };
  assert.equal(curvedStrike(spot, base, 0.01), base, 'a straight swipe is unchanged');
  for (const bulge of [-60, 60]) {
    const strike = curvedStrike(spot, base, swipeBow(arc(bulge)));
    const ball = strikeBall(spot, strike);
    const end = crossing(ball, GOAL_X);
    assert.ok(end && Math.abs(end.y - base.targetY) < 3, `ends at the aim (${end?.y})`);
    // Screen left is world +y: bulging left starts out left and curls right.
    assert.equal(Math.sign(strike.targetY - base.targetY), -Math.sign(bulge));
    assert.equal(Math.sign(ball.spin), Math.sign(bulge));
  }
});

check('challenge records: validate completed wins/losses against the post settings', () => {
  const config = {...FREE_KICK_CHALLENGE_DEFAULT, goals:3, lives:2};
  const win = {mode:'challenge',score:1200,goals:3,shots:4,bestStreak:2,level:challengeRoundLevel(config.difficulty),fastestGoalKmh:100,elapsedSec:30,greatSaves:0,xg:100};
  assert.ok(readFreeKickStats(win,config));
  assert.equal(readFreeKickStats(win),null);
  assert.equal(readFreeKickStats({...win,shots:5},config),null);
  assert.equal(readFreeKickStats({...win,level:10},config),null);
  const loss={...win,goals:1,shots:3,bestStreak:1,score:400,level:challengeRoundLevel(config.difficulty)};
  assert.ok(readFreeKickStats(loss,config));
  assert.equal(readFreeKickStats({...loss,shots:2},config),null);
  assert.equal(readFreeKickStats({...loss,greatSaves:1},config),null);
});

check('Challenge, Infinity and Practice are registered Free Kick entries', () => {
  const entries=JSON.parse(readFileSync('devvit.json','utf8')).post.entrypoints;
  assert.equal(entries.freekick,undefined);
  assert.ok(entries['freekick-challenge']);assert.ok(entries['freekick-practice']);assert.ok(entries['freekick-infinity']);
});

check('practice matches Challenge geometry at a chosen fixed level', () => {
  for (const difficulty of DIFFICULTIES) {
    const config={...FREE_KICK_CHALLENGE_DEFAULT,difficulty,distanceM:20,wallGapM:10};
    const first=challengeRoundLevel(difficulty);
    assert.equal(practiceKick(config,first,seeded(12)).level.level,challengeKick(config,0,'t3_fixed').level.level);
    for (const level of [1,3,10]) {
      const rand=seeded(20);
      for(let i=0;i<10;i++) {
        const kick=practiceKick(config,level,rand);
        assert.equal(kick.level.level,level);
        assert.ok(kick.distance/FK.pxPerMetre>=15 && kick.distance/FK.pxPerMetre<=25);
        const d=Math.hypot(GOAL_X-kick.spot.x,GOAL_Y-kick.spot.y);
        const gap=((kick.wall.x-kick.spot.x)/(GOAL_X-kick.spot.x))*d;
        assert.ok(Math.abs(gap-Math.max(Math.min(10*FK.pxPerMetre,d-FK.challengeWallFromGoalM*FK.pxPerMetre),FK.challengeWallGapM*FK.pxPerMetre))<1e-6);
      }
    }
  }
});

check('fixed post sequence survives replays, scales geometry and caps the whole wall at four', () => {
  for (const difficulty of DIFFICULTIES) for (const goals of [1,2,5,20]) {
    const config={...FREE_KICK_CHALLENGE_DEFAULT,difficulty,goals};
    const sequence=Array.from({length:goals},(_,round)=>challengeKick(config,round,'t3_shared'));
    assert.deepEqual(sequence,Array.from({length:goals},(_,round)=>challengeKick(config,round,'t3_shared')));
    assert.notDeepEqual(sequence,Array.from({length:goals},(_,round)=>challengeKick(config,round,'t3_other')));
    for(let i=0;i<sequence.length;i++) {
      const kick=sequence[i]!;
      const count=kick.wall.men.length+Number(kick.wall.lyer);
      assert.ok(count>=1 && count<=4);
      if(i>0) {
        const before=sequence[i-1]!;
        assert.ok(kick.distance>before.distance);
        const angle=(k:typeof kick)=>Math.abs(Math.atan2(k.spot.y-GOAL_Y,GOAL_X-k.spot.x));
        assert.ok(angle(kick)>angle(before));
        assert.ok(count>=before.wall.men.length+Number(before.wall.lyer));
        assert.ok(kick.level.reactSec<=before.level.reactSec);
      }
    }
  }
  assert.equal(levelFor(0).wallMen,1);
  assert.equal(levelFor(1000).wallMen,4);
  const setup=challengeKick(FREE_KICK_CHALLENGE_DEFAULT,2,'t3_shared');
  const shot={power:0.7,targetY:GOAL_Y,contact:ballContact(0,0)};
  assert.deepEqual(startPlay(setup,shot,challengeRandom('t3_shared','defence:2')),startPlay(setup,shot,challengeRandom('t3_shared','defence:2')));
});

check('Infinity config uses only kits/lives and progresses Easy to Pro without a goal target', () => {
  const config=parseFreeKickChallenge({mode:'infinity',kicker:'pink',wall:'blue',lives:2});
  assert.ok(typeof config!=='string');
  if(typeof config==='string') return;
  assert.equal(config.goals,0);assert.equal(config.difficulty,'easy');
  assert.equal(freeKickRoundLevel(config,0),2);assert.equal(freeKickRoundLevel(config,2),3);
  assert.equal(freeKickRoundLevel(config,100),10);
  assert.equal(challengeOutcome(100,1,config),'open');assert.equal(challengeOutcome(100,0,config),'lost');
  for(let goals=0;goals<30;goals++){
    const kick=challengeKick(config,goals,'t3_inf');
    assert.equal(kick.level.level,freeKickRoundLevel(config,goals));
    assert.ok(kick.wall.men.length+Number(kick.wall.lyer)<=4);
    assert.deepEqual(kick,challengeKick(config,goals,'t3_inf'));
  }
  const stats={mode:'infinity',score:500,goals:2,shots:4,bestStreak:2,level:3,fastestGoalKmh:100,elapsedSec:20,greatSaves:0,xg:100};
  assert.ok(readFreeKickStats(stats,config));
  assert.equal(readFreeKickStats({...stats,shots:3},config),null);
  assert.equal(readFreeKickStats({...stats,level:2},config),null);
  assert.equal(readFreeKickStats({...stats,mode:'challenge'},config),null);
  assert.equal(readFreeKickStats(stats,FREE_KICK_CHALLENGE_DEFAULT),null);
});


check('playground kicks: limits, fixed setup, one-life ranked runs', () => {
  const base = {...CUSTOM_KICK_DEFAULT};
  assert.deepEqual(parseCustomKick(base), base);
  assert.equal(typeof parseCustomKick({...base, distanceM: 14}), 'string');
  assert.equal(typeof parseCustomKick({...base, distanceM: 36}), 'string');
  assert.equal(typeof parseCustomKick({...base, wallMen: 5}), 'string');
  assert.equal(typeof parseCustomKick({...base, wallMen: 2, lyer: true}), 'string');
  assert.equal(typeof parseCustomKick({...base, wallGapM: 8}), 'string');
  assert.equal(typeof parseCustomKick({...base, distanceM: 15, wallGapM: 10}), 'string');
  assert.equal(typeof parseCustomKick({...base, angleDeg: 1.5}), 'string');
  // Every allowed spot is outside the box and every wall stands between ball and goal.
  for (let d = FK.customDistanceM[0]; d <= FK.customDistanceM[1]; d++) {
    const a = customMaxAngle(d);
    assert.ok(a >= 0 && a <= FK.customMaxAngleDeg);
    for (const angleDeg of [-a, 0, a]) {
      for (const wallMen of [1, 4]) {
        const kick = {...base, distanceM: d, angleDeg, wallMen, wallGapM: customMaxWallGap(d), wallShift: FK.customShiftSteps};
        assert.deepEqual(parseCustomKick(kick), kick);
        const setup = customKick(kick);
        assert.ok(GOAL_X - setup.spot.x >= PITCH.boxDepth || Math.abs(setup.spot.y - GOAL_Y) > PITCH.boxHeight / 2);
        assert.ok(setup.wall.x > setup.spot.x && setup.wall.x < GOAL_X);
        assert.equal(setup.wall.men.length + Number(setup.wall.lyer), wallMen);
        assert.deepEqual(setup, customKick(kick));
      }
    }
  }
  const lyer = customKick({...base, wallMen: 4, lyer: true});
  assert.ok(lyer.wall.lyer);
  assert.equal(lyer.wall.men.length, 3);
  // Sliding the wall moves every man by the same steps; right is world -y.
  const plain = customKick(base);
  const right = customKick({...base, wallShift: 2});
  right.wall.men.forEach((y, i) => assert.equal(y, (plain.wall.men[i] ?? 0) - 2 * FK.customShiftPx));
  // The wall jump switch is honoured at the strike.
  const strike = {power: 0.6, contact: ballContact(0, 0), targetY: GOAL_Y};
  for (const jump of [true, false]) {
    const play = startPlay(customKick({...base, jump}), strike, challengeRandom('t3_c', 'defence:0'));
    assert.equal(play.wall.jumpAt === Infinity, !jump);
  }
  const config = parseFreeKickChallenge({mode: 'custom', kicker: 'pink', wall: 'blue', custom: base});
  assert.notEqual(typeof config, 'string');
  if (typeof config === 'string') return;
  assert.equal(config.lives, 1);
  assert.equal(freeKickRoundLevel(config, 0), FK.difficultyLevels.normal);
  assert.equal(freeKickRoundLevel(config, 50), FK.difficultyLevels.normal);
  assert.equal(challengeOutcome(0, 1, config), 'open');
  assert.equal(challengeOutcome(1, 1, config), 'won'); // retaken until scored ...
  assert.equal(challengeOutcome(0, 0, config), 'open'); // ... a miss never ends it
  assert.deepEqual(postKick(config, 7, 't3_c'), customKick(base));
  assert.deepEqual(postFreeKickChallenge({matchType: 'freekick', freeKick: config}), config);
  assert.equal(typeof parseFreeKickChallenge({mode: 'custom', kicker: 'pink', wall: 'blue', custom: {...base, wallMen: 9}}), 'string');
  const stats = {mode: 'custom', score: 500, goals: 1, shots: 1, bestStreak: 1, level: FK.difficultyLevels.normal, fastestGoalKmh: 100, elapsedSec: 20, greatSaves: 0, xg: 30};
  assert.ok(readFreeKickStats(stats, config));
  assert.ok(readFreeKickStats({...stats, shots: 4, xg: 120}, config)); // scored after three misses
  assert.equal(readFreeKickStats({...stats, goals: 0, bestStreak: 0, score: 0, fastestGoalKmh: 0}, config), null); // unscored runs never finish
  assert.equal(readFreeKickStats({...stats, goals: 2, shots: 2, bestStreak: 2}, config), null);
  assert.equal(readFreeKickStats({...stats, level: 3}, config), null);
  assert.equal(readFreeKickStats({...stats, mode: 'infinity'}, config), null);
  assert.equal(readFreeKickStats(stats, FREE_KICK_CHALLENGE_DEFAULT), null);
  // Shared setups need a title and two different kits; drafts may be untitled.
  const setup = {kick: base, kicker: 'pink', wall: 'blue', title: '  Curl   it  '};
  assert.deepEqual(parseCustomSetup(setup), {...setup, title: 'Curl it'});
  assert.equal(typeof parseCustomSetup({...setup, title: ''}), 'string');
  assert.equal(typeof parseCustomSetup({...setup, title: ''}, true), 'object');
  assert.equal(typeof parseCustomSetup({...setup, wall: 'pink'}), 'string');
});

check('keeper: the stance and corner bias follow a shifted wall on both sides', () => {
  const central = makeKick(levelFor(0), steady, {
    angle: 0, distance: 800, wallFromGoal: 500, shift: 300,
  });
  assert.equal(central.keeperY, GOAL_Y);
  assert.equal(central.keeperNearGuess, 0.5);

  for (const side of [-1, 1]) {
    const base = { ...CUSTOM_KICK_DEFAULT, angleDeg: 20 * side, wallMen: 2 };
    const setups = Array.from({ length: FK.customShiftSteps + 1 }, (_, shift) =>
      customKick({ ...base, wallShift: shift * side })
    );
    const usual = setups[0];
    const slid = setups[setups.length - 1];
    assert.ok((usual.keeperY - GOAL_Y) * side < 0);
    assert.ok((slid.keeperY - GOAL_Y) * side > 0);
    assert.ok(usual.keeperNearGuess < 0.5);
    assert.ok(slid.keeperNearGuess > 0.5);
    assert.ok(
      setups.every(
        (setup, i) =>
          i === 0 ||
          Math.abs(setup.keeperY - setups[i - 1].keeperY) < POST_HALF / 2
      )
    );

    // The same seeded guess changes sides as the exposed corner changes.
    const strike = { power: 0.5, targetY: GOAL_Y, contact: centre };
    const rolls = () => {
      const sequence = [0.5, 0.5, 0.5, 0, 0.5];
      return () => sequence.shift() ?? 0.5;
    };
    const first = startPlay(usual, strike, rolls());
    const second = startPlay(slid, strike, rolls());
    assert.ok(first.keeper.guessY !== null && (first.keeper.guessY - GOAL_Y) * side < 0);
    assert.ok(second.keeper.guessY !== null && (second.keeper.guessY - GOAL_Y) * side > 0);
    assert.deepEqual(first, startPlay(usual, strike, rolls()));
  }
});

check('keeper: a screened strike becomes visible beside or above the wall', () => {
  const setup = customKick({
    ...CUSTOM_KICK_DEFAULT, distanceM: 30, angleDeg: 15, wallMen: 3, jump: false,
  });
  for (const { strike, over } of [
    {
      strike: { power: 0.2, targetY: GOAL_Y + 90, contact: ballContact(0.8, 0.1) },
      over: false,
    },
    {
      strike: { power: 0.35, targetY: GOAL_Y - 130, contact: ballContact(0, 1) },
      over: true,
    },
  ]) {
    const play = startPlay(setup, strike, steady);
    const jumping = startPlay(
      { ...setup, level: { ...setup.level, wallJumpChance: 1 } },
      strike,
      steady
    );
    let screened = false;
    let emerged = false;
    while (!play.outcome && play.ball.x < play.wall.x) {
      const before = play.keeper.visibleSec;
      const beforeJump = jumping.keeper.visibleSec;
      stepPlay(play, STEP);
      stepPlay(jumping, STEP);
      if (play.keeper.visibleSec === before) screened = true;
      else if (screened && play.ball.x < play.wall.x) {
        const share = (play.keeper.x - play.wall.x) / (play.keeper.x - play.ball.x);
        const sightZ = FK.keeperEyeHeight + (play.ball.z - FK.keeperEyeHeight) * share;
        assert.equal(sightZ > wallTop(play.wall, play.t), over);
        if (over)
          assert.equal(jumping.keeper.visibleSec, beforeJump, 'the jumping wall still screens the chip');
        assert.ok(!play.keeper.tracking, 'time behind the wall did not count as reaction time');
        emerged = true;
        break;
      }
    }
    assert.ok(emerged, 'keeper saw the ball emerge before it crossed the wall');
  }
});

check('Infinity Pro+: tiers past level 10 push the spot out and sharpen the defence', () => {
  assert.equal(infinityTier(0), 0);
  assert.equal(infinityTier(16), 0); // level 10: plain Pro
  assert.equal(infinityTier(18), 1);
  assert.equal(infinityTier(1000), FK.infinityMaxTier);
  assert.equal(infinitySkill(0), 'EASY');
  assert.equal(infinitySkill(16), 'PRO');
  assert.equal(infinitySkill(18), 'PRO 2');
  assert.equal(infinitySkill(1000), `PRO ${FK.infinityMaxTier + 1}`);
  const config = parseFreeKickChallenge({ mode: 'infinity', kicker: 'pink', wall: 'blue', lives: 3 });
  assert.ok(typeof config !== 'string');
  if (typeof config === 'string') return;
  const pro = challengeKick(config, 16, 't3_inf');
  const top = challengeKick(config, 16 + 2 * FK.infinityMaxTier, 't3_inf');
  assert.ok(top.level.wallJumpChance > pro.level.wallJumpChance);
  assert.ok(top.level.reactSec < pro.level.reactSec);
  assert.ok(top.level.readNoise < pro.level.readNoise);
  // The furthest spot grows to 35 m by the top tier.
  for (let round = 16; round < 60; round++) {
    const kick = challengeKick(config, round, 't3_inf');
    const metres = kick.distance / FK.pxPerMetre;
    const limit = config.distanceM + FK.challengeDistanceRangeM + infinityTier(round) * FK.infinityTierDistanceM;
    assert.ok(metres <= limit + 1e-9 && metres <= 35 + 1e-9, `${round}: ${metres} m`);
    assert.ok(Math.abs(kick.spot.y - GOAL_Y) < PITCH.height / 2, 'spot on the pitch');
  }
  assert.ok(top.distance / FK.pxPerMetre > 34.9);
});

console.log(`\n${passed} checks passed`);
