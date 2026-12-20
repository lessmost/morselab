// npm ci && npm test (Chrome installed locally; no server or network required).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');

let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => browser?.close());

async function openApp(t, settings = {}, records = []) {
  const context = await browser.newContext({
    isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 },
    storageState: { cookies: [], origins: [{ origin: 'https://example.test', localStorage: [
      { name: 'morselab:settings', value: JSON.stringify(settings) },
      { name: 'morselab:records', value: JSON.stringify(records) }
    ] }] }
  });
  context.setDefaultTimeout(5000);
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  await context.route('**/*', route => {
    const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (!/^(index\.html|style\.css|app\.js|morse\.js|logo\.svg|radio\.svg)$/.test(file)) return route.abort();
    return route.fulfill({ path: path.join(__dirname, '..', file) });
  });
  const page = await context.newPage();
  await page.goto('https://example.test/');
  return page;
}

// Exercise the normal input and advance handlers without waiting for each tone.
async function submit(page, mistakes = 0) {
  await page.evaluate(remaining => {
    for (const group of test.groups) {
      for (const letter of group) {
        const input = remaining-- > 0 ? (letter === 'K' ? 'M' : 'K') : letter;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: input }));
      }
      document.getElementById('advance').click();
    }
  }, mistakes);
}

test('theme follows the system until switched, then persists and syncs across tabs', async t => {
  const page = await openApp(t, { lesson: 40 });
  await page.emulateMedia({ colorScheme: 'light' });
  const other = await page.context().newPage();
  await other.emulateMedia({ colorScheme: 'dark' });
  await other.goto(page.url());
  const dark = page.getByRole('button', { name: '切换到深色模式' });
  const light = page.getByRole('button', { name: '切换到浅色模式' });
  await dark.waitFor();
  await page.emulateMedia({ colorScheme: 'dark' });
  await light.tap();
  await other.waitForSelector('html[data-theme="light"]');
  await page.reload();
  await dark.waitFor();
  assert.equal(await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme), 'light');
  assert.equal(await page.textContent('#lesson'), '40');
  await page.emulateMedia({ colorScheme: 'light' });
  await dark.tap();
  await other.waitForSelector('html[data-theme="dark"]');
  await page.tap('#catalog');
  assert.equal(await page.locator('dialog').evaluate(el => getComputedStyle(el).colorScheme), 'dark');
});

test('theme remains usable when browser storage is blocked', async t => {
  const page = await openApp(t);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.reload();
  await page.tap('#theme');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  assert.match(await page.textContent('#toast'), /仅在当前页面生效/);
});

test('simultaneous tabs keep both scores, show live updates, and retain effective WPM', async t => {
  const a = await openApp(t, { count: 5, length: 4, speed: 20, effective: 5 });
  const b = await a.context().newPage();
  await b.goto(a.url());
  await b.tap('#audio');
  await b.fill('#effective', '20');
  await b.tap('#apply');
  await Promise.all([a.tap('#start'), b.tap('#start')]);
  await Promise.all([submit(a), submit(b, 2)]);
  await a.tap('#dismiss');
  await a.tap('#records');
  await a.waitForSelector('.record:nth-of-type(2)');
  await b.reload();
  await b.tap('#records');
  for (const page of [a, b]) {
    const rows = await page.locator('.record').allTextContents();
    assert.equal(rows.length, 2);
    assert.ok(rows.some(row => /100%.*有效 5 WPM/s.test(row)));
    assert.ok(rows.some(row => /90%.*有效 20 WPM/s.test(row)));
  }
  await b.tap('#dismiss');
  await b.tap('#start');
  await submit(b, 3);
  await a.waitForSelector('.record:nth-of-type(3)');
});

