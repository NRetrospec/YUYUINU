/**
 * enemies.js — enemy types on a shared FSM:
 *   patrol → alert (! popup) → chase → attack → hurt → death
 * Types: Street Thug, Rooftop Jumper (platform-hopping + shuriken),
 * Heavy Brawler mini-boss (telegraphed punch, slam shockwave, grab).
 *
 * NOTE: no enemy sprite sheets were provided with the project, so enemies
 * are canvas-drawn in a cel style with thick outlines to sit alongside the
 * character art. Swap drawBody() for sprites when sheets exist.
 */
import { CONFIG } from '../config.js';
import { StateMachine } from '../engine/statemachine.js';
import { moveAndCollide, groundBelow } from '../engine/physics.js';
import { hitPlayer } from './combat.js';

const TYPES = {
  thug: {
    hp: 40, w: 38, h: 120, speed: 130, patrol: 310,
    alertRange: 420, attackRange: 80, attackDmg: 10,
    attackWind: 0.42, attackActive: 0.12, attackRecover: 0.5,
    color: '#3d4a63', accent: '#202836', skin: '#e8bd96',
  },
  jumper: {
    hp: 30, w: 34, h: 104, speed: 260, patrol: 200,
    alertRange: 560, attackRange: 110, attackDmg: 15,
    attackWind: 0.3, attackActive: 0.14, attackRecover: 0.45,
    color: '#54324a', accent: '#2e1b29', skin: '#e8bd96',
    canJump: true, shurikenRange: 460, shurikenCooldown: 2.4,
  },
  brawler: {
    hp: 120, w: 64, h: 168, speed: 110, patrol: 140,
    alertRange: 520, attackRange: 120, attackDmg: 25,
    attackWind: 1.5, attackActive: 0.16, attackRecover: 0.8,
    color: '#5a3326', accent: '#33180f', skin: '#d9a87b',
    miniBoss: true, slamDmg: 15, slamRadius: 210, grabRange: 80,
  },
};

const SEPARATION = 104; // ~2 u min spacing

