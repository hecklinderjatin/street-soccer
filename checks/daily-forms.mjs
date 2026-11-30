// Exercise the real Hono form handlers with a local SDK stand-in. No Reddit writes.
import assert from 'node:assert/strict';
import { build } from 'rolldown';

await build({
  input: {
    forms: 'src/server/routes/forms.ts',
    daily: 'src/server/core/daily.ts',
  },
  platform: 'node',
  output: {
    dir: 'node_modules/.cache/daily-forms',
    entryFileNames: '[name].mjs',
    format: 'esm',
  },
  plugins: [
    {
      name: 'local-devvit',
      resolveId(source) {
        if (source === '@devvit/web/server') return '\0local-devvit';
      },
      load(id) {
        if (id !== '\0local-devvit') return;
        return `
        globalThis.formPosts = []; globalThis.formIsModerator = true;
        globalThis.formFlairs = [{id:'flair-match',text:'Match'},{id:'flair-mod',text:'Mod event',modOnly:true}];
        globalThis.formFlairFailure = false;
        globalThis.testBoards = {}; globalThis.testHashes = {};
        export const context = { subredditName: 'test' };
        export const redis = { get: async key => key.startsWith('scorethread:') ? 't1_scores' : undefined, set: async () => {}, del: async () => {}, zAdd: async (key, value) => { (globalThis.testAdded ??= []).push([key, value.member]) }, zRange: async key => globalThis.testBoards[key] ?? [], hGetAll: async key => globalThis.testHashes[key] ?? {} };
        export const reddit = {
          getPostFlairTemplates: async name => {
            if (name !== 'test') throw new Error('Wrong subreddit');
            if (globalThis.formFlairFailure) throw new Error('Flairs unavailable');
            return globalThis.formFlairs;
          },
          getCurrentUser: async () => ({getModPermissionsForSubreddit: async () => globalThis.formIsModerator ? ['all'] : []}),
          getCommentById: async () => ({id:'t1_scores',postId:'t3_new',stickied:true,removed:false}),
          submitCustomPost: async options => { globalThis.formPosts.push(options); return {id:'t3_new'}; },
        };
      `;
      },
    },
  ],
});
const { forms } = await import('../node_modules/.cache/daily-forms/forms.mjs');
const post = async (path, body) => {
  const response = await forms.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
};
const daily = await post('/match-type', { matchType: ['daily'] });
assert.equal(daily.showForm.name, 'dailyModeForm');
assert.deepEqual(
  daily.showForm.form.fields[0].options.map((o) => o.value),
  ['comeback', 'hold-lead', 'survival', 'chaos', 'turndown', 'target']
);
for (const mode of [
  'comeback',
  'hold-lead',
  'survival',
  'chaos',
  'turndown',
  'target',
]) {
  const response = await post('/daily-mode', { dailyMode: [mode] });
  const form = response.showForm;
  assert.equal(form.name, 'challengeForm');
  assert.deepEqual(
    form.form.fields
      .find((f) => f.name === 'flairId')
      .options.map((o) => o.value),
    ['none', 'flair-match', 'flair-mod']
  );
  form.data.flairId = ['flair-match'];
  assert.deepEqual(form.data.dailyMode, [mode]);
  const names = form.form.fields.map((f) => f.name);
  assert.equal(
    names.includes('difficulty'),
    mode !== 'survival' && mode !== 'target'
  );
  assert.equal(
    names.includes('durationSec'),
    mode !== 'survival' && mode !== 'turndown'
  );
  assert.equal(names.includes('survivalGoals'), mode === 'survival');
  assert.equal(names.includes('survivalConceded'), mode === 'survival');
  assert.equal(names.includes('startGoalsFor'), mode === 'hold-lead');
  assert.equal(
    names.includes('startGoalsAgainst'),
    mode === 'comeback' || mode === 'chaos'
  );
  if (mode === 'survival') {
    form.data.survivalGoals = ['7'];
    form.data.survivalConceded = ['4'];
  }
  if (mode === 'chaos') {
    assert.ok(names.includes('chaosEffect') && names.includes('chaosStrength'));
    assert.equal(form.data.chaosStrength, 100);
    assert.deepEqual(form.data.startGoalsAgainst, ['0']);
    form.data.chaosEffect = ['goals'];
    form.data.chaosStrength = 150;
  }
  const created = await post('/challenge-submit', form.data);
  assert.ok(created.navigateTo?.includes('t3_new'), JSON.stringify(created));
  const saved = globalThis.formPosts.at(-1);
  assert.equal(saved.postData.match.dailyMode, mode);
  assert.match(
    saved.textFallback.text,
    /Daily Challenge.*\*\*Play Challenge\*\*/s
  );
  if (mode === 'chaos') {
    assert.equal(saved.postData.match.chaosEffect, 'goals');
    assert.equal(saved.postData.match.chaosStrength, 150);
  }
  assert.equal(saved.runAs, 'USER');
  assert.equal(saved.flairId, 'flair-match');
  assert.equal('flairId' in saved.postData, false);
  if (mode === 'survival') {
    assert.match(saved.textFallback.text, /Score 7 to win\. Concede 4/);
    assert.equal(saved.postData.match.survivalGoals, 7);
    assert.equal(saved.postData.match.survivalConceded, 4);
    assert.equal(saved.postData.match.durationSec, 300);
  }
  assert.ok(saved.userGeneratedContent.text.includes(mode));
}
const chaosForm = await post('/daily-mode', { dailyMode: ['chaos'] });
const invalidChaos = await post('/challenge-submit', {
  ...chaosForm.showForm.data,
  chaosEffect: ['slippery'],
  chaosStrength: 75,
});
assert.ok(invalidChaos.showToast);
assert.equal(invalidChaos.showForm.data.chaosStrength, 75);
const invalid = await post('/challenge-submit', {
  ...(await post('/daily-mode', { dailyMode: ['hold-lead'] })).showForm.data,
  startGoalsFor: ['0'],
});
assert.ok(invalid.showToast);
assert.equal(
  invalid.showForm.form.fields.some((f) => f.name === 'startGoalsFor'),
  true
);
assert.deepEqual(invalid.showForm.data.startGoalsFor, ['0']);
for (const type of ['classic', 'casual', 'freekick']) {
  let response = await post('/match-type', { matchType: [type] });
  if(type === 'freekick') {
    assert.equal(response.showForm.name,'freeKickModeForm');
    response=await post('/freekick-mode',{fkMode:['challenge']});
  }
  assert.equal(response.showForm.name, 'challengeForm');
  assert.equal(
    response.showForm.form.fields.some((f) => f.name === 'dailyMode'),
    false
  );
  const created = await post('/challenge-submit', {
    ...response.showForm.data,
    flairId: ['flair-mod'],
  });
  assert.ok(created.navigateTo);
  const saved = globalThis.formPosts.at(-1);
  assert.equal(saved.flairId, 'flair-mod');
  const playLabel =
    type === 'freekick'
      ? 'Play Challenge'
      : type === 'casual'
        ? 'Play Custom'
        : 'Play Classic';
  assert.ok(saved.textFallback.text.includes(`**${playLabel}**`));
  if (type === 'freekick') {
    assert.equal(
      response.showForm.form.fields.some((f) =>
        ['difficulty', 'homeJersey', 'durationSec', 'dailyMode'].includes(
          f.name
        )
      ),
      false
    );
    assert.equal(globalThis.formPosts.at(-1).postData.matchType, 'freekick');
    assert.equal(globalThis.formPosts.at(-1).postData.match, undefined);
  }
}