test('legacy achievements survive migration, reload and eviction of the oldest score', async t => {
  const old = Array.from({ length: 200 }, (_, i) => ({
    lesson: i === 199 ? 1 : 2, date: 1700000000000 - i, count: 1, length: 1, correct: i === 199 ? 1 : 0, speed: 20
  }));
  const page = await openApp(t, { lesson: 3, count: 4, length: 5 }, old);
  await page.tap('#start');
  await submit(page, 2); // Exactly 90% on the minimum qualifying sample.
  await page.tap('#continue');
  await page.reload();
  await page.tap('#records');
  assert.equal(await page.locator('.record').count(), 200);
  assert.equal(await page.locator('.record b:text-is("第 1 课")').count(), 0);
  assert.doesNotMatch(await page.locator('.record').last().textContent(), /有效/);
  await page.tap('#dismiss');
  await page.tap('#catalog');
  assert.deepEqual(await page.locator('.badge:visible').evaluateAll(els => els.map(el => el.parentElement.dataset.num)), ['1', '3']);
});

test('single-character drills are not forced, and fewer than 20 answers never grant a pass', async t => {
  const page = await openApp(t, { lesson: 2, count: 1, length: 1 });
  await page.evaluate(() => { Math.random = () => 0; });
  await page.tap('#start');
  await page.tap('#keys button:text-is("K")');
  assert.equal(await page.locator('.slot.good').count(), 1);
  await page.tap('#advance');
  assert.equal(await page.locator('#continue').count(), 0);
  await page.tap('#dismiss');
  await page.tap('#custom');
  await page.fill('#count', '19');
  await page.tap('#quantity button');
  await page.tap('#start');
  await submit(page);
  assert.match(await page.locator('.outcome').textContent(), /短练习/);
  await page.tap('#dismiss');
  await page.tap('#catalog');
  assert.equal(await page.locator('.badge:visible').count(), 0);
});

test('wrong-group retries do not grant a pass; again restores the original size', async t => {
  const page = await openApp(t);
  await page.tap('#start');
  await submit(page, 21);
  assert.equal(await page.locator('#content strong').textContent(), '58%');
  await page.tap('#retry');
  assert.equal(await page.locator('#counter').textContent(), '第 1 / 5 组');
  await submit(page);
  assert.equal(await page.locator('#continue').count(), 0);
  await page.tap('#again');
  assert.equal(await page.locator('#counter').textContent(), '第 1 / 10 组');
  await submit(page, 6);
  assert.equal(await page.locator('#continue').count(), 0);
  await page.tap('#dismiss');
  await page.tap('#catalog');
  assert.equal(await page.locator('.badge:visible').count(), 0);
  await page.tap('#dismiss');
  await page.tap('#records');
  assert.equal(await page.locator('.record').last().locator('b').last().textContent(), '58%');
});

test('score display does not drop a tenth at exact decimal boundaries', async t => {
  const page = await openApp(t);
  const scores = await page.evaluate(() => [[29, 50], [23, 40], [57, 100], [5, 6]].map(([correct, count]) =>
    percentage({ correct, count, length: 1 })));
  assert.deepEqual(scores, ['58%', '57.5%', '57%', '83.3%']);
});

test('landscape keyboard scroll never hides feedback or next group controls', async t => {
  const page = await openApp(t, { lesson: 40, count: 5, length: 10 });
  await page.tap('#start');
  for (const [width, height] of [[667, 375], [568, 320], [844, 390], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.tap('#keys button:last-child');
    assert.match(await page.locator('#verdict').textContent(), /第 1 位/);
    const visible = await page.evaluate(() => {
      const dialog = document.querySelector('dialog');
      return dialog.scrollHeight <= dialog.clientHeight && dialog.scrollWidth <= dialog.clientWidth &&
        ['#slots','#verdict','#advance'].every(selector => {
          const rect = document.querySelector(selector).getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= innerHeight;
        });
    });
    assert.ok(visible, `${width} × ${height}`);
    await page.keyboard.type('KKKKKKKKK');
    await page.tap('#advance');
    assert.equal(await page.locator('#keys').evaluate(el => el.scrollTop), 0);
  }
});

test('first tap requests media playback before opening Web Audio', async t => {
  const page = await openApp(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
    window.AudioContext = class extends AudioContext {
      constructor() {
        window.sessionAtOpen = navigator.audioSession.type;
        super();
      }
    };
  });
  await page.tap('#start');
  assert.equal(await page.evaluate(() => window.sessionAtOpen), 'playback');
});