export class Enemy {
  constructor(type, x, y, zone = 0) {
    this.type = type;
    this.def = TYPES[type];
    this.zone = zone;
    this.x = x; this.y = y;
    this.prevX = x; this.prevY = y;
    this.spawnX = x;
    this.vx = 0; this.vy = 0;
    this.w = this.def.w; this.h = this.def.h;
    this.hp = this.def.hp;
    this.maxHP = this.def.hp;
    this.facing = Math.random() < 0.5 ? -1 : 1;
    this.grounded = false;
    this.dropTimer = 0;

    this.alive = true;
    this.deathTimer = 0;     // fade-out countdown after knockout
    this.removed = false;

    this.flash = 0;          // white hit flash (frames)
    this.freeze = 0;         // per-entity hitstop
    this.stun = 0;
    this.iframes = 0;
    this.bleed = 0;          // Iron Reaver DoT seconds
    this._bleedTick = 0;
    this.lastHitDir = 1;

    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.shurikenTimer = 1 + Math.random();
    this.alertFlash = 0;
    this._animT = Math.random() * 10;
    this._patrolDir = 1;
    this._jumpCd = 0;
    this._slamNext = false;

    // grab state (brawler)
    this.grabbing = 0;
    this.grabMash = 0;

    const self = this;
    this.fsm = new StateMachine(this, {
      patrol: {
        update(o, dt) {
          o.vx = o._patrolDir * o.def.speed * 0.45;
          o.facing = o._patrolDir;
          if (Math.abs(o.x - o.spawnX) > o.def.patrol) o._patrolDir = -Math.sign(o.x - o.spawnX);
          if (o.distToPlayer < o.def.alertRange && o.canSeePlayer) {
            o.fsm.set('alert');
          }
        },
      },
      alert: {
        enter(o) {
          o.vx = 0;
          o.alertFlash = 0.6;
          o.game.audio.play('alert');
          o.facing = Math.sign(o.game.player.x - o.x) || 1;
        },
        update(o) {
          if (o.fsm.time > 0.45) o.fsm.set('chase');
        },
      },
      chase: {
        update(o, dt) {
          const p = o.game.player;
          const dx = p.x - o.x;
          o.facing = Math.sign(dx) || 1;
          o.vx = o.facing * o.def.speed;

          // separation steering from other enemies
          for (const other of o.game.enemies) {
            if (other === o || !other.alive) continue;
            const d = o.x - other.x;
            if (Math.abs(d) < SEPARATION && Math.abs(other.y - o.y) < 60) {
              o.vx += Math.sign(d || (Math.random() - 0.5)) * o.def.speed * 0.55;
            }
          }

          // jumper: leap toward higher/lower platforms & throw shuriken
          if (o.def.canJump) {
            o._jumpCd -= dt;
            const dy = p.y - o.y;
            if (o.grounded && o._jumpCd <= 0 && dy < -90 && Math.abs(dx) < 420) {
              o.vy = -1280;
              o.grounded = false;
              o._jumpCd = 1.1;
            }
            if (o.grounded && dy > 60 && Math.abs(dx) < 200) o.dropTimer = 0.18;

            o.shurikenTimer -= dt;
            if (o.shurikenTimer <= 0 && Math.abs(dx) < o.def.shurikenRange && Math.abs(dx) > 130) {
              o.shurikenTimer = o.def.shurikenCooldown;
              const a = Math.atan2((p.y - p.h * 0.55) - (o.y - o.h * 0.6), dx);
              o.game.projectiles.spawn({
                type: 'shuriken', friendly: false, destructible: true,
                x: o.x + o.facing * 24, y: o.y - o.h * 0.6,
                vx: Math.cos(a) * 540, vy: Math.sin(a) * 540,
                w: 22, h: 22, dmg: 8, life: 2.2,
              });
              o.game.audio.play('whiff');
            }
          }

          // stop chasing if player far above and unreachable
          if (o.distToPlayer > o.def.alertRange * 1.6) {
            o.fsm.set('patrol');
            return;
          }
          if (Math.abs(dx) < o.def.attackRange && Math.abs(p.y - o.y) < 90 && o.attackCooldown <= 0) {
            // brawler: grab if very close, alternate slam
            if (o.def.miniBoss && Math.abs(dx) < o.def.grabRange && Math.random() < 0.35) {
              o.fsm.set('grab');
            } else {
              o.fsm.set('attack');
            }
          }
        },
      },
      attack: {
        enter(o) {
          o.vx = 0;
          o.attackTimer = 0;
          o._didHit = false;
          o.facing = Math.sign(o.game.player.x - o.x) || 1;
          o._slamNext = o.def.miniBoss && Math.random() < 0.45;
        },
        update(o, dt) {
          o.attackTimer += dt;
          const d = o.def;
          const wind = d.attackWind;
          if (o.attackTimer < wind) return; // telegraph (rendered as glow)

          if (!o._didHit && o.attackTimer < wind + d.attackActive) {
            if (o._slamNext) {
              // ground slam shockwave
              o._didHit = true;
              o.game.fx.spawnShockwave(o.x, o.y, d.slamRadius, '#ff9a5a');
              o.game.camera.addTrauma(0.4);
              o.game.audio.play('shockwave');
              const p = o.game.player;
              if (p.grounded && Math.abs(p.x - o.x) < d.slamRadius && Math.abs(p.y - o.y) < 80) {
                hitPlayer(o.game, d.slamDmg, Math.sign(p.x - o.x) || 1, 1.2);
              }
            } else {
              const p = o.game.player;
              const reach = d.attackRange + 14;
              if (Math.sign(p.x - o.x) === o.facing &&
                  Math.abs(p.x - o.x) < reach && Math.abs(p.y - o.y) < 100) {
                o._didHit = true;
                hitPlayer(o.game, d.attackDmg, o.facing, o.def.miniBoss ? 1.4 : 1);
              }
            }
          }
          if (o.attackTimer > wind + d.attackActive + d.attackRecover) {
            o.attackCooldown = o.def.miniBoss ? 1.2 : 0.9;
            o.fsm.set('chase');
          }
        },
      },
      grab: {
        enter(o) {
          o.vx = 0;
          o.grabbing = 0;
          o.grabMash = 0;
          o.facing = Math.sign(o.game.player.x - o.x) || 1;
        },
        update(o, dt) {
          const p = o.game.player;
          o.grabbing += dt;
          if (o.grabbing < 0.35) return; // grab lunge windup
          // try to catch
          if (o.grabbing < 0.5 && Math.abs(p.x - o.x) < o.def.grabRange + 20 &&
              Math.abs(p.y - o.y) < 90 && p.iframes <= 0) {
            // held: mash attack to escape
            p.x = o.x + o.facing * 50;
            p.vx = 0; p.vy = 0;
            if (o.game.input.justPressed('attack')) o.grabMash++;
            o.game.hud.showMashPrompt();
            if (o.grabMash >= 5) {
              o.grabbing = 99; // escaped
              p.vx = -o.facing * 500;
              p.vy = -300;
            } else if (o.grabbing >= 0.49) {
              o.grabbing = 0.35; // keep holding until mash or squeeze
              o.grabMash += 0; // squeeze damage tick
              o._squeezeT = (o._squeezeT || 0) + dt;
              if (o._squeezeT > 0.6) {
                o._squeezeT = 0;
                hitPlayer(o.game, 8, o.facing, 0.3);
              }
            }
          } else if (o.grabbing >= 0.5) {
            o.attackCooldown = 1.4;
            o.fsm.set('chase');
          }
        },
        exit(o) { o.game.hud.hideMashPrompt(); },
      },
      hurt: {
        enter(o) { o.vxLock = true; },
        update(o) {
          if (o.stun <= 0) o.fsm.set(o.distToPlayer < o.def.alertRange ? 'chase' : 'patrol');
        },
        exit(o) { o.vxLock = false; },
      },
      death: {
        enter(o) {
          o.alive = false;
          o.deathTimer = 0.9; // knockout anim + 0.5s fade handled in render
          o.vx = o.lastHitDir * 380;
          o.vy = -420;
        },
        update(o, dt) {
          o.deathTimer -= dt;
          if (o.deathTimer <= 0) o.removed = true;
        },
      },
    }, 'patrol');
  }