const flairForm = (await post('/match-type', { matchType: ['casual'] }))
  .showForm;
const infinityForm=await post('/freekick-mode',{fkMode:['infinity']});
const infinityNames=infinityForm.showForm.form.fields.flatMap(f=>f.type==='group'?f.fields.map(x=>x.name):[f.name]);
for(const name of ['fkKicker','fkWall','fkLives']) assert.ok(infinityNames.includes(name));
for(const name of ['fkGoals','fkDistance','fkWallDistance','fkDifficulty','durationSec']) assert.ok(!infinityNames.includes(name));
assert.ok((await post('/challenge-submit',infinityForm.showForm.data)).navigateTo);
assert.equal(globalThis.formPosts.at(-1).postData.freeKick.mode,'infinity');
assert.equal(globalThis.formPosts.at(-1).postData.freeKick.goals,0);
assert.match(
  globalThis.formPosts.at(-1).textFallback.text,
  /Free Kick Infinity.*score as many free kicks.*Play Infinity/s
);
const shrinkForm = await post('/freekick-mode', { fkMode: ['shrink'] });
const shrinkNames = shrinkForm.showForm.form.fields.flatMap((f) =>
  f.type === 'group' ? f.fields.map((x) => x.name) : [f.name]
);
for (const name of ['fkKicker', 'fkWall', 'fkLives', 'fkDifficulty'])
  assert.ok(shrinkNames.includes(name), name);
