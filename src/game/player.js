/**
 * player.js — shared player controller; characters are data (characters.js).
 * Movement: Hollow Knight DNA — coyote time, jump buffer, variable jump
 * height, apex hang, fast-fall, double jump, dash with i-frames and
 * afterimages, squash & stretch (draw-scale only).
 * Combat: 3-hit cancelable combo, air plunge, attack buffering.
 */
import { CONFIG, DEBUG } from '../config.js';
import { CHARACTERS } from './characters.js';
import { Animator } from '../engine/animator.js';
import { moveAndCollide } from '../engine/physics.js';
import { hitEnemy, hitboxTouches } from './combat.js';
import { ABILITIES } from './abilities.js';

export class Player {
  constructor(animations) {
    this.animations = animations;
    this.characterId = 'yusuke';
    this.char = CHARACTERS.yusuke;
    this.anim = new Animator(animations.yusuke);

    // feet-anchored position
    this.x = 200; this.y = 0;
    this.prevX = 200; this.prevY = 0;
    this.vx = 0; this.vy = 0;
    this.w = this.char.hitbox.w;
    this.h = this.char.hitbox.h;
    this.facing = 1;
    this.grounded = false;

    // shared pools (persist across swaps)
    this.hp = this.char.maxHP;
    this.maxHP = this.char.maxHP;
    this.sp = 40;
    this.dead = false;

    // movement state
    this.coyote = 0;
    this.canDoubleJump = true;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashDir = 1;
    this.dropTimer = 0;
    this._ghostClock = 0;

    // squash & stretch (draw only)
    this.scaleX = 1; this.scaleY = 1;

    // combat state
    this.meleeRect = null;       // active melee hitbox (also kills shuriken)
    this.comboStep = 0;          // 0 = none, 1..3 current attack
    this.attackTimer = 0;        // time left in current attack anim
    this.chainWindow = 0;        // time left to chain the next hit
    this.queuedAttack = false;
    this.attackVictims = new Set();
    this.plunging = false;
    this.hurtTimer = 0;
    this.iframes = 0;
    this.freeze = 0;             // per-entity hitstop

    // abilities
    this.abilityIndex = 0;
    this.activeAbility = null;   // ability id currently executing
    this.abilityPhase = 0;       // ability-defined sub-state
    this.abilityTimer = 0;
    this.cooldowns = {};         // ability id -> seconds remaining
    this.parryWindow = 0;
    this.parrySuccess = false;
    this.lockMove = false;       // ability/charge movement lock

    // swap
    this.swapCooldown = 0;

    // run-stat tracking
    this.kills = 0;
    this.tookDamage = false;
    this._idleTime = 0;
  }

  get speed() { return CONFIG.RUN_SPEED * this.char.speedMult; }
  get attacking() { return this.comboStep > 0 && this.attackTimer > 0; }
  get busy() { return this.attacking || this.activeAbility || this.hurtTimer > 0 || this.dashTimer > 0; }

  /** Hot-swap character — preserves position, velocity, HP/SP pools. */
  setCharacter(id) {
    this.characterId = id;
    this.char = CHARACTERS[id];
    this.w = this.char.hitbox.w;
    this.h = this.char.hitbox.h;
    // HP pool is shared; clamp to the new character's max
    this.maxHP = this.char.maxHP;
    this.hp = Math.min(this.hp, this.maxHP);
    this.anim.setCharacter(this.animations[id]);
    this.anim.play('swap_in', true);
    this.cancelCombo();
    this.activeAbility = null;
    this.lockMove = false;
    this.abilityIndex = 0;
    this.swapCooldown = CONFIG.SWAP_COOLDOWN;
  }

  cancelCombo() {
    this.comboStep = 0;
    this.attackTimer = 0;
    this.chainWindow = 0;
    this.queuedAttack = false;
    this.attackVictims.clear();
  }

  get currentAbilityId() { return this.char.abilities[this.abilityIndex]; }

  // ────────────────────────────────────────────────────────────────────────

  update(game, dt) {
    const input = game.input;
    this.prevX = this.x;
    this.prevY = this.y;

    // per-entity hitstop: completely frozen (particles keep moving globally)
    if (this.freeze > 0) {
      this.freeze -= dt;
      return;
    }

    // ── timers ──
    if (this.dashCooldown > 0) this.dashCooldown -= dt;
    if (this.dropTimer > 0) this.dropTimer -= dt;
    if (this.hurtTimer > 0) this.hurtTimer -= dt;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.swapCooldown > 0) this.swapCooldown -= dt;
    if (this.chainWindow > 0) this.chainWindow -= dt;
    if (this.parryWindow > 0) this.parryWindow -= dt;
    for (const k of Object.keys(this.cooldowns)) {
      if (this.cooldowns[k] > 0) this.cooldowns[k] -= dt;
    }
    this.coyote = this.grounded ? CONFIG.COYOTE_TIME : Math.max(0, this.coyote - dt);