  get distToPlayer() {
    const p = this.game.player;
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    return Math.hypot(dx, dy);
  }

  get canSeePlayer() {
    return Math.abs(this.game.player.y - this.y) < 240;
  }

  kill(game) {
    if (!this.alive) return;
    game.audio.play(this.def.miniBoss ? 'bossdeath' : 'enemydeath');
    game.particles.emit({
      x: this.x, y: this.y - this.h / 2, count: this.def.miniBoss ? 30 : 16,
      colors: ['#ffaa44', '#ff6622', '#ffffff'],
      speedMin: 100, speedMax: 380, lifeMin: 0.3, lifeMax: 0.7,
      sizeMin: 3, sizeMax: 8, type: 'spark', gravity: 400,
    });
    game.player.kills++;
    this.fsm.set('death');
    game.onEnemyKilled(this);
  }

  update(game, dt) {
    this.game = game;
    this.prevX = this.x;
    this.prevY = this.y;

    if (this.removed) return;
    if (this.flash > 0) this.flash -= dt * 18; // ~2 frame white flash
    if (this.freeze > 0) { this.freeze -= dt; return; }

    this._animT += dt;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.alertFlash > 0) this.alertFlash -= dt;
    if (this.dropTimer > 0) this.dropTimer -= dt;

    // bleed DoT
    if (this.bleed > 0 && this.alive) {
      this.bleed -= dt;
      this._bleedTick += dt;
      if (this._bleedTick >= 0.5) {
        this._bleedTick = 0;
        this.hp -= 2.5;
        game.fx.spawnNumber(this.x, this.y - this.h, 2.5, false);
        if (this.hp <= 0) this.kill(game);
      }
    }

    if (this.stun > 0) {
      this.stun -= dt;
      if (this.alive && !this.fsm.is('death') && !this.fsm.is('hurt')) this.fsm.set('hurt');
    }

    if (this.alive && this.stun <= 0) this.fsm.update(dt);
    else if (!this.alive) this.fsm.update(dt);

    // physics
    this.vy += CONFIG.GRAVITY * 0.9 * dt;
    this.vy = Math.min(this.vy, CONFIG.MAX_FALL);
    if (this.stun > 0 || !this.alive) {
      // knockback friction
      this.vx *= 1 - Math.min(1, 6 * dt);
    }
    moveAndCollide(this, game.stage.solids, dt);

