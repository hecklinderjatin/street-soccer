// Run against npm start. Reddit host and API responses are mocked.
import assert from 'node:assert/strict';
import { chromium, errors as playwrightErrors } from 'playwright';

const base = process.env.BASE ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : {}),
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});

const config = {
  difficulty: 'easy',
  dailyMode: 'comeback',
  durationSec: 60,
  locked: true,
  startGoalsAgainst: 2,
  home: { name: 'R', jersey: 'purple', formation: '2-1-1' },
  away: { name: 'Y', jersey: 'red', formation: '2-1-1' },
};

try {
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((match) => {
      window.devvit = {
        context: {
          postId: 't3_touch',
          username: 'touch_player',
          postData: { matchType: 'daily', match },
        },
        entrypoints: { game: location.origin + '/index.html' },
        webViewMode: 2,
      };
    }, config);
    await page.route('**/api/**', (route) => {
      if (new URL(route.request().url()).pathname.startsWith('/api/games')) {
        return route.fulfill({ json: { registered: true, gamesPlayed: 1 } });
      }
      return route.fulfill({ json: { day: '2026-11-30', top: [], me: null } });
    });

    await page.goto(new URL('index.html?debug', base).href);
    const details = page.getByRole('dialog', { name: 'Match details' });
    await details.getByRole('button', { name: 'Start game' }).tap();
    const hud = page.locator('.touch-match-hud');
    const prompt = hud.getByText('Pass to start', { exact: true });
    await prompt.waitFor();
    assert.equal(await hud.locator('time').textContent(), '1:00');
    assert.match(
      await hud.locator('.touch-match-scoreboard').getAttribute('aria-label'),
      /0 – 2/
    );

    const tactics = hud.getByRole('group', { name: 'Tactics' });
    // A slide bar left of the sound button: Defend, Normal, Attack from
    // left to right, the thumb naming the active tactic.
    // Layout offsets, not screen boxes: the portrait game box is rotated.
    const stops = await tactics.getByRole('button').evaluateAll((buttons) =>
      buttons.map((button) => ({
        label: button.getAttribute('aria-label'),
        x: button.offsetLeft,
      }))
    );
    assert.deepEqual(
      stops.map(({ label }) => label),
      ['Defend', 'Normal', 'Attack']
    );
    assert.ok(stops.every(({ x }, i) => i === 0 || x > stops[i - 1].x));
    assert.ok(
      await tactics.evaluate((bar) => {
        const icons = bar.nextElementSibling;
        return (
          icons instanceof HTMLElement &&
          icons.contains(document.querySelector('[data-action="sound"]')) &&
          bar.offsetLeft + bar.offsetWidth <= icons.offsetLeft
        );
      }),
      'the slide bar sits left of the sound button'
    );
    const thumb = tactics.locator('.touch-tactics-thumb');
    assert.equal(await thumb.textContent(), 'Normal');
    await tactics.getByRole('button', { name: 'Attack' }).tap();
    await page.waitForFunction(
      () => window.__game.scene.getScene('Match').homeBrain.tactic === 'attack'
    );
    assert.equal(
      await tactics
        .getByRole('button', { name: 'Attack' })
        .getAttribute('aria-pressed'),
      'true'
    );
    assert.equal(await thumb.textContent(), 'Attack');

    const info = hud.getByRole('button', { name: 'Touch controls' });
    assert.equal(await info.textContent(), 'i');
    await info.tap();
    const guide = page.getByRole('dialog', { name: 'Touch controls' });
    await guide.waitFor();
    await page.waitForFunction(() => window.__game.scene.isPaused('Match'));
    await guide
      .getByText('↑ Chip · ↓ Power · ← → Curl', { exact: true })
      .waitFor();
    await guide.getByRole('button', { name: 'Close' }).tap();
    await prompt.waitFor();
    assert.equal(await hud.locator('time').textContent(), '1:00');
    await info.tap();
    await guide.getByRole('button', { name: 'Match details' }).tap();
    await details.getByRole('button', { name: 'Resume' }).tap();
    await prompt.waitFor();

    // Use real touch events in the canvas. The portrait game box is rotated 90°.
    const canvas = await page.locator('#game canvas').boundingBox();
    assert.ok(canvas);
    const point = (x, y) =>
      viewport.height > viewport.width
        ? {
            x: canvas.x + canvas.width * (1 - y / 720),
            y: canvas.y + (canvas.height * x) / 1280,
          }
        : {
            x: canvas.x + (canvas.width * x) / 1280,
            y: canvas.y + (canvas.height * y) / 720,
          };
    const positionsInGame = await page.evaluate(() =>
      window.__game.scene
        .getScene('Hud')
        .actionButtons.buttons.map(({ x, y, action, accent }) => ({
          x,
          y,
          action,
          accent,
        }))
    );
    const [pass, shoot] = positionsInGame;
    assert.equal(pass.action, 'PASS');
    assert.equal(pass.accent, 0xf5b82e);
    assert.equal(shoot.action, 'SHOOT');
    const pointer = await context.newCDPSession(page);
    const touch = (type, touchPoints) =>
      pointer.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [
      { ...point(164, 575), id: 1 },
      { ...point(shoot.x, shoot.y), id: 2 },
    ]);
    await touch('touchMove', [
      { ...point(235, 575), id: 1 },
      { ...point(shoot.x, shoot.y - 65), id: 2 },
    ]);
    await page.waitForFunction(() => {
      const controls = window.__game.scene.getScene('Match').controls;
      return (
        controls.touchStick?.x > 0.9 &&
        controls.isHeld(2) &&
        controls.swipeFor(2).y < -0.1
      );
    });

    // A third finger changes tactics while the stick and Shoot are held:
    // phones send no click for it, and the stick must not let go.
    const defend = await tactics
      .getByRole('button', { name: 'Defend' })
      .boundingBox();
    assert.ok(defend);
    const held = [
      { ...point(235, 575), id: 1 },
      { ...point(shoot.x, shoot.y - 65), id: 2 },
    ];
    await touch('touchStart', [
      ...held,
      {
        x: defend.x + defend.width / 2,
        y: defend.y + defend.height / 2,
        id: 3,
      },
    ]);
    await touch('touchMove', held);
    await page.waitForFunction(
      () => window.__game.scene.getScene('Match').homeBrain.tactic === 'defend'
    );
    assert.ok(
      await page.evaluate(() => {
        const controls = window.__game.scene.getScene('Match').controls;
        return controls.touchStick?.x > 0.9 && controls.isHeld(2);
      }),
      'stick and Shoot stay held through a tactics tap'
    );

    // Pause clears both active fingers and keeps the current score and clock.
    await page.keyboard.press('Escape');
    const pause = page.getByRole('dialog', { name: 'Paused', exact: true });
    await pause.waitFor();
    await page.waitForFunction(() => {
      const game = window.__game;
      const hud = game.scene.getScene('Hud');
      const controls = game.scene.getScene('Match').controls;
      return (
        game.scene.isPaused('Match') &&
        !hud.cameras.main.visible &&
        !controls.touchStick &&
        !controls.isHeld(2)
      );
    });
    await touch('touchEnd', []);
    assert.equal(await prompt.isVisible(), false);
    assert.equal(
      await hud.getByRole('button', { name: 'Pause match' }).isVisible(),
      false
    );
    assert.equal(
      await pause.getByRole('button', { name: 'Key bindings' }).count(),
      0
    );
    if (process.env.TOUCH_HUD_SCREENSHOTS)
      await page.screenshot({
        path:
          process.env.TOUCH_HUD_SCREENSHOTS +
          '-pause-' +
          viewport.width +
          '.png',
      });

    await pause.getByRole('button', { name: 'Resume', exact: true }).tap();
    await page.waitForFunction(() => window.__game.scene.isActive('Match'));
    await prompt.waitFor();
    if (process.env.TOUCH_HUD_SCREENSHOTS)
      await page.screenshot({
        path:
          process.env.TOUCH_HUD_SCREENSHOTS +
          '-kickoff-' +
          viewport.width +
          '.png',
      });
    let accepted = false;
    // A software-rendered frame can exceed the game's 150 ms input buffer.
    for (let attempt = 0; attempt < 4 && !accepted; attempt++) {
      await touch('touchStart', [{ ...point(pass.x, pass.y), id: 1 }]);
      try {
        await page.waitForFunction(
          () => window.__game.scene.getScene('Match').passChargeSince !== null,
          null,
          { timeout: 900 }
        );
        accepted = true;
      } catch (error) {
        if (!(error instanceof playwrightErrors.TimeoutError)) throw error;
      } finally {
        await touch('touchEnd', []);
      }
    }
    assert.ok(accepted, 'kickoff accepted the canvas Pass input');
    await prompt.waitFor({ state: 'hidden' });
    await page.waitForFunction(
      () => window.__game.scene.getScene('Match').flow.clockRunning
    );

    await hud.getByRole('button', { name: 'Pause match' }).tap();
    await pause.getByRole('button', { name: 'Restart', exact: true }).tap();
    await page.waitForFunction(() => {
      const game = window.__game;
      return (
        game.scene.isActive('Match') &&
        game.scene.getScene('Match').ready &&
        game.scene.getScene('Match').rematch
      );
    });
    await prompt.waitFor();
    assert.equal(await hud.locator('time').textContent(), '1:00');
    await hud.getByRole('button', { name: 'Pause match' }).tap();
    await pause.getByRole('button', { name: 'Quit match' }).tap();
    await page.waitForFunction(() => window.__game.scene.isActive('Menu'));
    await hud.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      `Touch HUD ${viewport.width}×${viewport.height}: tactics, guide, simultaneous swipe and stick, kickoff, resume, restart and quit passed`
    );
  }
} finally {
  await browser.close();
}