    // SP regen
    this.sp = Math.min(CONFIG.SP_MAX, this.sp + CONFIG.SP_REGEN * dt);

    // squash & stretch recovery
    const rec = Math.min(1, dt / CONFIG.SQUASH_RECOVER);
    this.scaleX += (1 - this.scaleX) * rec;
    this.scaleY += (1 - this.scaleY) * rec;

    if (this.dead) {
      this.vx *= 0.9;
      this._integrate(game, dt);
      this.anim.update(dt);
      return;
    }

    // ── ability execution (may lock movement / consume the frame) ──
    if (this.activeAbility) {
      const ability = ABILITIES[this.activeAbility];
      ability.update(this, game, dt);
    }

    // ── ability cycling ──
    if (input.justPressed('cycle') && !this.activeAbility) {
      this.abilityIndex = (this.abilityIndex + 1) % this.char.abilities.length;
      game.audio.play('uitick');
      game.hud.onAbilityCycled();
    }

    // ── ability cast ──
    if (input.justPressed('special') && !this.activeAbility && !this.attacking &&
        this.hurtTimer <= 0 && this.dashTimer <= 0) {
      const id = this.currentAbilityId;
      const ability = ABILITIES[id];
      const cd = this.cooldowns[id] || 0;
      if (cd <= 0 && (this.sp >= ability.spCost || DEBUG.enabled)) {
        if (!DEBUG.enabled) this.sp -= ability.spCost;
        this.cooldowns[id] = ability.cooldown;
        this.activeAbility = id;
        this.abilityPhase = 0;
        this.abilityTimer = 0;
        ability.start(this, game);
      } else {
        game.audio.play('whiff');
        game.hud.flashSPBar();
      }
    }

    // ── movement ──
    this._updateMovement(game, dt);

    // ── melee combat ──
    this._updateAttacks(game, dt);

    // ── physics ──
    this._integrate(game, dt);