for (const name of ['fkGoals', 'fkDistance', 'fkWallDistance', 'durationSec'])
  assert.ok(!shrinkNames.includes(name), name);
assert.ok((await post('/challenge-submit', shrinkForm.showForm.data)).navigateTo);
assert.equal(globalThis.formPosts.at(-1).postData.freeKick.mode, 'shrink');
assert.match(
  globalThis.formPosts.at(-1).textFallback.text,
  /Free Kick Shrink.*gets smaller.*Play Shrink/s
);
// Match type Tournament -> Penalty -> its settings -> a 7-day post.
const tourModes = await post('/match-type', { matchType: ['tournament'] });
assert.equal(tourModes.showForm.name, 'tournamentModeForm');
const tourForm = await post('/tournament-mode', { tournamentMode: ['penalty'] });
const tourFields = tourForm.showForm.form.fields.flatMap((f) =>
  f.type === 'group' ? f.fields : [f]
);
assert.deepEqual(
  tourFields.filter((f) => f.name.startsWith('fk')).map((f) => [f.name, f.label]),
  [['fkKicker', 'Your own shirt'], ['fkWall', "Opponent's shirt"]]
);
assert.ok((await post('/challenge-submit', tourForm.showForm.data)).navigateTo);
const tourPost = globalThis.formPosts.at(-1);
assert.equal(tourPost.postData.matchType, 'tournament');
assert.equal(tourPost.postData.tournament.mode, 'penalty');
const daysLeft = (tourPost.postData.tournament.endsAt - Date.now()) / 86_400_000;
assert.ok(daysLeft > 6.99 && daysLeft <= 7, String(daysLeft));
assert.equal(tourPost.postData.freeKick.mode, 'penalty');
assert.equal(tourPost.postData.freeKick.goals, 3);
assert.match(JSON.stringify(tourPost.textFallback), /Penalty Tournament.*Play Tournament/s);
assert.ok(globalThis.testAdded.some(([key]) => key === 'tour:open'));
assert.ok((await post('/tournament-mode', { tournamentMode: ['chess'] })).showToast);
const penaltyForm = await post('/freekick-mode', { fkMode: ['penalty'] });
const penaltyNames = penaltyForm.showForm.form.fields.flatMap((f) =>
  f.type === 'group' ? f.fields.map((g) => g.name) : [f.name]
);
for (const name of ['fkKicker', 'fkWall', 'fkGoals', 'fkDifficulty'])
  assert.ok(penaltyNames.includes(name), name);
for (const name of ['fkLives', 'fkDistance', 'fkWallDistance', 'homeName'])
  assert.ok(!penaltyNames.includes(name), name);
assert.deepEqual(penaltyForm.showForm.data.fkGoals, ['5']);
assert.ok((await post('/challenge-submit', penaltyForm.showForm.data)).navigateTo);
assert.equal(globalThis.formPosts.at(-1).postData.freeKick.mode, 'penalty');
assert.equal(globalThis.formPosts.at(-1).postData.freeKick.goals, 5);
assert.match(
  JSON.stringify(globalThis.formPosts.at(-1).textFallback),
  /Free Kick Penalty.*sudden death.*Play Penalty/s
);
const targetForm = await post('/freekick-mode', { fkMode: ['target'] });
const targetNames = targetForm.showForm.form.fields.flatMap((f) =>
  f.type === 'group' ? f.fields.map((x) => x.name) : [f.name]
);
for (const name of ['fkKicker', 'fkWall', 'fkLives'])
  assert.ok(targetNames.includes(name), name);
for (const name of ['fkGoals', 'fkDistance', 'fkWallDistance', 'fkDifficulty'])
  assert.ok(!targetNames.includes(name), name);
