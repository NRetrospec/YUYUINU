/**
 * smoke_test.mjs — headless browser test: boots the game, starts a run,
 * simulates inputs, captures console errors + screenshots.
 * Usage: node scripts/smoke_test.mjs [port]
 */
import { chromium } from 'playwright';

const port = process.argv[2] || 8077;
const base = `http://localhost:${port}`;
const errors = [];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

await page.goto(base, { waitUntil: 'load' });
await page.waitForTimeout(2500); // loading -> title
await page.screenshot({ path: 'scripts/out/shot_title.png' });

// start the game
await page.keyboard.press('Enter');
await page.waitForTimeout(1200);
await page.screenshot({ path: 'scripts/out/shot_start.png' });

// run right + jump + attack
await page.keyboard.down('KeyD');
await page.waitForTimeout(900);
await page.keyboard.press('Space');
await page.waitForTimeout(500);
await page.keyboard.up('KeyD');
await page.keyboard.press('KeyJ');
await page.waitForTimeout(300);
await page.keyboard.press('KeyJ');
await page.waitForTimeout(600);
await page.screenshot({ path: 'scripts/out/shot_combat.png' });

// special + dash
await page.keyboard.press('KeyK');
await page.waitForTimeout(700);
await page.keyboard.press('ShiftLeft');
await page.waitForTimeout(400);
await page.screenshot({ path: 'scripts/out/shot_special.png' });

// switch menu
await page.keyboard.press('Tab');
await page.waitForTimeout(500);
await page.screenshot({ path: 'scripts/out/shot_switch.png' });
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(250);
await page.keyboard.press('Enter');
await page.waitForTimeout(700);
await page.screenshot({ path: 'scripts/out/shot_swapped.png' });

// debug overlay
await page.keyboard.press('F1');
await page.waitForTimeout(300);
await page.screenshot({ path: 'scripts/out/shot_debug.png' });

const state = await page.evaluate(() => {
  const c = document.getElementById('game');
  return { w: c.width, h: c.height };
});
console.log('canvas:', JSON.stringify(state));
console.log(errors.length ? `ERRORS (${errors.length}):` : 'NO ERRORS');
for (const e of errors.slice(0, 20)) console.log(' ', e);

await browser.close();
process.exit(errors.length ? 1 : 0);