    // ── drive animation ──
    this._driveAnim(game, dt);
  }

  // ── movement ─────────────────────────────────────────────────────────────

  _updateMovement(game, dt) {
    const input = game.input;
    const locked = this.hurtTimer > 0 || this.lockMove;

    // dash
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.vx = this.dashDir * CONFIG.DASH_SPEED;
      this.vy = 0;
      this._ghostClock -= dt;
      if (this._ghostClock <= 0) {
        this._ghostClock = CONFIG.DASH_TIME / CONFIG.DASH_GHOSTS;
        const img = game.assets.image(this.anim.frameId);
        const meta = game.frameMeta[this.anim.frameId];
        game.fx.spawnGhost(img, meta, this.x, this.y, this.facing < 0, this.char.auraColor);
      }
      if (this.dashTimer <= 0) this.vx *= 0.25;
      return;
    }

    if (input.justPressed('dash') && this.dashCooldown <= 0 && !locked && !this.activeAbility) {
      this.dashTimer = CONFIG.DASH_TIME;
      this.dashCooldown = CONFIG.DASH_COOLDOWN;
      this.dashDir = input.axisX !== 0 ? input.axisX : this.facing;
      this.facing = this.dashDir;
      this.iframes = Math.max(this.iframes, CONFIG.DASH_TIME + 0.04);
      this.cancelCombo(); // animation canceling: attack -> dash
      this.plunging = false;
      game.audio.play('dash');
      game.particles.dashBurst(this.x, this.y - this.h * 0.4, this.dashDir, this.char.auraColor);
      return;
    }

    // horizontal
    const axis = locked || (this.attacking && this.grounded) ? 0 : input.axisX;
    const accel = this.speed / CONFIG.RUN_ACCEL_TIME * (this.grounded ? 1 : CONFIG.AIR_CONTROL);
    const decel = this.speed / CONFIG.RUN_DECEL_TIME * (this.grounded ? 1 : 0.4);
    if (axis !== 0) {
      if (!this.attacking && !this.activeAbility) this.facing = axis;
      this.vx += axis * accel * dt;
      this.vx = Math.max(-this.speed, Math.min(this.speed, this.vx));
    } else {
      if (this.vx > 0) this.vx = Math.max(0, this.vx - decel * dt);
      else this.vx = Math.min(0, this.vx + decel * dt);
    }

    // drop through one-way platforms
    if (this.grounded && input.isDown('down') && input.justPressed('jump')) {
      this.dropTimer = CONFIG.DROP_THROUGH_TIME;
      this.grounded = false;
      input.consume('jump');
      return;
    }

    // jump (buffered) — cancels ground attacks (fluidity)
    const wantJump = input.buffered('jump', CONFIG.JUMP_BUFFER);
    if (wantJump && !locked) {
      if (this.coyote > 0) {
        input.consume('jump');
        this.vy = -CONFIG.JUMP_VELOCITY * this.char.jumpMult;
        this.grounded = false;
        this.coyote = 0;
        this.canDoubleJump = true;
        this.cancelCombo();
        this.scaleY = CONFIG.JUMP_STRETCH;
        this.scaleX = 2 - CONFIG.JUMP_STRETCH;
        game.audio.play('jump');
        game.particles.landDust(this.x, this.y, 0.5);
        this.anim.play('jump', true);
      } else if (input.justPressed('jump') && this.canDoubleJump) {
        input.consume('jump');
        this.vy = -CONFIG.DOUBLE_JUMP_VELOCITY * this.char.jumpMult;
        this.canDoubleJump = false;
        this.cancelCombo();
        this.scaleY = CONFIG.JUMP_STRETCH;
        this.scaleX = 2 - CONFIG.JUMP_STRETCH;
        game.audio.play('doublejump');
        game.particles.auraBurst(this.x, this.y - 16, this.char.auraColor);
        this.anim.play('jump', true);
      }
    }

    // variable jump height: early release cuts upward velocity
    if (!input.isDown('jump') && this.vy < 0) {
      this.vy *= 1 - (1 - CONFIG.JUMP_CUT_MULT) * Math.min(1, dt * 22);
    }
  }

  // ── combat ───────────────────────────────────────────────────────────────

  _updateAttacks(game, dt) {
    const input = game.input;
    this.meleeRect = null;
    if (this.hurtTimer > 0 || this.activeAbility || this.dashTimer > 0) return;

    // air plunge
    if (!this.grounded && !this.plunging && input.justPressed('attack')) {
      input.consume('attack');
      this.plunging = true;
      this.cancelCombo();
      this.vy = Math.max(this.vy, CONFIG.PLUNGE_SPEED * 0.4);
      this.anim.play('plunge', true);
      game.audio.play('whiff');
      return;
    }
    if (this.plunging) {
      this.vy = Math.min(CONFIG.MAX_FALL, this.vy + CONFIG.PLUNGE_SPEED * 4 * dt);
      return;
    }

    // ground combo (buffered attacks fire on landing/recovery)
    const wantAttack = input.buffered('attack', CONFIG.ATTACK_BUFFER);
    if (wantAttack && this.grounded) {
      if (this.comboStep === 0) {
        input.consume('attack');
        this._startComboHit(game, 1);
      } else if (this.attackTimer > 0) {
        // mid-attack: queue the next hit
        this.queuedAttack = true;
        input.consume('attack');
      } else if (this.chainWindow > 0) {
        input.consume('attack');
        this._startComboHit(game, Math.min(this.comboStep + 1, 3));
      }
    }

    if (this.attackTimer > 0) {
      this.attackTimer -= dt;
      const data = this.char.combo[this.comboStep - 1];
      const dur = this.anim.duration(data.anim);
      const t = dur - this.attackTimer;

      // active hit window
      if (t >= data.active[0] && t <= data.active[1]) {
        const reachY = data.hitH;
        const rect = {
          x: this.facing > 0 ? this.x : this.x - data.reach,
          y: this.y - this.h * 0.35 - reachY / 2,
          w: data.reach,
          h: reachY,
        };
        this.meleeRect = rect; // exposed for destructible projectiles
        let connected = false;
        for (const e of game.enemies) {
          if (!e.alive || this.attackVictims.has(e)) continue;
          if (hitboxTouches(rect, e)) {
            this.attackVictims.add(e);
            connected = true;
            const dmg = this.char.attackPower * data.dmgMult;
            hitEnemy(game, e, dmg, this.facing, data.kb === 'launch' ? 'launch' : (this.comboStep === 2 ? 'med' : 'light'), {
              crit: this.comboStep === 3,
              sfx: `hit${this.comboStep}`,
            });
          }
        }
        if (connected && this.comboStep === 3) {
          game.camera.addTrauma(0.15);
        }
      }

      if (this.attackTimer <= 0) {
        // attack anim over → chain window opens
        this.chainWindow = CONFIG.COMBO_WINDOW;
        if (this.queuedAttack) {
          this.queuedAttack = false;
          this._startComboHit(game, Math.min(this.comboStep + 1, 3));
        }
      }
    } else if (this.comboStep > 0 && this.chainWindow <= 0) {
      this.comboStep = 0;
    }
  }

  _startComboHit(game, step) {
    const data = this.char.combo[step - 1];
    this.comboStep = step;
    this.attackTimer = this.anim.duration(data.anim);
    this.chainWindow = 0;
    this.attackVictims.clear();
    this.anim.restart(data.anim);
    // step forward slightly into the hit
    this.vx = this.facing * 60;
    if (step === 3) game.audio.play('whiff');
  }

  // ── physics ──────────────────────────────────────────────────────────────

  _integrate(game, dt) {
    if (this.dashTimer <= 0) {
      // gravity with apex hang + fast fall
      let g = CONFIG.GRAVITY;
      if (!this.grounded) {
        if (Math.abs(this.vy) < CONFIG.APEX_THRESHOLD) g *= CONFIG.APEX_GRAVITY_MULT;
        else if (this.vy > 0) g *= CONFIG.FALL_GRAVITY_MULT;
      }
      this.vy += g * dt;
      this.vy = Math.min(this.vy, CONFIG.MAX_FALL);
    }

    const fallSpeed = this.vy;
    const res = moveAndCollide(this, game.stage.solids, dt);

    if (res.landed) {
      this.canDoubleJump = true;
      const strength = Math.min(1.5, fallSpeed / CONFIG.MAX_FALL + 0.25);
      game.particles.landDust(this.x, this.y, strength);
      this.scaleX = CONFIG.LAND_SQUASH;
      this.scaleY = 2 - CONFIG.LAND_SQUASH;
      game.audio.play('land');

      if (this.plunging) {
        this._plungeImpact(game);
      } else if (this.hurtTimer <= 0 && !this.activeAbility) {
        this.anim.play('land');
      }
    }

    // world floor safety
    if (this.y > game.stage.height + 200) {
      this.y = game.stage.height - 100;
      this.vy = 0;
    }
    // stage walls
    const halfW = this.w / 2;
    if (this.x < halfW) { this.x = halfW; this.vx = Math.max(0, this.vx); }
    if (this.x > game.stage.length - halfW) {
      this.x = game.stage.length - halfW;
      this.vx = Math.min(0, this.vx);
    }
  }

  _plungeImpact(game) {
    this.plunging = false;
    const data = this.char.plunge;
    const r = data.radius;
    game.fx.spawnShockwave(this.x, this.y, r, this.char.auraColor);
    game.particles.landDust(this.x, this.y, 1.5);
    game.camera.addTrauma(CONFIG.SHAKE_MED);
    game.audio.play('shockwave');
    for (const e of game.enemies) {
      if (!e.alive) continue;
      const dx = e.x - this.x;
      const dy = (e.y - e.h / 2) - (this.y - this.h / 2);
      if (dx * dx + dy * dy < r * r) {
        hitEnemy(game, e, this.char.attackPower * data.dmgMult, Math.sign(dx) || this.facing, 'med');
      }
    }
  }

  // ── animation ────────────────────────────────────────────────────────────

  _driveAnim(game, dt) {
    const a = this.anim;
    if (this.dead) {
      a.play('hurt', true);
      a.update(dt);
      return;
    }

    if (this.hurtTimer > 0 || this.activeAbility || this.plunging) {
      a.update(dt);
      return;
    }
    if (this.dashTimer > 0) {
      a.play('dash');
    } else if (this.attacking) {
      // attack anim was set by restart()
    } else if (!this.grounded) {
      if (this.vy > 60) a.play('fall');
      // rising keeps 'jump'
    } else {
      const spd = Math.abs(this.vx);
      if (spd > this.speed * 0.25) a.play('run');
      else if (a.state !== 'land' || a.done) a.play('idle');
    }
    a.update(dt);
  }

  // ── render ───────────────────────────────────────────────────────────────

  render(game, alpha) {
    const cam = game.camRender;
    const ix = this.prevX + (this.x - this.prevX) * alpha;
    const iy = this.prevY + (this.y - this.prevY) * alpha;
    const frameId = this.anim.frameId;
    const img = game.assets.image(frameId);
    const meta = game.frameMeta[frameId];
    const cfg = this.anim.cfg();

    // placeholder run-cycle bob: translation only, sprites untouched
    let bobY = 0;
    if (cfg.bob) {
      this._idleTime += 0;
      bobY = Math.abs(Math.sin(performance.now() / 70)) * -5;
    }

    // i-frame flicker
    let drawAlpha = 1;
    if (this.iframes > 0 && this.dashTimer <= 0 && !this.dead) {
      drawAlpha = (Math.floor(performance.now() / 60) % 2 === 0) ? 0.45 : 0.9;
    }
    if (this.dead) drawAlpha = 0.8;

    game.renderer.drawSprite({
      img, meta,
      x: ix - cam.x,
      y: iy - cam.y + bobY,
      flip: this.facing < 0,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
      alpha: drawAlpha,
      flash: this.hurtTimer > 0 ? this.hurtTimer / CONFIG.PLAYER_HURT_TIME : 0,
    });

    // parry shimmer
    if (this.parryWindow > 0) {
      const ctx = game.renderer.ctx;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(performance.now() / 40);
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(ix - cam.x, iy - cam.y - this.h / 2, this.w + 26, this.h * 0.65, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}