assert.ok((await post('/challenge-submit', targetForm.showForm.data)).navigateTo);
assert.equal(globalThis.formPosts.at(-1).postData.freeKick.mode, 'target');
assert.match(
  globalThis.formPosts.at(-1).textFallback.text,
  /Free Kick Bullseye.*through the ring.*Play Bullseye/s
);
assert.ok((await post('/freekick-mode',{fkMode:['invalid']})).showToast);
const badInfinity=await post('/challenge-submit',{...infinityForm.showForm.data,fkLives:['0']});
assert.ok(badInfinity.showToast);assert.ok(!badInfinity.showForm.form.fields.some(f=>f.name==='fkGoals'));
const retry = await post('/challenge-submit', {
  ...flairForm.data,
  title: '',
  flairId: ['flair-match'],
});
assert.deepEqual(retry.showForm.data.flairId, ['flair-match']);
for (const value of [
  ['deleted-flair'],
  ['flair-match', 'flair-mod'],
  'flair-match',
]) {
  const count = globalThis.formPosts.length;
  const rejected = await post('/challenge-submit', {
    ...flairForm.data,
    flairId: value,
  });
  assert.ok(rejected.showToast);
  assert.ok(rejected.showForm);
  assert.equal(globalThis.formPosts.length, count);
  assert.deepEqual(rejected.showForm.data.flairId, ['none']);
  assert.equal(rejected.showForm.data.title, flairForm.data.title);
}
for (const value of [undefined, [], ['none']]) {
  assert.ok(
    (await post('/challenge-submit', { ...flairForm.data, flairId: value }))
      .navigateTo
  );
  assert.equal('flairId' in globalThis.formPosts.at(-1), false);
}
globalThis.formFlairs = [];
const emptyFlairs = await post('/match-type', { matchType: ['casual'] });
const emptyField = emptyFlairs.showForm.form.fields.find(
  (f) => f.name === 'flairId'
);
assert.deepEqual(emptyField.options, [{ value: 'none', label: 'No flair' }]);
assert.match(emptyField.helpText, /No post flairs/);
const removed = await post('/challenge-submit', {
  ...flairForm.data,
  flairId: ['flair-match'],
});
assert.match(removed.showToast, /no longer available/);
globalThis.formFlairFailure = true;
const unavailable = await post('/match-type', { matchType: ['casual'] });
assert.match(
  unavailable.showForm.form.fields.find((f) => f.name === 'flairId').helpText,
  /could not be loaded/
);
const failedSelection = await post('/challenge-submit', {
  ...flairForm.data,
  flairId: ['flair-match'],
});
assert.match(failedSelection.showToast, /Could not verify/);
assert.ok(
  (await post('/challenge-submit', unavailable.showForm.data)).navigateTo
);
globalThis.formFlairFailure = false;
console.log(
  'Post flair form checks passed: all modes, selected/no flair, retries, stale/malformed IDs, mod-only templates, empty lists and loading failures'
);
const before = globalThis.formPosts.length;
globalThis.formIsModerator = false;
for (const [path, body] of [
  ['/match-type', { matchType: ['daily'] }],
  ['/daily-mode', { dailyMode: ['survival'] }],
  ['/challenge-submit', daily.showForm.data],
  ['/freekick-mode',{fkMode:['infinity']}],
]) {
  const denied = await post(path, body);
  assert.ok(denied.showToast.includes('Only moderators'));
}
assert.equal(globalThis.formPosts.length, before);
console.log(
  'Daily posting handlers passed: type/template/settings/create, canonical postData, invalid retry, Classic/Casual and moderator checks (mock SDK)'
);

const dailyStore = await import('../node_modules/.cache/daily-forms/daily.mjs');
const day = dailyStore.today(),
  board = dailyStore.boardKey('t3_surv', day),
  hash = dailyStore.statsKey('t3_surv', day);
const base = {
  dailyMode: 'survival',
  difficulty: 'noob',
  goalsFor: 5,
  goalsAgainst: 0,
  shots: 5,
  passes: 3,
  tacklesWon: 1,
  elapsedSec: 90,
};
globalThis.testBoards[board] = [
  { member: 'clean_slow', score: 99999 },
  { member: 'fast', score: 1 },
  { member: 'failed', score: 1e10 },
];
globalThis.testHashes[hash] = {
  clean_slow: JSON.stringify(base),
  fast: JSON.stringify({ ...base, goalsAgainst: 2, elapsedSec: 20 }),
  failed: JSON.stringify({
    ...base,
    goalsFor: 4,
    goalsAgainst: 3,
    elapsedSec: 20,
  }),
};
const canonical = {
  ...globalThis.formPosts.find((p) => p.postData.match.dailyMode === 'survival')
    .postData.match,
  survivalGoals: 5,
  survivalConceded: 3,
};
const times = await dailyStore.dailyLeaders(
  't3_surv',
  'clean_slow',
  25,
  canonical
);
assert.deepEqual(
  times.top.map((row) => row.username),
  ['fast', 'clean_slow']
);
assert.equal(times.me.rank, 2);
console.log(
  'Actual leaderboard reader reorders legacy scores by time and excludes failed rows (mock Redis)'
);
