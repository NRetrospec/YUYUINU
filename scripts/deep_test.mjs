/**
 * deep_test.mjs — scripted functional playthrough using window.game:
 * combat vs enemies, all abilities, gate, switch, boss, clear, game over.
 */
import { chromium } from 'playwright';

const port = process.argv[2] || 8077;
const errors = [];
const results = [];
const check = (name, ok, extra = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`http://localhost:${port}`, { waitUntil: 'load' });
await page.waitForTimeout(2200);
await page.keyboard.press('Enter');
await page.waitForTimeout(800);

const g = (fn, arg) => page.evaluate(fn, arg);

// 1. world spawned
let st = await g(() => ({
  enemies: game.enemies.length,
  px: game.player.x,
  state: game.state,
  solids: game.stage.solids.length,
}));
check('run started, enemies spawned', st.state === 'playing' && st.enemies === 7, JSON.stringify(st));

// 2. gate is solid before clearing zone 0
let gateCount = await g(() => game.stage.solids.length - game.stage.platforms.length - game.stage.movers.length);
check('zone-0 gate is solid', gateCount >= 1, `extra solids: ${gateCount}`);

// 3. melee combat: teleport next to thug 1 and punch
await g(() => {
  const e = game.enemies[0];
  game.player.x = e.x - 70;
  game.player.y = e.y;
  game.camera.snapTo(game.player.x, game.player.y - 140);
});
const hpBefore = await g(() => game.enemies[0].hp);
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(260);
}
const after = await g(() => ({ hp: game.enemies[0].hp, stun: game.enemies[0].stun > 0 || game.enemies[0].hp < 40, combo: game.hud.combo }));
check('3-hit combo damages enemy', after.hp < hpBefore, `hp ${hpBefore} -> ${after.hp}, comboCounter ${after.combo}`);
await page.screenshot({ path: 'scripts/out/deep_combat.png' });

// 4. abilities (debug = free SP)
await page.keyboard.press('F1');
const abilityResults = [];
for (const [charId, count] of [['yusuke', 3], ['inuyasha', 3]]) {
  await g((id) => { game.player.setCharacter(id); game.player.swapCooldown = 0; }, charId);
  await page.waitForTimeout(150);
  for (let a = 0; a < count; a++) {
    await g((idx) => {
      game.player.abilityIndex = idx;
      game.player.cooldowns = {};
      game.player.activeAbility = null;
      game.player.lockMove = false;
    }, a);
    const before = await g(() => game.projectiles.activeCount);
    await page.keyboard.press('KeyK');
    await page.waitForTimeout(900);
    const aState = await g(() => ({
      proj: game.projectiles.activeCount,
      active: game.player.activeAbility,
      anim: game.player.anim.state,
    }));
    abilityResults.push(`${charId}#${a}: proj ${before}->${aState.proj} anim:${aState.anim}`);
    await page.waitForTimeout(800);
  }
}
check('all 6 abilities executed without errors', errors.length === 0, abilityResults.join(' | '));
await page.screenshot({ path: 'scripts/out/deep_ability.png' });

// 5. clear zone 0 -> gate opens
await g(() => {
  for (const e of game.enemies) if (e.zone === 0 && e.alive) { e.hp = 1; e.kill(game); }
});
await page.waitForTimeout(400);
const gateOpen = await g(() => game.stage.zones[0].gateOpen);
check('gate opens when zone cleared', gateOpen === true);

// 6. enemy attacks player (drop player on a thug in zone 1)
await g(() => {
  const e = game.enemies.find((e) => e.zone === 1 && e.alive && e.type === 'thug');
  game.player.x = e.x + 50;
  game.player.y = e.y;
  game.player.iframes = 0;
  game.camera.snapTo(game.player.x, game.player.y - 140);
});
const hpP = await g(() => game.player.hp);
await page.waitForTimeout(3500);
const hpP2 = await g(() => game.player.hp);
check('enemy AI attacks and damages player', hpP2 < hpP, `player hp ${hpP} -> ${hpP2}`);

// 7. boss arena: teleport in, verify lock + boss alive
await g(() => {
  game.player.hp = game.player.maxHP;
  game.player.x = 5300;
  game.player.y = 1180;
  game.camera.snapTo(5300, 1040);
});
await page.waitForTimeout(900);
const bossState = await g(() => ({
  locked: game.stage.zones[3].bossLocked,
  boss: game.enemies.find((e) => e.isBoss)?.alive,
}));
check('boss arena locks, boss alive', bossState.locked === true && bossState.boss === true, JSON.stringify(bossState));
await page.screenshot({ path: 'scripts/out/deep_boss.png' });

// 8. kill boss -> slow-mo + portal active
await g(() => { const b = game.enemies.find((e) => e.isBoss); b.hp = 1; b.kill(game); });
await page.waitForTimeout(300);
const postBoss = await g(() => ({ ts: game.timeScale, portal: game.stage.portal.active }));
check('boss death: slow-mo + portal', postBoss.ts < 1 && postBoss.portal === true, JSON.stringify(postBoss));
await page.waitForTimeout(1200);

// 9. walk into portal -> results screen
await g(() => { game.player.x = game.stage.portal.x; game.player.y = game.stage.portal.y; });
await page.waitForTimeout(2400);
const cleared = await g(() => game.state);
check('stage clear -> results', cleared === 'results', cleared);
await page.screenshot({ path: 'scripts/out/deep_results.png' });

// 10. game over flow (fresh run, kill player)
await page.waitForTimeout(1500);             // results input lockout
await page.keyboard.press('KeyJ');           // results -> title
await page.waitForTimeout(600);
await page.keyboard.press('Enter');          // title -> run
await page.waitForTimeout(800);
const restarted = await g(() => game.state);
check('restart from results -> new run', restarted === 'playing', restarted);
await g(() => { game.player.hp = 1; });
await g(() => {
  const e = game.enemies[0];
  game.player.x = e.x + 40;
  game.player.y = e.y;
  game.player.iframes = 0;
});
await page.waitForTimeout(4000);
const goState = await g(() => game.state);
check('player death -> game over screen', goState === 'gameover', goState);
await page.screenshot({ path: 'scripts/out/deep_gameover.png' });

console.log(results.join('\n'));
console.log(errors.length ? `\nERRORS (${errors.length}):` : '\nNO CONSOLE ERRORS');
for (const e of errors.slice(0, 15)) console.log(' ', e);
await browser.close();
process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0);
