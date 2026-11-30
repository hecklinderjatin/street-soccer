// Two real tournament clients against the real routes/rules with mock Redis.
// Mouse swipes exercise release submission, automatic saving and local Continue.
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
try {
  await server.listen();
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
    args: ['--mute-audio'],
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
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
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
        const json = await result.json();
        return { status: result.status, json };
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
  }
  const [alice, bob] = pages;
  await alice.getByRole('button', { name: 'Find match', exact: true }).click();
  await bob.getByRole('button', { name: 'Find match', exact: true }).click();
  for (const page of pages) {
    await page.waitForFunction(
      () => window.__game?.scene.getScene('FreeKick')?.stage,
      null,
      { timeout: 30_000 }
    );
  }
  for (const page of pages)
    await page.getByRole('button', { name: 'Ready', exact: true }).click();

  const waitState = (page, predicate) =>
    page.waitForFunction(predicate, null, { timeout: 20_000 });
  const kickGate = (page) => page.locator('.fk-hud-gate[data-kind="shoot"]');
  const shotCount = (name) =>
    requests.filter((r) => r.name === name && r.action === 'shot').length;
  async function shoot(page) {
    await kickGate(page).click();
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
    await page.getByRole('button', { name: 'Continue', exact: true }).waitFor();
  }
  async function awaitReplay(page) {
    await waitState(
      page,
      () => window.__game?.scene.getScene('FreeKick').tourReplay === true
    );
    return page.evaluate(() => {
      const s = window.__game.scene.getScene('FreeKick');
      return {
        strike: s.strike,
        dive: s.replayDive,
        resolved: s.tour.view.last,
      };
    });
  }

  // Continue before the save: no extra shot is submitted; no save Ready tap.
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
  await alice.getByRole('button', { name: 'Continue', exact: true }).click();
  await alice.locator('.fk-hud-gate[data-kind="wait"]').waitFor();
  const first = await awaitReplay(alice); // Bob stays central in this cycle.
  assert.deepEqual(first.strike, first.resolved.strike);
  assert.equal(first.dive, null);
  await kickGate(bob).waitFor();
  assert.ok(dropped && shotCount('alice') >= 2, 'lost acknowledgement retried');
  const firstScore = await alice.evaluate(
    () => window.__game.scene.getScene('FreeKick').tour.view.score
  );
  assert.equal(firstScore.shots, 1, 'retry stored only one shot');

  // The roles are now reversed. Hold Continue until the first player has
  // finished defending, then watch that exact strike and dive together.
  await shoot(bob);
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
  await bob.getByRole('button', { name: 'Continue', exact: true }).click();
  const second = await awaitReplay(bob);
  assert.deepEqual(second.strike, second.resolved.strike);
  assert.ok(second.dive, 'the defender swipe is in the replay');
  assert.deepEqual(second.dive, second.resolved.dive);
  assert.equal(
    shotCount('bob'),
    beforeContinue,
    'Continue never submits another shot'
  );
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
  assert.deepEqual(errors, []);
  console.log(
    'Tournament browser passed: two players, release delivery, automatic keeper, Continue before/after defence, exact shot/dive replay, lost-response retry and alternating roles at portrait/landscape sizes'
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
