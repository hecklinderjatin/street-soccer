// Real Free Kick renderer/UI served directly from source; Reddit/Redis APIs mocked.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const scratch = await mkdtemp(join(tmpdir(), 'fk-flow-'));
const sdk = join(scratch, 'client.ts');
const mode = process.env.FK_UI_MODE ?? 'challenge';
const postData =
  mode === 'custom'
    ? {
        matchType: 'freekick',
        freeKick: {
          mode: 'custom',
          kicker: 'pink',
          wall: 'blue',
          custom: {
            distanceM: 15,
            angleDeg: 0,
            wallGapM: 9,
            wallShift: 0,
            wallMen: 2,
            jump: true,
            lyer: false,
            difficulty: 'pro',
          },
        },
      }
    : mode === 'infinity'
      ? {
          matchType: 'freekick',
          freeKick: {
            mode: 'infinity',
            kicker: 'pink',
            wall: 'blue',
            lives: 3,
          },
        }
      : { matchType: 'freekick' };
await writeFile(
  sdk,
  `export const context={postId:'t3_fk',username:'tester',userId:'t2_tester',subredditId:'t5_test',subredditName:'street_soccer_dev',postData:${JSON.stringify(postData)}};
export const canRunAsUser=async e=>{if(!e.isTrusted)throw Error('Consent requires a native click');return window.__allow!==false;};
export const requestExpandedMode=(event,entry)=>{if(!event.isTrusted||event.type!=='click')throw Error('Practice requires native click');window.__expandedEntry=entry;};
export const exitExpandedMode=event=>{if(!event.isTrusted||event.type!=='click')throw Error('Quit requires native click');window.__exited=true;};
export const showForm=async form=>{(window.__forms??=[]).push(form);return {action:window.__cancel?'CANCELED':'SUBMITTED',values:{comment:'Great run',includeStats:true}};};
export const showToast=value=>{window.__toast=value;};
export const navigateTo=url=>{window.__openedUrl=url;};`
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
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
    args: [
      '--no-sandbox',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage',
      '--mute-audio',
    ],
  });
  const address = server.httpServer.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
  const errors = [],
    starts = [],
    saves = [],
    posts = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let failPost = false;
  const boards = {
    goals: {
      top: [{ rank: 1, username: 'bob', value: 7 }],
      me: { rank: 2, username: 'tester', value: 3 },
    },
    day: '2026-11-08',
    score: {
      top: [{ rank: 1, username: 'alice', value: 1000 }],
      me: { rank: 2, username: 'tester', value: 750 },
    },
    speed: {
      top: [{ rank: 1, username: 'bob', value: 125 }],
      me: { rank: 2, username: 'tester', value: 120 },
    },
  };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const body =
      route.request().method() === 'POST'
        ? route.request().postDataJSON()
        : null;
    if (path === '/api/freekick/start') {
      starts.push(body);
      return route.fulfill({ json: { id: body.id, day: '2026-11-08' } });
    }
    if (path === '/api/freekick/result') {
      saves.push(body);
      return route.fulfill({ json: boards });
    }
    if (path === '/api/freekick/post-score') {
      posts.push(body);
      return failPost
        ? route.fulfill({
            status: 503,
            json: { error: 'Internal permission failure: secret-reference' },
          })
        : route.fulfill({ json: { commentId: 't1_shared' } });
    }
    if (path === '/api/freekick/leaders')
      return route.fulfill({ json: boards });
    return route.fulfill({ status: 204 });
  });
  const ready = async () =>
    page.waitForFunction(
      () => window.__game?.scene.getScene('FreeKick')?.overlay === 'details',
      null,
      { timeout: 60000 }
    );

  await page.addInitScript(() =>
    localStorage.setItem(
      'street-soccer:joined:t2_tester:t5_test:self-confirmed',
      'yes'
    )
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(base + '/freekick-challenge.html?debug');
  await ready();
  const details = page.getByRole('dialog', { name: 'Match details' });
  await page.getByRole('button', { name: 'How to play', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'How to play' });
  assert.ok((await help.locator('.fk-info-step').count()) >= 5);
  async function assertFits(dialog) {
    const layout = await dialog.evaluate(async (overlay) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const panel = overlay.querySelector('.fk-info-panel');
      const viewport = overlay.getBoundingClientRect();
      const card = panel.getBoundingClientRect();
      overlay.scrollTop = 24;
      return {
        fits:
          card.left >= viewport.left - 1 &&
          card.right <= viewport.right + 1 &&
          card.top >= viewport.top - 1 &&
          card.bottom <= viewport.bottom + 1,
        scroll: overlay.scrollTop,
      };
    });
    assert.deepEqual(layout, { fits: true, scroll: 0 });
  }
  const support = help.getByText('Data and support', { exact: true });
  for (const [width, height] of [
    [320, 480],
    [844, 390],
    [390, 600],
  ]) {
    await page.setViewportSize({ width, height });
    await assertFits(help);
    await support.click();
    await assertFits(help);
    await support.click();
    await help.getByRole('button', { name: 'Back', exact: true }).click();
    await assertFits(details);
    await details
      .getByRole('button', { name: 'How to play', exact: true })
      .click();
  }
  await page.screenshot({ path: '/tmp/freekick-help-polished.png' });
  await page.evaluate(() => {
    const g = window.__game,
      s = g.scene.getScene('FreeKick');
    s.setOverlay(null);
    g.scene.pause('FreeKick');
    s.resultFx.show(false, 'WIDE', 0xffa300, 'CHALLENGE FAILED');
    s.resultFx.update(0.5, 2, s.scale.width, s.scale.height, true);
  });
  await page.waitForTimeout(100);
  const fx = await page.evaluate(() => {
    const s = window.__game.scene.getScene('FreeKick');
    return {
      y: s.resultFx.title.y,
      h: s.scale.height,
      box: s.resultFx.back.commandBuffer.length,
    };
  });
  assert.ok(fx.y < fx.h * 0.4);
  assert.equal(fx.box, 0);
  await page.screenshot({ path: '/tmp/freekick-wide-polished.png' });
  await page.evaluate(() => {
    const s = window.__game.scene.getScene('FreeKick');
    s.records.start();
    s.lives = 0;
    s.shots = 4;
    s.goals = 1;
    s.score = 74;
    s.bestStreak = 1;
    s.fastestGoalKmh = 75;
    s.gameOver();
  });
  await page.locator('.fk-results-screen').waitFor();
  assert.equal(await page.locator('.results-stats > div').count(), 6);
  assert.equal(
    await page.getByRole('button', { name: 'JOIN', exact: true }).isVisible(),
    true
  );
  await page.getByRole('link', { name: 'PRACTICE', exact: true }).click();
  assert.equal(
    await page.evaluate(() => window.__expandedEntry),
    'freekick-practice'
  );
  await page.getByRole('link', { name: 'CREATE', exact: true }).click();
  assert.equal(
    await page.evaluate(() => window.__expandedEntry),
    'freekick-playground'
  );
  await page
    .getByRole('button', { name: 'HIGHEST SCORE', exact: true })
    .click();
  await page.waitForFunction(() =>
    document.querySelector('.results-board ol')?.textContent.includes('alice')
  );
  await page
    .getByRole('button', {
      name: mode === 'infinity' ? 'MOST GOALS' : 'FASTEST GOALS',
      exact: true,
    })
    .click();
  await page.waitForFunction(() =>
    document.querySelector('.results-board ol')?.textContent.includes('bob')
  );
  assert.equal(saves.length, 1);
  assert.equal(saves[0].mode, mode);
  assert.equal(saves[0].result.mode, mode);

  for (const [width, height] of [
    [320, 480],
    [390, 600],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.results-actions .casual-button')]
        .filter((e) => e.getClientRects().length)
        .every((e) => {
          const b = e.getBoundingClientRect();
          return (
            b.top >= -0.5 &&
            b.left >= -0.5 &&
            b.right <= innerWidth + 0.5 &&
            b.bottom <= innerHeight + 0.5
          );
        })
    );
    const buttons = await page
      .locator('.results-actions .casual-button:visible')
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON())
      );
    const hero = await page.locator('.results-hero').evaluate((element) => {
      const [outcome, score] = [...element.children].map((child) =>
        child.getBoundingClientRect().toJSON()
      );
      return { outcome, score };
    });
    assert.ok(hero.score.bottom <= hero.outcome.top);
    assert.ok(hero.outcome.left <= hero.score.right);
    assert.ok(hero.score.left <= hero.outcome.right);
    assert.equal(buttons.length, 5);
    assert.ok(
      buttons.every(
        (b) =>
          b.top >= -0.5 &&
          b.left >= -0.5 &&
          b.right <= width + 0.5 &&
          b.bottom <= height + 0.5
      )
    );
    for (const selector of [
      '.fk-results-screen',
      '.results-panel',
      '.results-board',
      '.results-actions',
    ])
      assert.equal(
        await page
          .locator(selector)
          .evaluate(
            (e) =>
              ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) &&
              e.scrollHeight > e.clientHeight
          ),
        false,
        selector + ' has no nested scroll'
      );
    assert.equal(buttons[0].top, buttons[1].top);
    assert.equal(buttons[2].top, buttons[3].top);
    assert.ok(buttons[0].top < buttons[2].top);
    assert.ok(buttons[3].top < buttons[4].top);
    assert.equal(buttons[0].width, buttons[2].width);
    assert.equal(buttons[1].width, buttons[3].width);
    assert.ok(buttons[4].width > buttons[0].width + buttons[1].width);
    assert.equal(
      await page.getByRole('link', { name: 'EXIT', exact: true }).count(),
      0
    );
    assert.equal(
      await page
        .locator('.results-panel')
        .evaluate((e) => e.scrollWidth > e.clientWidth),
      false
    );
    assert.equal(
      await page.locator('.results-panel').evaluate((panel) => {
        const box = panel.getBoundingClientRect();
        const screen = panel.parentElement.getBoundingClientRect();
        return box.top >= screen.top && box.bottom <= screen.bottom;
      }),
      true
    );
    if (width === 390)
      await page.screenshot({
        path: join(tmpdir(), `freekick-results-${mode}.png`),
      });
  }
  assert.equal(await page.locator('.results-speed-highlight').count(), 0);
  const share = page.getByRole('button', {
    name: 'POST MY SCORE',
    exact: true,
  });
  await page.evaluate(() => (window.__allow = false));
  await share.click();
  assert.equal(posts.length, 0);
  await page.evaluate(() => {
    window.__allow = true;
    window.__cancel = true;
  });
  await share.click();
  await page.waitForTimeout(50);
  assert.equal(posts.length, 0);
  await page.evaluate(() => (window.__cancel = false));
  failPost = true;
  await share.click();
  await page.waitForFunction(() =>
    document
      .querySelector('.fk-results-status')
      .textContent.includes('Couldn’t post')
  );
  assert.equal(posts.length, 1);
  assert.equal(await share.isEnabled(), true);
  assert.doesNotMatch(
    await page.locator('.fk-results-status').textContent(),
    /Internal|secret-reference/
  );
  failPost = false;
  await share.click();
  await page.getByRole('button', { name: 'POSTED!', exact: true }).waitFor();
  assert.equal(posts.length, 2);
  assert.equal(posts[1].includeStats, true);
  assert.equal(posts[1].mode, mode);
  assert.equal(posts[1].comment, 'Great run');
  assert.equal(
    await page
      .getByRole('button', { name: 'POSTED!', exact: true })
      .isDisabled(),
    true
  );
  assert.match(
    await page.evaluate(() => window.__forms.at(-1).description),
    /public comment.*Reddit|public comment.*u\//
  );
  for (const selector of [
    '.fk-results-screen',
    '.results-panel',
    '.results-board',
    '.results-actions',
  ]) {
    assert.equal(
      await page
        .locator(selector)
        .evaluate(
          (e) =>
            ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) &&
            e.scrollHeight > e.clientHeight
        ),
      false,
      selector + ' has no nested scroll'
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    'Free Kick UI passed: HUD help illustrations, wrapped descriptions, raised unboxed feedback, six aligned stat tiles and aligned actions with the full card visible at three sizes.'
  );
} finally {
  await browser?.close();
  await server.close();
  await rm(scratch, { recursive: true, force: true });
}