test('a blocked audio session preference does not prevent playback', async t => {
  const page = await openApp(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'audioSession', {
      value: { set type(value) { throw new DOMException('Blocked', 'NotAllowedError'); } }
    });
  });
  await page.tap('#play-all');
  await page.waitForSelector('[data-letter="K"].playing');
  assert.equal(await page.locator('#toast').textContent(), '');
});

async function lockAndUnlock(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test('first tap after unlock produces tones on a fresh media session even after idle playback', async t => {
  const page = await openApp(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
    window.contexts = [];
    window.AudioContext = class extends AudioContext {
      constructor() { super(); contexts.push(this); }
      createGain() {
        const gain = super.createGain();
        gain.connect(this.meter = this.createAnalyser());
        return gain;
      }
    };
  });
  await page.tap('[data-letter="K"]');
  await page.waitForSelector('.playing', { state: 'detached' });
  await page.evaluate(() => { navigator.audioSession.type = 'auto'; });
  await lockAndUnlock(page);
  assert.deepEqual(await page.evaluate(() => contexts.map(c => c.state)), ['closed']);
  await page.tap('#play-all');
  assert.equal(await page.evaluate(() => navigator.audioSession.type), 'playback');
  await page.waitForFunction(() => {
    const samples = new Float32Array(contexts[1].meter.fftSize);
    contexts[1].meter.getFloatTimeDomainData(samples);
    return samples.some(value => Math.abs(value) > 0.01);
  });
});

test('locking during a pending resume preserves answers and lets the first replay succeed', async t => {
  const page = await openApp(t, { length: 2, speed: 30, effective: 30 });
  await page.evaluate(() => {
    window.AudioContext = class extends AudioContext {
      resume() {
        if (window.rejectOldResume) return super.resume();
        return new Promise((resolve, reject) => { window.rejectOldResume = reject; });
      }
    };
  });
  await page.tap('#start');
  await page.tap('#keys button:first-child');
  await lockAndUnlock(page);
  assert.equal(await page.textContent('#replay'), '重播');
  assert.equal(await page.locator('.slot:nth-child(2).current').count(), 1);
  await page.tap('#replay');
  await page.evaluate(() => window.rejectOldResume(new DOMException('Closed', 'InvalidStateError')));
  assert.equal(await page.textContent('#replay'), '播放中');
  await page.waitForSelector('#replay:text-is("重播")');
  assert.equal(await page.textContent('#notice'), '');
});

test('playlist follows Web Audio time through suspension and clears on end and stop', async t => {
  const page = await openApp(t, { speed: 20, effective: 20 });
  await page.evaluate(() => {
    window.AudioContext = class extends AudioContext {
      constructor() { super(); window.audio = this; }
    };
  });
  await page.tap('#play-all');
  await page.waitForSelector('[data-letter="K"].playing');
  await page.evaluate(() => window.audio.suspend());
  // Longer than K plus its gap: a wall-clock timeout would have highlighted M.
  await page.waitForTimeout(1100);
  assert.equal(await page.locator('.playing').getAttribute('data-letter'), 'K');
  await page.evaluate(() => window.audio.resume());
  await page.waitForSelector('[data-letter="M"].playing');
  await page.waitForSelector('.playing', { state: 'detached' });
  await page.tap('#play-all');
  await page.waitForSelector('.playing');
  await page.tap('#play-all');
  assert.equal(await page.locator('.playing').count(), 0);
});