    // patrol edge check: turn around at platform edges
    if (this.alive && this.fsm.is('patrol') && this.grounded) {
      const ahead = this.x + this._patrolDir * (this.w / 2 + 14);
      if (!groundBelow(ahead, this.y, game.stage.solids, 60)) this._patrolDir *= -1;
    }
    // chase: don't run off ledges (except jumper)
    if (this.alive && this.fsm.is('chase') && this.grounded && !this.def.canJump) {
      const ahead = this.x + Math.sign(this.vx) * (this.w / 2 + 12);
      if (!groundBelow(ahead, this.y, game.stage.solids, 80)) this.vx = 0;
    }
  }

  // ── render ─────────────────────────────────────────────────────────────────

  render(game, alpha) {
    if (this.removed) return;
    const ctx = game.renderer.ctx;
    const cam = game.camRender;
    const ix = this.prevX + (this.x - this.prevX) * alpha - cam.x;
    const iy = this.prevY + (this.y - this.prevY) * alpha - cam.y;

    ctx.save();
    if (!this.alive) {
      ctx.globalAlpha = Math.max(0, Math.min(1, this.deathTimer / 0.5));
    }
    this.drawBody(ctx, ix, iy);
    ctx.restore();

    // alert "!"
    if (this.alertFlash > 0 || this.fsm.is('alert')) {
      ctx.save();
      ctx.font = 'bold 30px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      const yy = iy - this.h - 26 + Math.sin(this._animT * 18) * 2;
      ctx.strokeText('!', ix, yy);
      ctx.fillStyle = '#ffe14a';
      ctx.fillText('!', ix, yy);
      ctx.restore();
    }

    // mini-boss overhead HP bar
    if (this.def.miniBoss && this.alive && this.hp < this.maxHP) {
      const bw = 90, bh = 7;
      const bx = ix - bw / 2, by = iy - this.h - 20;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
      ctx.fillStyle = '#5c1212';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#ff4040';
      ctx.fillRect(bx, by, bw * Math.max(0, this.hp / this.maxHP), bh);
    } else if (this.alive && this.hp < this.maxHP) {
      const bw = 44, bh = 4;
      const bx = ix - bw / 2, by = iy - this.h - 14;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#ff4040';
      ctx.fillRect(bx, by, bw * Math.max(0, this.hp / this.maxHP), bh);
    }

    // telegraph glow during attack windup
    if (this.alive && this.fsm.is('attack') && this.attackTimer < this.def.attackWind) {
      const t = this.attackTimer / this.def.attackWind;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.45 * t;
      ctx.fillStyle = this._slamNext ? '#ff9a5a' : '#ffdd66';
      const fx = ix + this.facing * (this.w / 2 + 8);
      const fy = iy - this.h * 0.55;
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 14 + 10 * t;
      ctx.beginPath();
      ctx.arc(fx, fy, 9 + 7 * t, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** Cel-style placeholder body (no enemy sprites were provided). */
  drawBody(ctx, x, y) {
    const d = this.def;
    const t = this._animT;
    const run = Math.abs(this.vx) > 30 && this.grounded;
    const legSwing = run ? Math.sin(t * 11) * 0.5 : 0;
    const bob = run ? Math.abs(Math.sin(t * 11)) * -3 : Math.sin(t * 2.2) * 1.4;
    const ko = !this.alive;
    const flash = this.flash > 0;

    const scale = this.h / 120;

    ctx.save();
    ctx.translate(x, y + bob * scale);
    ctx.scale(this.facing < 0 ? -scale : scale, scale);
    if (ko) ctx.rotate(-0.9 * (1 - Math.max(0, this.deathTimer - 0.4) / 0.5));

    const body = flash ? '#ffffff' : d.color;
    const accent = flash ? '#ffffff' : d.accent;
    const skin = flash ? '#ffffff' : d.skin;
    const O = flash ? '#ffffff' : '#11131c'; // outline

    ctx.lineWidth = 3;
    ctx.strokeStyle = O;
    ctx.lineJoin = 'round';

    // legs
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 8, -42);
      ctx.rotate(legSwing * s);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(-7, 0, 14, 42, 4);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // torso
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-16, -96, 32, 56, 6);
    ctx.fill(); ctx.stroke();
    // jacket detail
    ctx.fillStyle = accent;
    ctx.fillRect(-3, -94, 6, 50);
    // arms
    const punching = this.alive && this.fsm.is('attack') && this.attackTimer >= this.def.attackWind;
    ctx.save();
    ctx.translate(10, -88);
    ctx.rotate(punching ? -0.1 : 0.35 + Math.sin(t * 2) * 0.05);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-5, 0, 11, punching ? 46 : 36, 5);
    ctx.fill(); ctx.stroke();
    // fist
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(0, punching ? 50 : 38, 6, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(-12, -88);
    ctx.rotate(-0.3 - Math.sin(t * 2) * 0.05);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-5, 0, 11, 34, 5);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // head
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(2, -108, 13, 14, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    // hair / bandana
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-11, -112);
    ctx.quadraticCurveTo(-2, -126, 13, -114);
    ctx.lineTo(13, -108);
    ctx.quadraticCurveTo(2, -116, -9, -106);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // eyes
    if (!flash) {
      ctx.fillStyle = ko ? '#222' : '#fff';
      ctx.fillRect(4, -111, 6, 3);
      if (!ko) {
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(7, -111, 2, 3);
      }
    }
    // brawler: spiked shoulder pads
    if (d.miniBoss && !flash) {
      ctx.fillStyle = '#8a6a4a';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * 16, -92, 9, 7, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }
}
