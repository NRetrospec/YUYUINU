/**
 * abilities.js — special move definitions + pooled projectile system.
 * Each ability: { name, spCost, cooldown, color, start(), update() }.
 * Ability code drives player.abilityPhase/abilityTimer and ends by
 * clearing player.activeAbility.
 */
import { CONFIG } from '../config.js';
import { hitEnemy, hitPlayer } from './combat.js';

// ── pooled projectiles (player + enemy) ─────────────────────────────────────

const PROJ_POOL = 48;

export class Projectiles {
  constructor() {
    this.pool = Array.from({ length: PROJ_POOL }, () => ({ alive: false }));
    this.activeCount = 0;
  }

  spawn(opts) {
    const p = this.pool.find((p) => !p.alive) || this.pool[0];
    Object.assign(p, {
      alive: true,
      type: 'beam', x: 0, y: 0, vx: 0, vy: 0, w: 20, h: 12,
      dmg: 10, life: 1.5, pierce: false, friendly: true,
      destructible: false, color: '#4db8ff', spin: 0,
      victims: null, kb: 'med',
    }, opts);
    p.victims = new Set();
    return p;
  }

  update(game, dt) {
    let n = 0;
    for (const p of this.pool) {
      if (!p.alive) continue;
      n++;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.spin += dt * 14;
      if (p.life <= 0) { p.alive = false; continue; }

      if (p.friendly) {
        for (const e of game.enemies) {
          if (!e.alive || p.victims.has(e)) continue;
          if (Math.abs(e.x - p.x) < (e.w + p.w) / 2 &&
              Math.abs((e.y - e.h / 2) - p.y) < (e.h + p.h) / 2) {
            p.victims.add(e);
            hitEnemy(game, e, p.dmg, Math.sign(p.vx) || 1, p.kb, {
              projectile: true, x: p.x, y: p.y, crit: p.dmg >= 45,
            });
            if (p.onHit) p.onHit(game, e, p);
            if (!p.pierce || p.victims.size >= (p.maxPierce || 99)) {
              p.alive = false;
              break;
            }
          }
        }
      } else {
        // enemy projectile vs player
        const pl = game.player;
        if (!pl.dead &&
            Math.abs(pl.x - p.x) < (pl.w + p.w) / 2 + 8 &&
            Math.abs((pl.y - pl.h / 2) - p.y) < (pl.h + p.h) / 2) {
          hitPlayer(game, p.dmg, Math.sign(p.vx) || 1, 0.7);
          p.alive = false;
          continue;
        }
        // destructible by player melee
        if (p.destructible && pl.meleeRect) {
          const r = pl.meleeRect;
          if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) {
            p.alive = false;
            game.particles.hitSpark(p.x, p.y, Math.PI / 2);
            game.audio.play('hit1');
          }
        }
      }
    }
    this.activeCount = n;
  }

  render(ctx, camX, camY) {
    for (const p of this.pool) {
      if (!p.alive) continue;
      const sx = p.x - camX;
      const sy = p.y - camY;
      if (sx < -260 || sx > ctx.canvas.width + 260) continue;
      ctx.save();
      switch (p.type) {
        case 'beam': {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 16;
          const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, p.w);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.35, p.color);
          g.addColorStop(1, 'rgba(77,184,255,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(sx, sy, p.w, p.h, 0, 0, Math.PI * 2);
          ctx.fill();
          // tail
          ctx.globalAlpha = 0.5;
          ctx.beginPath();
          ctx.ellipse(sx - Math.sign(p.vx) * p.w * 1.2, sy, p.w * 0.8, p.h * 0.7, 0, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'pellet': {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
          ctx.fillStyle = '#dff4ff';
          ctx.beginPath();
          ctx.arc(sx, sy, p.w / 2, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'crescent': {
          ctx.translate(sx, sy);
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 20;
          ctx.strokeStyle = '#f3e8ff';
          ctx.lineWidth = 10;
          const dir = Math.sign(p.vx) || 1;
          for (let i = 0; i < 3; i++) {
            ctx.globalAlpha = 0.85 - i * 0.25;
            ctx.beginPath();
            ctx.ellipse(-dir * i * 16, 0, p.w * 0.32 - i * 6, p.h * 0.5 - i * 10, 0, -Math.PI * 0.42 * dir, Math.PI * 0.42 * dir, dir < 0);
            ctx.stroke();
          }
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 5;
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.w * 0.3, p.h * 0.46, 0, -Math.PI * 0.42 * dir, Math.PI * 0.42 * dir, dir < 0);
          ctx.stroke();
          break;
        }
        case 'wave': {
          // full-height spirit wave wall
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 30;
          const g2 = ctx.createLinearGradient(sx - p.w / 2, 0, sx + p.w / 2, 0);
          g2.addColorStop(0, 'rgba(77,184,255,0)');
          g2.addColorStop(0.5, p.color);
          g2.addColorStop(0.8, '#ffffff');
          g2.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.globalAlpha = 0.8;
          ctx.fillStyle = g2;
          ctx.fillRect(sx - p.w / 2, sy - p.h / 2, p.w, p.h);
          break;
        }
        case 'tornado': {
          ctx.translate(sx, sy);
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 18;
          ctx.strokeStyle = p.color;
          for (let i = 0; i < 4; i++) {
            const ph = p.spin + i * 1.7;
            const rw = p.w * (0.25 + 0.22 * i);
            ctx.globalAlpha = 0.7 - i * 0.12;
            ctx.lineWidth = 6 - i;
            ctx.beginPath();
            ctx.ellipse(0, p.h * (0.36 - 0.24 * i), rw * (0.8 + 0.2 * Math.sin(ph)), 12 + i * 3, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;
        }
        case 'shuriken': {
          ctx.translate(sx, sy);
          ctx.rotate(p.spin);
          ctx.fillStyle = '#cdd6e4';
          ctx.strokeStyle = '#39404e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let k = 0; k < 4; k++) {
            const a = (k * Math.PI) / 2;
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a - 0.3) * 5, Math.sin(a - 0.3) * 5);
            ctx.lineTo(Math.cos(a) * 13, Math.sin(a) * 13);
            ctx.lineTo(Math.cos(a + 0.3) * 5, Math.sin(a + 0.3) * 5);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          break;
        }
      }
      ctx.restore();
    }
  }
}

// ── ability table ───────────────────────────────────────────────────────────

export const ABILITIES = {
  spiritGun: {
    name: 'SPIRIT GUN',
    spCost: 25,
    cooldown: 3,
    color: '#4db8ff',
    start(p, game) {
      p.lockMove = true;
      p.vx = 0;
      p.anim.play('spiritGun', true);
      p.abilityPhase = 0;
    },
    update(p, game, dt) {
      p.abilityTimer += dt;
      if (p.abilityPhase === 0 && p.abilityTimer >= 0.18) {
        p.abilityPhase = 1;
        const muzzleY = p.y - p.h * 0.62;
        game.projectiles.spawn({
          type: 'beam', friendly: true,
          x: p.x + p.facing * 40, y: muzzleY,
          vx: p.facing * 1500, vy: 0,
          w: 26, h: 14, dmg: 45, life: 1.2, kb: 'heavy',
        });
        game.audio.play('spiritgun');
        game.camera.addTrauma(0.2);
        game.particles.emit({
          x: p.x + p.facing * 46, y: muzzleY, count: 14,
          colors: ['#4db8ff', '#aaeeff', '#ffffff'],
          speedMin: 200, speedMax: 500,
          angleMin: p.facing > 0 ? -0.35 : Math.PI - 0.35,
          angleMax: p.facing > 0 ? 0.35 : Math.PI + 0.35,
          lifeMin: 0.1, lifeMax: 0.3, sizeMin: 2, sizeMax: 6, type: 'spark',
        });
        // recoil
        p.vx = -p.facing * 140;
      }
      if (p.abilityTimer >= p.anim.duration('spiritGun')) {
        p.activeAbility = null;
        p.lockMove = false;
      }
    },
  },

  shotgun: {
    name: 'SHOTGUN',
    spCost: 40,
    cooldown: 5,
    color: '#7fd4ff',
    start(p, game) {
      p.lockMove = true;
      p.vx = 0;
      p.anim.play('shotgun', true);
    },
    update(p, game, dt) {
      p.abilityTimer += dt;
      if (p.abilityPhase === 0 && p.abilityTimer >= 0.16) {
        p.abilityPhase = 1;
        const oy = p.y - p.h * 0.6;
        for (let i = 0; i < 5; i++) {
          const spread = (i - 2) * 0.13;
          const speed = 1150 + Math.random() * 150;
          game.projectiles.spawn({
            type: 'pellet', friendly: true,
            x: p.x + p.facing * 38, y: oy,
            vx: Math.cos(spread) * speed * p.facing,
            vy: Math.sin(spread) * speed,
            w: 12, h: 12, dmg: 12, life: 0.55, kb: 'light',
          });
        }
        game.audio.play('shotgun');
        game.camera.addTrauma(0.3);
        p.vx = -p.facing * 220;
      }
      if (p.abilityTimer >= p.anim.duration('shotgun')) {
        p.activeAbility = null;
        p.lockMove = false;
      }
    },
  },

  spiritWave: {
    name: 'SPIRIT WAVE',
    spCost: 60,
    cooldown: 10,
    color: '#9be8ff',
    start(p, game) {
      p.lockMove = true;
      p.vx = 0;
      p.anim.play('spiritWave_charge', true);
      p.iframes = Math.max(p.iframes, 0.55); // i-frames during charge
      game.audio.play('charge');
    },
    update(p, game, dt) {
      p.abilityTimer += dt;
      if (p.abilityPhase === 0) {
        // charge: aura flare inward particles
        if (Math.random() < 0.55) {
          const a = Math.random() * Math.PI * 2;
          const r = 70 + Math.random() * 40;
          game.particles.emit({
            x: p.x + Math.cos(a) * r, y: p.y - p.h / 2 + Math.sin(a) * r,
            count: 1, colors: ['#4db8ff', '#bfefff', '#ffffff'],
            vx: -Math.cos(a) * 240, vy: -Math.sin(a) * 240,
            speedMin: 0, speedMax: 0, lifeMin: 0.22, lifeMax: 0.32,
            sizeMin: 3, sizeMax: 6, friction: 1,
          });
        }
        if (p.abilityTimer >= 0.5) {
          p.abilityPhase = 1;
          p.anim.play('spiritWave_fire', true);
          game.projectiles.spawn({
            type: 'wave', friendly: true, pierce: true, maxPierce: 99,
            x: p.x + p.facing * 60, y: p.y - CONFIG.HEIGHT * 0.25,
            vx: p.facing * 1050, vy: 0,
            w: 130, h: CONFIG.HEIGHT * 0.85,
            dmg: 70, life: 1.4, kb: 'launch',
          });
          game.audio.play('spiritwave');
          game.fx.screenFlash(0.45, '#bfefff');
          game.camera.addTrauma(0.55);
        }
      }
      if (p.abilityPhase === 1 && p.abilityTimer >= 0.5 + p.anim.duration('spiritWave_fire')) {
        p.activeAbility = null;
        p.lockMove = false;
      }
    },
  },

  windScar: {
    name: 'WIND SCAR',
    spCost: 30,
    cooldown: 4,
    color: '#e9c25a',
    start(p, game) {
      p.lockMove = true;
      p.vx = 0;
      p.anim.play('windScar', true);
    },
    update(p, game, dt) {
      p.abilityTimer += dt;
      if (p.abilityPhase === 0 && p.abilityTimer >= 0.16) {
        p.abilityPhase = 1;
        game.projectiles.spawn({
          type: 'crescent', friendly: true, pierce: true, maxPierce: 99,
          x: p.x + p.facing * 70, y: p.y - 70,
          vx: p.facing * 820, vy: 0,
          w: 150, h: CONFIG.HEIGHT / 3,
          dmg: 55, life: 1.3, kb: 'heavy', color: '#caa6ff',
        });
        game.audio.play('windscar');
        game.camera.addTrauma(0.4);
        game.particles.emit({
          x: p.x + p.facing * 70, y: p.y - 60, count: 16,
          colors: ['#caa6ff', '#9b6df2', '#ffffff'],
          speedMin: 150, speedMax: 480,
          angleMin: p.facing > 0 ? -0.5 : Math.PI - 0.5,
          angleMax: p.facing > 0 ? 0.5 : Math.PI + 0.5,
          lifeMin: 0.15, lifeMax: 0.4, sizeMin: 4, sizeMax: 10, type: 'slash',
        });
      }
      if (p.abilityTimer >= p.anim.duration('windScar')) {
        p.activeAbility = null;
        p.lockMove = false;
      }
    },
  },

  ironReaver: {
    name: 'IRON REAVER',
    spCost: 25,
    cooldown: 3.5,
    color: '#ffd24a',
    start(p, game) {
      p.lockMove = true;
      p.anim.play('ironReaver', true);
      p.vx = p.facing * 1350;
      p.vy = 0;
      p.iframes = Math.max(p.iframes, 0.2);
      p._reaverVictims = new Set();
      game.audio.play('ironreaver');
    },
    update(p, game, dt) {
      p.abilityTimer += dt;
      const lungeTime = 0.16; // ~210 px ≈ 4 units
      if (p.abilityTimer <= lungeTime) {
        p.vx = p.facing * 1350;
        p.vy = 0;
        // claw through up to 2 enemies
        for (const e of game.enemies) {
          if (!e.alive || p._reaverVictims.has(e) || p._reaverVictims.size >= 2) continue;
          if (Math.abs(e.x - p.x) < (e.w + p.w) / 2 + 30 &&
              Math.abs((e.y - e.h / 2) - (p.y - p.h / 2)) < (e.h + p.h) / 2) {
            p._reaverVictims.add(e);
            hitEnemy(game, e, 35, p.facing, 'med', { crit: false });
            e.bleed = 3; // 5 dmg/s for 3 s
          }
        }
        // claw trail
        game.particles.emit({
          x: p.x + p.facing * 30, y: p.y - p.h * 0.5, count: 2,
          colors: ['#ffd24a', '#fff2c0'],
          speedMin: 30, speedMax: 90, lifeMin: 0.1, lifeMax: 0.25,
          sizeMin: 3, sizeMax: 7, type: 'slash',
        });
      } else if (p.abilityTimer >= p.anim.duration('ironReaver') + 0.05) {
        p.activeAbility = null;
        p.lockMove = false;
        p.vx *= 0.3;
      }
    },
  },

  backlashWave: {
    name: 'BACKLASH WAVE',
    spCost: 70,
    cooldown: 12,
    color: '#ffd24a',
    start(p, game) {
      p.lockMove = true;
      p.vx = 0;
      p.anim.play('backlash_guard', true);
      p.parryWindow = 1.0;
      p.parrySuccess = false;
      game.audio.play('backlash');
    },
    update(p, game, dt) {
      p.abilityTimer += dt;
      if (p.abilityPhase === 0) {
        if (p.parrySuccess) {
          // successful reflect → 80 dmg tornado
          p.abilityPhase = 1;
          p.parryWindow = 0;
          p.anim.play('backlash_counter', true);
          game.projectiles.spawn({
            type: 'tornado', friendly: true, pierce: true, maxPierce: 99,
            x: p.x + p.facing * 80, y: p.y - 80,
            vx: p.facing * 620, vy: 0,
            w: 150, h: 200, dmg: 80, life: 1.6, kb: 'launch', color: '#ffd24a',
          });
          game.fx.screenFlash(0.5, '#ffe9a8');
          game.camera.addTrauma(0.6);
          game.audio.play('spiritwave');
        } else if (p.abilityTimer >= 1.0) {
          // whiff → close vortex, 50 dmg
          p.abilityPhase = 1;
          p.anim.play('backlash_counter', true);
          const r = 170;
          game.fx.spawnShockwave(p.x, p.y, r, '#ffd24a');
          game.audio.play('windscar');
          game.camera.addTrauma(0.35);
          for (const e of game.enemies) {
            if (!e.alive) continue;
            const dx = e.x - p.x;
            if (Math.abs(dx) < r && Math.abs((e.y - e.h / 2) - (p.y - p.h / 2)) < r) {
              hitEnemy(game, e, 50, Math.sign(dx) || p.facing, 'heavy');
            }
          }
        }
      } else if (p.abilityTimer >= 1.0 + p.anim.duration('backlash_counter')) {
        p.activeAbility = null;
        p.lockMove = false;
      }
    },
  },
};
