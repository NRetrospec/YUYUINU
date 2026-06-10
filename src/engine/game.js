/**
 * game.js — main loop (fixed 60 Hz timestep, accumulator, interpolated
 * rendering, max-substep clamp, visibilitychange pause) and game-state
 * orchestration: title → playing ⇄ switch/pause → results / game over.
 */
import { CONFIG, DEBUG } from '../config.js';
import { Renderer } from './renderer.js';
import { Input } from './input.js';
import { AudioMan } from './audio.js';
import { Camera } from './camera.js';
import { Particles } from './particles.js';
import { Assets } from './assets.js';
import { Player } from '../game/player.js';
import { Projectiles } from '../game/abilities.js';
import { Stage } from '../game/stage.js';
import { HUD } from '../game/hud.js';
import { SwitchMenu } from '../game/switchmenu.js';
import { FX } from '../game/fx.js';
import { CHARACTERS } from '../game/characters.js';

export class Game {
  constructor(canvas) {
    this.renderer = new Renderer(canvas);
    this.input = new Input(window);
    this.audio = new AudioMan();
    this.assets = new Assets();
    this.particles = new Particles();
    this.fx = new FX();
    this.camera = new Camera(CONFIG.WIDTH, CONFIG.HEIGHT);
    this.projectiles = new Projectiles();

    this.state = 'loading';
    this.loadProgress = 0;

    this.accumulator = 0;
    this.lastTime = 0;
    this.rafId = 0;
    this.timeScale = 1;
    this.slowmoTimer = 0;
    this.fps = 0;
    this._fpsCounter = 0;
    this._fpsClock = 0;

    this.enemies = [];
    this.camRender = { x: 0, y: 0, zoom: 1 };
    this.runStats = { time: 0, score: 0 };
    this._titleClock = 0;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.state = 'paused';
      this.lastTime = performance.now();
      this.accumulator = 0;
    });

    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  async load() {
    const frames = await (await fetch('./public/sprites/frames/frames.json')).json();
    this.frameMeta = frames;
    const manifest = {
      images: {
        bgFar: './public/images/bg-city-far.jpg',
        bgMid: './public/images/bg-city-mid.jpg',
        bgNear: './public/images/bg-city-near.jpg',
      },
      json: {
        animations: './src/data/animations.json',
        stage01: './src/data/stage01.json',
      },
    };
    for (const id of Object.keys(frames)) {
      manifest.images[id] = `./public/sprites/frames/${id}.png`;
    }
    await this.assets.loadAll(manifest, (p) => { this.loadProgress = p; });

    this.animations = this.assets.data('animations');
    this.hud = new HUD(this.assets, this.frameMeta);
    this.switchMenu = new SwitchMenu(this.assets, this.frameMeta);
    this.state = 'title';
  }

  startRun() {
    const stageData = this.assets.data('stage01');
    this.stage = new Stage(stageData, this.assets);
    this.player = new Player(this.animations);
    this.player.x = stageData.playerStart.x;
    this.player.y = stageData.playerStart.y;
    this.player.prevX = this.player.x;
    this.player.prevY = this.player.y;
    this.stage.spawnEnemies(this);
    this.projectiles = new Projectiles();
    this.camera.setBounds(0, 0, this.stage.length, this.stage.height);
    this.camera.snapTo(this.player.x, this.player.y - 140);
    this.runStats = { time: 0, score: 0 };
    this.timeScale = 1;
    this.state = 'playing';
    this.hud.showTitleCard(this.stage.name);
    this.audio.startMusic();
    this.audio.setIntensity(0);
  }

  onEnemyKilled(enemy) {
    // orb drops
    const n = enemy.def.miniBoss ? 5 : 1 + (Math.random() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      this.stage.spawnOrb('spSmall', enemy.x + (Math.random() * 40 - 20), enemy.y - 30, true);
    }
    this.runStats.score += enemy.def.miniBoss ? 800 : enemy.type === 'jumper' ? 150 : 100;
    // combo multiplier bonus
    this.runStats.score += Math.min(10, this.hud.combo) * 5;

    if (enemy.def.miniBoss) {
      // slow-mo + punch-zoom on mini-boss death
      this.timeScale = CONFIG.BOSS_KILL_SLOWMO;
      this.slowmoTimer = CONFIG.BOSS_KILL_SLOWMO_TIME;
      this.camera.punchZoom(CONFIG.BOSS_KILL_ZOOM);
      this.fx.screenFlash(0.35, '#fff3d0');
      // large orb shower
      for (let i = 0; i < 4; i++) {
        this.stage.spawnOrb('spSmall', enemy.x + (Math.random() * 120 - 60), enemy.y - 60, true);
      }
    }
  }

  onStageClear() {
    if (this.state !== 'playing') return;
    this.state = 'clearing';
    this._clearT = 0;
    this.timeScale = CONFIG.CLEAR_SLOWMO;
    this.audio.play('clear');
    this.audio.setIntensity(0);
  }

  start() {
    this.lastTime = performance.now();
    const loop = (now) => {
      this.rafId = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  // ── frame: accumulate fixed updates, render interpolated ─────────────────

  frame(now) {
    let frameTime = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (frameTime > CONFIG.FIXED_DT * CONFIG.MAX_SUBSTEPS) {
      frameTime = CONFIG.FIXED_DT * CONFIG.MAX_SUBSTEPS;
    }
    this.accumulator += frameTime;

    this.input.update();

    let steps = 0;
    while (this.accumulator >= CONFIG.FIXED_DT && steps < CONFIG.MAX_SUBSTEPS) {
      this.update(CONFIG.FIXED_DT);
      this.accumulator -= CONFIG.FIXED_DT;
      steps++;
    }

    const alpha = this.accumulator / CONFIG.FIXED_DT;
    this.render(alpha);

    // fps counter
    this._fpsCounter++;
    this._fpsClock += frameTime;
    if (this._fpsClock >= 0.5) {
      this.fps = Math.round(this._fpsCounter / this._fpsClock);
      this._fpsCounter = 0;
      this._fpsClock = 0;
    }
  }

  // ── fixed update ──────────────────────────────────────────────────────────

  update(dt) {
    // global toggles
    if (this.input.justPressed('debug')) DEBUG.enabled = !DEBUG.enabled;
    if (this.input.justPressed('crt')) this.renderer.crtEnabled = !this.renderer.crtEnabled;

    switch (this.state) {
      case 'loading':
        break;

      case 'title':
        this._titleClock += dt;
        if (this.input.justPressed('confirm') || this.input.justPressed('attack') ||
            this.input.justPressed('jump')) {
          this.audio.unlock();
          this.audio.play('uiconfirm');
          this.input.consume('jump');
          this.input.consume('attack');
          this.startRun();
        }
        break;

      case 'playing':
        this.updatePlaying(dt);
        break;

      case 'switching': {
        // logic frozen; particles/UI animate at low speed for life
        const slow = dt * 0.18;
        this.particles.update(slow);
        this.fx.update(slow);
        this.hud.update(this, dt);
        if (!this.switchMenu.update(this, dt)) {
          this.state = 'playing';
        }
        break;
      }

      case 'paused':
        if (this.input.justPressed('pause') || this.input.justPressed('confirm')) {
          this.input.consume('jump');
          this.state = 'playing';
        }
        break;

      case 'clearing': {
        // slow-mo wind down → white fade → results
        this._clearT += dt;
        this.updateWorld(dt * this.timeScale);
        if (this._clearT > 1.1) {
          this.fx.screenFlash(1, '#ffffff');
        }
        if (this._clearT > 1.45) {
          this.timeScale = 1;
          this.state = 'results';
          this._resultsT = 0;
          this.audio.stopMusic();
        }
        break;
      }

      case 'results':
        this._resultsT += dt;
        if (this._resultsT > 1.2 &&
            (this.input.justPressed('confirm') || this.input.justPressed('attack'))) {
          this.input.consume('attack');
          this.audio.play('uiconfirm');
          this.state = 'title';
          this._titleClock = 0;
        }
        break;

      case 'gameover':
        this._gameOverT += dt;
        if (this._gameOverT > 1 &&
            (this.input.justPressed('confirm') || this.input.justPressed('attack'))) {
          this.input.consume('attack');
          this.startRun();
        }
        break;
    }
  }

  updatePlaying(dt) {
    // pause
    if (this.input.justPressed('pause')) {
      this.state = 'paused';
      return;
    }
    // switch menu
    if (this.input.justPressed('switch') && !this.player.dead) {
      if (this.switchMenu.show(this)) {
        this.state = 'switching';
        return;
      }
    }

    // slow-mo decay
    if (this.slowmoTimer > 0) {
      this.slowmoTimer -= dt;
      if (this.slowmoTimer <= 0) this.timeScale = 1;
    }
    const sdt = dt * this.timeScale;

    this.runStats.time += sdt;
    this.updateWorld(sdt);

    // game over
    if (this.player.dead && !this._deadHandled) {
      this._deadHandled = true;
      this.camera.addTrauma(0.7);
      this.audio.setIntensity(0);
    }
    if (this.player.dead) {
      this._deadClock = (this._deadClock || 0) + dt;
      if (this._deadClock > 1.6) {
        this._deadClock = 0;
        this._deadHandled = false;
        this._gameOverT = 0;
        this.state = 'gameover';
      }
    }

    // HUD always ticks at real dt (UI motion stays crisp in slow-mo)
    this.hud.update(this, dt);
  }

  /** World simulation step (shared by playing & clearing states). */
  updateWorld(dt) {
    if (dt <= 0) return;
    this.stage.update(this, dt);
    this.player.update(this, dt);
    for (const e of this.enemies) e.update(this, dt);
    this.projectiles.update(this, dt);
    this.particles.update(dt);
    this.fx.update(dt);
    this.camera.update(dt, {
      x: this.player.x,
      y: this.player.y,
      facing: this.player.facing,
      grounded: this.player.grounded,
    });
  }

  // ── render ────────────────────────────────────────────────────────────────

  render(alpha) {
    const ctx = this.renderer.begin();

    switch (this.state) {
      case 'loading':
        this.renderLoading(ctx);
        break;
      case 'title':
        this.renderTitle(ctx);
        break;
      case 'playing':
      case 'switching':
      case 'paused':
      case 'clearing':
      case 'gameover':
        this.renderGame(ctx, alpha);
        break;
      case 'results':
        this.renderGame(ctx, alpha);
        this.renderResults(ctx);
        break;
    }

    this.renderer.drawCRT();
    this.renderer.present();
  }

  renderGame(ctx, alpha) {
    const cam = this.camera.renderPos(alpha);
    this.camRender = cam;

    // punch-zoom around screen center
    const zooming = cam.zoom > 1.002;
    if (zooming) {
      ctx.save();
      ctx.translate(CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-CONFIG.WIDTH / 2, -CONFIG.HEIGHT / 2);
    }

    // layered draw order
    this.stage.renderBackground(this.renderer, cam);
    this.stage.renderWorld(this.renderer, cam);
    this.fx.renderWorld(this.renderer, cam.x, cam.y);
    for (const e of this.enemies) e.render(this, alpha);
    this.player.render(this, alpha);
    this.projectiles.render(ctx, cam.x, cam.y);
    this.particles.render(ctx, cam.x, cam.y);
    this.fx.renderNumbers(ctx, cam.x, cam.y);

    // bottom fog
    const fog = ctx.createLinearGradient(0, CONFIG.HEIGHT - 70, 0, CONFIG.HEIGHT);
    fog.addColorStop(0, 'rgba(8,8,24,0)');
    fog.addColorStop(1, 'rgba(8,8,24,0.45)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, CONFIG.HEIGHT - 70, CONFIG.WIDTH, 70);

    if (zooming) ctx.restore();

    // HUD & overlays (never zoomed)
    this.hud.render(this);
    this.switchMenu.render(this);
    this.fx.renderScreen(ctx);

    if (this.state === 'paused') this.renderPaused(ctx);
    if (this.state === 'gameover') this.renderGameOver(ctx);
    if (DEBUG.enabled) this.renderDebug(ctx, this.camRender);
  }

  renderLoading(ctx) {
    ctx.fillStyle = '#05050f';
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    ctx.textAlign = 'center';
    ctx.font = 'bold 18px "Courier New", monospace';
    ctx.fillStyle = '#7de0ff';
    ctx.fillText('LOADING SPIRIT ENERGY...', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 20);
    const bw = 320;
    ctx.strokeStyle = '#39415a';
    ctx.strokeRect(CONFIG.WIDTH / 2 - bw / 2, CONFIG.HEIGHT / 2, bw, 12);
    ctx.fillStyle = '#4db8ff';
    ctx.fillRect(CONFIG.WIDTH / 2 - bw / 2 + 2, CONFIG.HEIGHT / 2 + 2, (bw - 4) * this.loadProgress, 8);
  }

  renderTitle(ctx) {
    const t = this._titleClock;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;

    // bg: far skyline slow pan
    const far = this.assets.image('bgFar');
    const ox = (t * 12) % far.width;
    ctx.drawImage(far, -ox, -40);
    ctx.drawImage(far, far.width - ox, -40);
    ctx.fillStyle = 'rgba(5,5,18,0.66)';
    ctx.fillRect(0, 0, W, H);

    // characters flanking the title (native sprites)
    const yImg = this.assets.image('yusuke_gun_0');
    const yMeta = this.frameMeta['yusuke_gun_0'];
    const iImg = this.assets.image('inu_idle_0');
    const iMeta = this.frameMeta['inu_idle_0'];
    const baseY = H * 0.78;
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.drawImage(yImg, Math.round(W * 0.22 - yMeta.ax), Math.round(baseY - yMeta.ay));
    ctx.save();
    ctx.translate(Math.round(W * 0.78 + iMeta.ax), Math.round(baseY - iMeta.ay));
    ctx.scale(-1, 1);
    ctx.drawImage(iImg, 0, 0);
    ctx.restore();
    // auras
    for (const [x, color] of [[W * 0.22, '#4db8ff'], [W * 0.78, '#ffb347']]) {
      const g = ctx.createRadialGradient(x, baseY - 70, 0, x, baseY - 70, 130);
      g.addColorStop(0, `${color}30`);
      g.addColorStop(1, `${color}00`);
      ctx.fillStyle = g;
      ctx.fillRect(x - 130, baseY - 210, 260, 260);
    }
    ctx.restore();

    // title
    ctx.textAlign = 'center';
    const ty = H * 0.3;
    ctx.font = 'bold 64px "Courier New", monospace';
    ctx.shadowColor = '#4db8ff';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#bfe9ff';
    ctx.fillText('SPIRIT', W / 2, ty);
    ctx.shadowColor = '#ffb347';
    ctx.fillStyle = '#ffd9a8';
    ctx.fillText('CROSSOVER', W / 2, ty + 62);
    ctx.shadowBlur = 0;
    ctx.font = '14px "Courier New", monospace';
    ctx.fillStyle = '#8a93ad';
    ctx.fillText('~ YUSUKE × INUYASHA — DOWNTOWN JAPAN ~', W / 2, ty + 96);

    if (Math.sin(t * 3.2) > -0.2) {
      ctx.font = 'bold 17px "Courier New", monospace';
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText('PRESS ATTACK / ENTER TO START', W / 2, H * 0.62);
    }
    ctx.font = '11px "Courier New", monospace';
    ctx.fillStyle = '#5e677f';
    ctx.fillText('A/D MOVE · SPACE JUMP · J ATTACK · K SPECIAL · Q CYCLE · SHIFT DASH · TAB SWITCH', W / 2, H * 0.93);
    ctx.fillText('GAMEPAD SUPPORTED · F1 DEBUG · F2 CRT', W / 2, H * 0.965);
  }

  renderPaused(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px "Courier New", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2);
    ctx.font = '13px "Courier New", monospace';
    ctx.fillStyle = '#8a93ad';
    ctx.fillText('ESC TO RESUME', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 30);
  }

  renderGameOver(ctx) {
    const t = Math.min(1, this._gameOverT ?? 0);
    ctx.fillStyle = `rgba(10,0,0,${0.62 * t})`;
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    ctx.textAlign = 'center';
    ctx.font = 'bold 48px "Courier New", monospace';
    ctx.shadowColor = '#ff3030';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#ff5e5e';
    ctx.fillText('YOU DIED', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 10);
    ctx.shadowBlur = 0;
    if (this._gameOverT > 1 && Math.sin(performance.now() / 300) > 0) {
      ctx.font = '14px "Courier New", monospace';
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText('PRESS ATTACK TO RETRY', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 40);
    }
  }

  renderResults(ctx) {
    const t = this._resultsT;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;
    ctx.fillStyle = `rgba(4,6,16,${Math.min(0.85, t * 2)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';

    // STAGE CLEAR stamp
    const stampT = Math.min(1, t / 0.25);
    ctx.save();
    ctx.translate(W / 2, H * 0.24);
    ctx.scale(2.2 - 1.2 * stampT, 2.2 - 1.2 * stampT);
    ctx.globalAlpha = stampT;
    ctx.font = 'bold 52px "Courier New", monospace';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.strokeText('STAGE CLEAR!', 0, 0);
    ctx.fillStyle = '#9fff bb'.replace(' ', '');
    ctx.fillStyle = '#9fffbb';
    ctx.fillText('STAGE CLEAR!', 0, 0);
    ctx.restore();

    const p = this.player;
    const st = this.stage;
    const noDamage = !p.tookDamage && p.hp >= p.maxHP;
    const time = this.runStats.time;
    const mins = Math.floor(time / 60);
    const secs = (time % 60).toFixed(1);
    const collectBonus = st.largeFound * 200;
    const noDmgBonus = noDamage ? 1000 : 0;
    const total = this.runStats.score + collectBonus + noDmgBonus;

    const rows = [
      ['TIME', `${mins}:${secs.padStart(4, '0')}`],
      ['KNOCKOUTS', `${p.kills}`],
      ['SPIRIT ORBS', `${st.largeFound}/${st.largeTotal}  (+${collectBonus})`],
      ['NO-DAMAGE BONUS', noDamage ? `+${noDmgBonus}` : '—'],
      ['SCORE', `${total}`],
    ];
    ctx.font = '17px "Courier New", monospace';
    rows.forEach(([label, value], i) => {
      const rowT = Math.min(1, Math.max(0, (t - 0.5 - i * 0.18) / 0.2));
      if (rowT <= 0) return;
      ctx.globalAlpha = rowT;
      const y = H * 0.42 + i * 38 + (1 - rowT) * 14;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#8a93ad';
      ctx.fillText(label, W * 0.3, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = i === rows.length - 1 ? '#ffd24a' : '#ffffff';
      ctx.fillText(value, W * 0.7, y);
    });
    ctx.globalAlpha = 1;

    if (t > 1.6 && Math.sin(performance.now() / 300) > 0) {
      ctx.textAlign = 'center';
      ctx.font = '14px "Courier New", monospace';
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText('PRESS ATTACK TO CONTINUE', W / 2, H * 0.85);
    }
  }

  renderDebug(ctx, cam) {
    ctx.save();
    ctx.font = '11px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#00ff88';
    const p = this.player;
    const lines = [
      `FPS ${this.fps}  state:${this.state}  ts:${this.timeScale.toFixed(2)}`,
      `player x:${p?.x.toFixed(0)} y:${p?.y.toFixed(0)} vx:${p?.vx.toFixed(0)} vy:${p?.vy.toFixed(0)} ${p?.grounded ? 'GND' : 'AIR'}`,
      `enemies:${this.enemies.filter((e) => e.alive).length}/${this.enemies.length}  particles:${this.particles.activeCount}  proj:${this.projectiles.activeCount}`,
      `anim:${p?.anim.state}#${p?.anim.frameIndex}  combo:${p?.comboStep}  sp:${p?.sp.toFixed(0)}  F1 dbg · freeSP:${DEBUG.freeSP}`,
    ];
    lines.forEach((l, i) => ctx.fillText(l, 10, 72 + i * 14));

    if (p) {
      // hurtbox
      ctx.strokeStyle = '#00ff00';
      ctx.strokeRect(p.x - p.w / 2 - cam.x, p.y - p.h - cam.y, p.w, p.h);
      // melee hitbox
      if (p.meleeRect) {
        ctx.strokeStyle = '#ff0044';
        ctx.strokeRect(p.meleeRect.x - cam.x, p.meleeRect.y - cam.y, p.meleeRect.w, p.meleeRect.h);
      }
      for (const e of this.enemies) {
        if (e.removed) continue;
        ctx.strokeStyle = e.alive ? '#ffaa00' : '#444';
        ctx.strokeRect(e.x - e.w / 2 - cam.x, e.y - e.h - cam.y, e.w, e.h);
      }
    }
    ctx.restore();
  }
}
