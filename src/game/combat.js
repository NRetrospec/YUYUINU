/**
 * combat.js — hit resolution: hitbox vs hurtbox overlap, damage, hitstop
 * (per-entity freeze, not global), knockback, hit FX, SP-on-hit, combo
 * counter. Both directions: player → enemies, enemies → player.
 */
import { CONFIG } from '../config.js';
import { aabbOverlap } from '../engine/physics.js';

/** Severity presets: hitstop seconds + camera trauma. */
const IMPACT = {
  light: { stop: CONFIG.HITSTOP_LIGHT, trauma: CONFIG.SHAKE_LIGHT, kb: CONFIG.KNOCKBACK_LIGHT, kvy: -160 },
  med: { stop: CONFIG.HITSTOP_MED, trauma: CONFIG.SHAKE_MED, kb: CONFIG.KNOCKBACK_LIGHT * 1.3, kvy: -240 },
  heavy: { stop: CONFIG.HITSTOP_HEAVY, trauma: CONFIG.SHAKE_HEAVY, kb: CONFIG.KNOCKBACK_HEAVY, kvy: -320 },
  launch: { stop: CONFIG.HITSTOP_HEAVY, trauma: CONFIG.SHAKE_HEAVY, kb: CONFIG.KNOCKBACK_HEAVY, kvy: CONFIG.LAUNCH_VY },
};

/**
 * Apply a hit from the player (or player projectile) to an enemy.
 * @returns true if the enemy died
 */
export function hitEnemy(game, enemy, dmg, dir, kbType = 'light', opts = {}) {
  if (!enemy.alive || enemy.iframes > 0) return false;
  const imp = IMPACT[kbType] || IMPACT.light;

  enemy.hp -= dmg;
  enemy.flash = 1;
  enemy.freeze = Math.max(enemy.freeze, imp.stop);
  enemy.stun = Math.max(enemy.stun, CONFIG.ENEMY_STUN_TIME);
  if (!opts.noKnockback) {
    enemy.vx = dir * imp.kb * (opts.kbMult ?? 1);
    enemy.vy = imp.kvy;
  }
  enemy.lastHitDir = dir;

  // attacker also freezes briefly (weight!), unless it's a projectile
  if (!opts.projectile) {
    game.player.freeze = Math.max(game.player.freeze, imp.stop);
  }

  const hx = opts.x ?? (enemy.x - dir * enemy.w * 0.3);
  const hy = opts.y ?? (enemy.y - enemy.h * 0.55);
  game.particles.hitSpark(hx, hy, dir > 0 ? 0 : Math.PI, kbType !== 'light');
  game.fx.spawnNumber(enemy.x, enemy.y - enemy.h - 10, dmg, !!opts.crit);
  game.camera.addTrauma(imp.trauma);
  game.audio.play(opts.sfx || (kbType === 'light' ? 'hit1' : kbType === 'med' ? 'hit2' : 'hit3'));

  // SP on hit
  game.player.sp = Math.min(CONFIG.SP_MAX, game.player.sp + CONFIG.SP_PER_HIT);
  game.hud.registerHit();

  if (enemy.hp <= 0) {
    enemy.kill(game);
    return true;
  }
  return false;
}

/** Apply a hit from an enemy to the player. */
export function hitPlayer(game, dmg, dir, kbMult = 1) {
  const p = game.player;
  if (p.iframes > 0 || p.dead) return false;

  // Backlash Wave parry window intercepts the hit
  if (p.parryWindow > 0) {
    p.parrySuccess = true;
    game.audio.play('parry');
    game.fx.screenFlash(0.5, '#ffd24a');
    return false;
  }

  p.hp -= dmg;
  p.vx = dir * 420 * kbMult;
  p.vy = -260;
  p.hurtTimer = CONFIG.PLAYER_HURT_TIME;
  p.iframes = CONFIG.PLAYER_IFRAMES;
  p.freeze = Math.max(p.freeze, CONFIG.HITSTOP_MED);
  p.comboStep = 0;
  p.cancelCombo();
  p.anim.play('hurt', true);

  game.particles.hitSpark(p.x, p.y - p.h * 0.6, dir > 0 ? 0 : Math.PI, true);
  game.camera.addTrauma(CONFIG.SHAKE_MED);
  game.audio.play('hurt');
  game.hud.onPlayerDamaged();
  game.hud.breakCombo();

  if (p.hp <= 0) {
    p.hp = 0;
    p.dead = true;
  }
  return true;
}

/** Rect overlap helper between a hitbox rect and an entity's hurtbox. */
export function hitboxTouches(rect, ent) {
  return aabbOverlap(
    rect.x, rect.y, rect.w, rect.h,
    ent.x - ent.w / 2, ent.y - ent.h, ent.w, ent.h
  );
}
