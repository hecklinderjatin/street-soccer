// Two real tournament clients against the real routes/rules with mock Redis.
// Real swipes, live presence, the local Shoot button and Classic feedback.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { loadTournament } from './tournament-mock.mjs';

const { state, api, match } = await loadTournament(
  'node_modules/.cache/tournament-browser'
);
const postData = {
  matchType: 'tournament',
  tournament: { mode: 'penalty', endsAt: Date.now() + 86_400_000 },
  freeKick: match.tournamentKickConfig('pink', 'blue'),
};
state.context.postData = postData;
const scratch = await mkdtemp(join(tmpdir(), 'tournament-browser-'));
const sdk = join(scratch, 'client.ts');
await writeFile(
  sdk,
  `
export const context = { postId: 't3_tour', username: new URLSearchParams(location.search).get('player'), subredditName: 'test', postData: ${JSON.stringify(postData)} };
export const showToast = () => {};
export const navigateTo = () => {};
export const requestExpandedMode = () => {};
export const exitExpandedMode = () => {};
export const canRunAsUser = async () => false;
export const showForm = async () => ({ action: 'CANCELED' });
`
);
const server = await createServer({
  configFile: false,
  root: process.cwd() + '/src/client',
  publicDir: process.cwd() + '/public-release',
  resolve: { alias: { '@devvit/web/client': sdk } },
  define: { __JOURNEYS_ENABLED__: 'false' },
  server: {
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [process.cwd(), scratch] },
  },
});
let browser;
const pages = [];
const errors = [];
const wallNow = Date.now;
const clockOrigin = wallNow();
try {
  await server.listen();
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
    args: [
      '--mute-audio',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage',
    ],
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const requests = [];
  // The test SDK has one global username: serialize server calls as they
  // arrive while the two actual browser clients run independently.
  let serving = Promise.resolve();
  let dropped = false;
  for (const [name, viewport] of [
    ['alice', { width: 390, height: 844 }],
    ['bob', { width: 844, height: 390 }],
  ]) {
    const page = await browser.newPage({
      viewport,
      reducedMotion: name === 'alice' ? 'no-preference' : 'reduce',
    });
    // Each page represents a separate foreground phone, rather than two
    // tabs competing for visibility in one headless browser.
    await page.addInitScript(() => {
      Object.defineProperty(document, 'hidden', { get: () => false });
      Object.defineProperty(document, 'visibilityState', {
        get: () => 'visible',
      });
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (!url.pathname.startsWith('/api/tournament/'))
        return route.fulfill({ json: { top: [], me: null, registered: true } });
      const body =
        route.request().method() === 'POST'
          ? route.request().postDataJSON()
          : null;
      const response = serving.then(async () => {
        state.name = name;
        requests.push({ name, ...body });
        // Give two software-rendered pitches time to draw and accept input.
        // The route suite covers the actual deadlines with a controlled clock.
        Date.now = () =>
          clockOrigin + Math.floor((wallNow() - clockOrigin) / 4);
        try {
          const result = await api.request(
            url.pathname.replace('/api/tournament', ''),
            {
              method: route.request().method(),
              ...(body
                ? {
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                  }
                : {}),
            }
          );
          return { status: result.status, json: await result.json() };
        } finally {
          Date.now = wallNow;
        }
      });
      serving = response.then(() => {});
      const result = await response;
      // The shot reached storage, but its first acknowledgement is lost.
      if (name === 'alice' && body?.action === 'shot' && !dropped) {
        dropped = true;
        return route.abort('failed');
      }
      return route.fulfill(result);
    });
    await page.goto(`${base}/freekick-challenge.html?debug&player=${name}`);
    pages.push(page);
    if (name === 'alice') {
      await page
        .getByRole('button', { name: 'Find match', exact: true })
        .click();
      await page
        .locator('.tour-live-count')
        .filter({ hasText: '0 players online' })
        .waitFor();
    }
  }
  const [alice, bob] = pages;
  await alice
    .locator('.tour-live-count')
    .filter({ hasText: '1 player online' })
    .waitFor();
  await alice.screenshot({
    path: 'node_modules/.cache/tournament-live-count.png',
  });
  const waitState = (page, predicate, arg = null) =>
    page.waitForFunction(predicate, arg, { timeout: 45_000 });
  await alice.getByRole('button', { name: 'Practice Bot' }).click();
  await alice.bringToFront();
  await waitState(alice, () => {
    const s = window.__game?.scene.getScene('FreeKick');
    return s?.setup.penalty && s.phase === 'aim' && !s.introPending;
  });
  await alice
    .locator('.fk-hud-caption')
    .filter({ hasText: 'Practice Bot' })
    .waitFor();
  const botPitch = await alice.locator('canvas').boundingBox();
  assert.ok(botPitch);
  await alice.mouse.move(
    botPitch.x + botPitch.width * 0.58,
    botPitch.y + botPitch.height * 0.68
  );
  await alice.mouse.down();
  await alice.mouse.move(
    botPitch.x + botPitch.width * 0.62,
    botPitch.y + botPitch.height * 0.37,
    { steps: 8 }
  );
  await alice.mouse.up();
  await waitState(
    alice,
    () => window.__game.scene.getScene('FreeKick').shots === 1
  );
  assert.equal(
    await alice.evaluate(() => {
      window.__botGame = window.__game;
      const s = window.__game.scene.getScene('FreeKick');
      return !s.ranked && s.shots === 1 && s.tour === null;
    }),
    true,
    'the bot plays a full unranked penalty shootout with no TournamentLink'
  );
  await alice.waitForRequest(
    (request) =>
      request.url().endsWith('/tournament/sync') &&
      request.postDataJSON()?.action === 'find'
  );
  assert.equal(
    requests.filter((r) => ['shot', 'dive', 'ready'].includes(r.action)).length,
    0
  );

  await bob.bringToFront();
  await bob.getByRole('button', { name: 'Find match', exact: true }).click();
  const prompt = alice.getByRole('dialog', { name: 'Match found' });
  await prompt.waitFor();
  assert.match(await prompt.innerText(), /u\/bob/i);
  await waitState(alice, () => {
    const s = window.__game?.scene.getScene('FreeKick');
    return window.__game !== window.__botGame && s?.tour?.loaded;
  });
  assert.equal(await alice.locator('canvas').count(), 1);
  assert.equal(await alice.locator('.fk-hud').count(), 1);
  assert.equal(
    await alice.evaluate(() => window.__botGame.canvas.isConnected),
    false
  );
  for (const page of pages) {
    await page.waitForFunction(
      () => window.__game?.scene.getScene('FreeKick')?.stage,
      null,
      { timeout: 30_000 }
    );
  }
  await prompt.getByRole('button', { name: 'Ready', exact: true }).click();
  await waitState(alice, () => {
    const v = window.__game?.scene.getScene('FreeKick')?.tour?.view;
    return v?.status === 'ready' && v.youReady && !v.theyReady;
  });
  await bob.bringToFront();
  const [readyResponse] = await Promise.all([
    bob.waitForResponse(
      (r) =>
        r.url().endsWith('/tournament/sync') &&
        r.request().postDataJSON()?.action === 'ready'
    ),
    bob.getByRole('button', { name: 'Ready', exact: true }).click(),
  ]);
  assert.equal((await readyResponse.json()).match.status, 'shoot');
  await alice.bringToFront();
  await prompt.waitFor({ state: 'hidden' });
  await waitState(
    alice,
    () => window.__game?.scene.getScene('FreeKick')?.infoButton.visible
  );
  const infoPoint = await alice.evaluate(() => {
    const s = window.__game.scene.getScene('FreeKick');
    const rect = s.game.canvas.getBoundingClientRect();
    return {
      x: rect.x + (rect.width * s.infoButton.x) / s.scale.width,
      y: rect.y + (rect.height * s.infoButton.y) / s.scale.height,
    };
  });
  await alice.mouse.click(infoPoint.x, infoPoint.y);
  const details = alice.getByRole('dialog', { name: 'Match details' });
  await details.waitFor();
  assert.match(await details.innerText(), /turn timer keeps running/i);
  const seconds = await alice.evaluate(
    () => window.__game.scene.getScene('FreeKick').tour.view.secondsLeft
  );
  await details.getByRole('button', { name: 'How to play' }).click();
  const guide = alice.getByRole('dialog', { name: 'How to play' });
  assert.match(await guide.innerText(), /save a penalty/i);
  assert.match(await guide.innerText(), /tap Shoot to watch/i);
  await waitState(
    alice,
    (seconds) =>
      window.__game.scene.getScene('FreeKick').tour.view.secondsLeft < seconds,
    seconds
  );
  await guide.getByRole('button', { name: 'Back to match' }).click();
  console.log('Practice Bot, Ready handoff and live tournament guide passed.');

  const kickGate = (page) => page.locator('.fk-hud-gate[data-kind="shoot"]');
  const shotCount = (name) =>
    requests.filter((r) => r.name === name && r.action === 'shot').length;
  async function checkLabels(page, expected) {
    const layout = await page.evaluate(() => {
      const visible = (element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== 'hidden';
      const rect = (element) => {
        const r = element.getBoundingClientRect();
        return {
          text: element.textContent,
          x: r.x,
          y: r.y,
          right: r.right,
          bottom: r.bottom,
        };
      };
      return {
        width: innerWidth,
        height: innerHeight,
        labels: [
          ...document.querySelectorAll(
            '.fk-hud-rolecard, .fk-hud-kick, .fk-hud-gate-card'
          ),
        ]
          .filter(visible)
          .map(rect),
        scores: [...document.querySelectorAll('.fk-hud-score')]
          .filter(visible)
          .map(rect),
      };
    });
    assert.equal(layout.labels.length, expected, JSON.stringify(layout));
    for (const label of layout.labels) {
      assert.ok(
        label.x >= 0 &&
          label.right <= layout.width &&
          label.y >= 0 &&
          label.bottom <= layout.height,
        `label fits viewport: ${JSON.stringify(label)}`
      );
      for (const score of layout.scores)
        assert.ok(
          label.right <= score.x ||
            label.x >= score.right ||
            label.bottom <= score.y ||
            label.y >= score.bottom,
          `label doesn't overlap score: ${JSON.stringify(layout)}`
        );
    }
  }
  async function shoot(page) {
    await page.bringToFront();
    await kickGate(page).waitFor();
    await checkLabels(page, 1);
    await page.screenshot({
      path: `node_modules/.cache/tournament-labels-ready-${page === alice ? 'portrait' : 'landscape'}.png`,
    });
    if (page === alice) {
      await page.setViewportSize({ width: 320, height: 480 });
      await checkLabels(page, 1);
      await page.screenshot({
        path: 'node_modules/.cache/tournament-labels-narrow.png',
      });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await kickGate(page).click();
    await page.locator('.fk-hud-rolecard').waitFor();
    await page.locator('.fk-hud-side').waitFor();
    await checkLabels(page, 1);
    const switchPosition = await page.locator('.fk-hud-side').boundingBox();
    assert.ok(switchPosition);
    const points = await page.evaluate(() => {
      const scene = window.__game.scene.getScene('FreeKick');
      const box = scene.game.canvas.getBoundingClientRect();
      const { width, height } = scene.scale;
      // The clear court above the controls accepts shooting swipes.
      const point = (x, y) => ({
        x: box.x + (x * box.width) / width,
        y: box.y + (y * box.height) / height,
      });
      return [
        point(width * 0.58, height * 0.63),
        point(width * 0.64, height * 0.35),
      ];
    });
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    await page.mouse.move(points[1].x, points[1].y, { steps: 10 });
    await page.mouse.up();
    const button = page.getByRole('button', { name: 'Shoot', exact: true });
    await button.waitFor();
    await checkLabels(page, 0);
    const position = await button.boundingBox();
    assert.ok(
      position && position.y + position.height <= switchPosition.y + 2,
      'Shoot is above the usual Change side position'
    );
    assert.equal(
      await page.getByRole('button').count(),
      1,
      'only Shoot remains'
    );
    const animation = await button.evaluate(
      (element) => getComputedStyle(element).animationName
    );
    assert.equal(animation, page === alice ? 'fk-shoot-pulse' : 'none');
    assert.equal(
      await page.evaluate(
        () => window.__game.scene.getScene('FreeKick').soundButton.visible
      ),
      false
    );
    await page.screenshot({
      path: `node_modules/.cache/tournament-shoot-${page === alice ? 'portrait' : 'landscape'}.png`,
    });
  }
  async function awaitReplay(page) {
    await page.bringToFront();
    await waitState(
      page,
      () => window.__game?.scene.getScene('FreeKick').tourReplay === true
    );
    await page.locator('.fk-hud-gate[data-kind="replay"]').waitFor();
    await checkLabels(page, 1);
    await page.screenshot({
      path: `node_modules/.cache/tournament-labels-replay-${page === alice ? 'portrait' : 'landscape'}.png`,
    });
    return page.evaluate(() => {
      const s = window.__game.scene.getScene('FreeKick');
      return {
        // The animation adds its local clock as `at` after run-up. Compare
        // the actual shot inputs regardless of when the screenshot ends.
        strike: {
          power: s.strike.power,
          targetY: s.strike.targetY,
          contact: s.strike.contact,
        },
        dive: s.replayDive,
        resolved: s.tour.view.last,
      };
    });
  }
  async function tapShoot(page) {
    // The requested pulse continuously changes the button's bounds, so
    // use a real mouse click at its center without waiting for it to stop.
    const box = await page
      .getByRole('button', { name: 'Shoot', exact: true })
      .boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }

  // Shoot before the save: no extra shot is submitted; no save Ready tap.
  await shoot(alice);
  await waitState(
    bob,
    () => window.__game?.scene.getScene('FreeKick').saving === true
  );
  assert.equal(
    shotCount('bob'),
    0,
    'the keeper receives the first shot before shooting'
  );
  assert.equal(await bob.locator('.fk-hud-gate[data-kind="save"]').count(), 0);
  await checkLabels(bob, 1);
  await tapShoot(alice);
  await alice.locator('.fk-hud-gate[data-kind="wait"]').waitFor();
  await checkLabels(alice, 1);
  // Match the foreground a real phone has while it animates its own kick.
  await bob.bringToFront();
  await waitState(bob, () => {
    const s = window.__game.scene.getScene('FreeKick');
    return s.play?.outcome || s.phase === 'wait';
  });
  const first = await awaitReplay(alice); // Bob stays central in this cycle.
  assert.deepEqual(first.strike, first.resolved.strike);
  assert.equal(first.dive, null);
  await waitState(
    alice,
    () =>
      window.__game.scene.getScene('FreeKick').penaltyCelebration.root.visible
  );
  await alice.locator('.fk-hud-gate').waitFor({ state: 'hidden' });
  await alice.locator('.fk-hud-rolecard').waitFor({ state: 'hidden' });
  await checkLabels(alice, 0);
  const actualFeedback = await alice.evaluate(() => {
    const s = window.__game.scene.getScene('FreeKick');
    return {
      headline: s.penaltyCelebration.headline,
      outcome: s.play.outcome,
      x: s.penaltyCelebration.root.x,
      y: s.penaltyCelebration.root.y,
      cx: s.scale.width / 2,
      cy: s.scale.height / 2,
    };
  });
  assert.equal(actualFeedback.x, actualFeedback.cx);
  assert.equal(actualFeedback.y, actualFeedback.cy);
  assert.match(
    actualFeedback.headline,
    actualFeedback.outcome === 'goal'
      ? /^GO+AL!$/
      : actualFeedback.outcome === 'saved'
        ? /^SAVED+!$/
        : /^MISSED!$/
  );
  await alice.screenshot({
    path: 'node_modules/.cache/tournament-result-center.png',
  });
  await waitState(
    alice,
    () => window.__game.scene.getScene('FreeKick').tourPending === null
  );
  await bob.bringToFront();
  await kickGate(bob).waitFor();
  assert.ok(dropped && shotCount('alice') >= 2, 'lost acknowledgement retried');
  const firstScore = await alice.evaluate(
    () => window.__game.scene.getScene('FreeKick').tour.view.score
  );
  assert.equal(firstScore.shots, 1, 'retry stored only one shot');

  // The roles are now reversed. Hold Shoot until the first player has
  // finished defending, then watch that exact strike and dive together.
  await shoot(bob);
  await alice.bringToFront();
  await waitState(
    alice,
    () => window.__game?.scene.getScene('FreeKick').saving === true
  );
  await waitState(alice, () => {
    const s = window.__game?.scene.getScene('FreeKick');
    return s?.phase === 'flight' && s.play?.outcome === null;
  });
  const divePoints = await alice.evaluate(() => {
    const box = window.__game.canvas.getBoundingClientRect();
    return [
      { x: box.x + box.width * 0.5, y: box.y + box.height * 0.55 },
      { x: box.x + box.width * 0.85, y: box.y + box.height * 0.5 },
    ];
  });
  await alice.mouse.move(divePoints[0].x, divePoints[0].y);
  await alice.mouse.down();
  await alice.mouse.move(divePoints[1].x, divePoints[1].y, { steps: 3 });
  await alice.mouse.up();
  await waitState(
    bob,
    () => window.__game?.scene.getScene('FreeKick').tour.view.last?.round === 0
  );
  await waitState(
    alice,
    () => window.__game?.scene.getScene('FreeKick').phase === 'wait'
  );
  assert.equal(
    await bob.evaluate(
      () => window.__game.scene.getScene('FreeKick').tourReplay
    ),
    false
  );
  const beforeContinue = shotCount('bob');
  await tapShoot(bob);
  const second = await awaitReplay(bob);
  assert.deepEqual(second.strike, second.resolved.strike);
  assert.ok(second.dive, 'the defender swipe is in the replay');
  assert.deepEqual(second.dive, second.resolved.dive);
  assert.equal(
    shotCount('bob'),
    beforeContinue,
    'Shoot never submits another shot'
  );
  await waitState(
    bob,
    () => window.__game.scene.getScene('FreeKick').tourPending === null
  );
  await alice.bringToFront();
  await kickGate(alice).waitFor();
  const scores = await Promise.all(
    pages.map((page) =>
      page.evaluate(
        () => window.__game.scene.getScene('FreeKick').tour.view.score
      )
    )
  );
  assert.deepEqual(
    [scores[0].shots, scores[0].faced, scores[1].shots, scores[1].faced],
    [1, 1, 1, 1]
  );
  // Exercise all three headline variants on the actual shared Classic
  // component at each live game's size, without changing match outcomes.
  for (const page of pages) {
    const feedback = await page.evaluate(() => {
      const s = window.__game.scene.getScene('FreeKick');
      const teams = {
        home: { name: 'You', jersey: 'pink', formation: '2-1-1' },
        away: { name: 'Them', jersey: 'blue', formation: '2-1-1' },
      };
      return ['goal', 'saved', 'missed'].map((result) => {
        s.penaltyCelebration.update(
          {
            active: true,
            age: 0.8,
            team: null,
            tag: '',
            kmh: 0,
            personalBest: false,
            result,
          },
          teams
        );
        return {
          result,
          text: s.penaltyCelebration.headline,
          x: s.penaltyCelebration.root.x,
          y: s.penaltyCelebration.root.y,
          cx: s.scale.width / 2,
          cy: s.scale.height / 2,
        };
      });
    });
    assert.deepEqual(
      feedback.map((f) => f.text),
      ['GOOOOAL!', 'SAVEDDDD!', 'MISSED!']
    );
    for (const f of feedback) {
      assert.equal(f.x, f.cx);
      assert.equal(f.y, f.cy);
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    'Tournament browser passed: one non-overlapping label across Ready/aim/save/wait/replay, no top labels over results, narrow/portrait/landscape fit, other-player count 0→1, Shoot-only pulse, immediate delivery, retries, alternating roles and centered Classic goal/save/miss headlines'
  );
} catch (error) {
  for (const page of pages) {
    console.error(
      await page
        .evaluate(() => ({
          url: location.href,
          text: document.body.innerText,
          phase: window.__game?.scene.getScene('FreeKick')?.phase,
          view: window.__game?.scene.getScene('FreeKick')?.tour?.view,
        }))
        .catch(() => 'Page closed')
    );
  }
  console.error({ errors });
  throw error;
} finally {
  await browser?.close();
  await server.close();
  await rm(scratch, { recursive: true, force: true });
}
