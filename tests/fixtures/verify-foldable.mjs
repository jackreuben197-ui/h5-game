import assert from 'node:assert/strict';

const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
});
const base = process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5175';
const context = await browser.newContext({ isMobile: true, hasTouch: true });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
try {
  await page.setViewportSize({ width: 382, height: 580 });
  await page.goto(new URL('/#/home', base).href);
  await page.locator('.main-layout-content').waitFor();
  const layout = await page.locator('.main-layout').elementHandle();
  let checked = 0;
  for (const [width, height, insets] of [
    [382, 580, { top: 42, bottom: 24, left: 0, right: 0 }],
    [951, 543, { top: 0, bottom: 24, left: 64, right: 12 }],
    [951, 543, { top: 0, bottom: 24, left: 12, right: 64 }],
    [669, 867, { top: 30, bottom: 24, left: 12, right: 64 }],
    [440, 543, { top: 0, bottom: 24, left: 12, right: 0 }],
    [382, 580, { top: 42, bottom: 24, left: 0, right: 0 }],
  ]) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await page.setViewportSize({ width, height });
    // Desktop CSS is lazy-loaded when crossing the breakpoint.
    await page.waitForFunction(wide => parseFloat(getComputedStyle(document.documentElement).fontSize) === (wide ? 40 : innerWidth / 10), width >= 600);
    await settle();
    const result = await page.evaluate(() => {
      const content = document.querySelector('.main-layout-content');
      const style = getComputedStyle(content);
      const nav = document.querySelector('.bottom-tab');
      const r = nav.getBoundingClientRect();
      return {
        padding: ['Top', 'Right', 'Bottom', 'Left'].map(side => parseFloat(style['padding' + side])),
        nav: [r.left, r.right, r.bottom],
        hit: [...nav.querySelectorAll('button')].every(n => {
          const r = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
        frame: document.body.getBoundingClientRect().height,
      };
    });
    const label = `${width}×${height} ${JSON.stringify(insets)}`;
    assert.ok(result.padding[0] >= insets.top && result.padding[1] >= insets.right && result.padding[3] >= insets.left, label + ': content safe area');
    assert.ok(result.nav[0] >= insets.left - 1 && result.nav[1] <= width - insets.right + 1, label + ': navigation side insets');
    assert.ok(result.nav[2] <= height - insets.bottom + 1, label + ': navigation bottom inset');
    assert.ok(result.hit, label + ': navigation hit targets');
    assert.equal(await layout.evaluate(n => n.isConnected), true, label + ': preserve route');
    assert.ok(Math.abs(result.frame - height) <= 1, label + ': window frame height');
    checked++;
  }
  assert.deepEqual(errors, []);
  console.log(`${checked} H5 fold/unfold, Split View and asymmetric safe-area transitions passed`);
} finally {
  await browser.close();
}
