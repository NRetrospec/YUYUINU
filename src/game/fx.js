/**
 * fx.js — screen flash, afterimages, floating damage numbers, shockwaves,
 * toasts. Everything pooled; zero allocation at steady state.
 */
import { CONFIG } from '../config.js';

const GHOST_POOL = 24;
const NUMBER_POOL = 32;
const WAVE_POOL = 8;

export class FX {
  constructor() {
    this.flashAlpha = 0;
    this.flashColor = '#ffffff';

    this.ghosts = Array.from({ length: GHOST_POOL }, () => ({ alive: false }));
    this.numbers = Array.from({ length: NUMBER_POOL }, () => ({ alive: false }));
    this.waves = Array.from({ length: WAVE_POOL }, () => ({ alive: false }));
    this.toast = { text: '', t: 0, dur: 0 };
  }

  /** Full-screen flash (swap confirm, parry...). */
  screenFlash(alpha = 1, color = '#ffffff') {
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
    this.flashColor = color;
  }

  /** Afterimage ghost of a sprite frame. */
  spawnGhost(img, meta, x, y, flip, tint, life = 0.28) {
    const g = this.ghosts.find((g) => !g.alive) || this.ghosts[0];
    g.alive = true;
    g.img = img; g.meta = meta;
    g.x = x; g.y = y; g.flip = flip;
    g.tint = tint;
    g.life = g.maxLife = life;
  }

  /** Pooled floating damage number. */
  spawnNumber(x, y, value, crit = false) {
    const n = this.numbers.find((n) => !n.alive) || this.numbers[0];
    n.alive = true;
    n.x = x + (Math.random() * 24 - 12);
    n.y = y;
    n.vy = -90;
    n.value = Math.round(value);
    n.crit = crit;
    n.life = n.maxLife = 0.7;
  }

  /** Expanding ground shockwave ring. */
  spawnShockwave(x, y, radius, color = '#ffffff') {
    const w = this.waves.find((w) => !w.alive) || this.waves[0];
    w.alive = true;
    w.x = x; w.y = y;
    w.radius = radius;
    w.color = color;
    w.life = w.maxLife = 0.35;
  }

  /** "Path Cleared!" style toast. */
  showToast(text, dur = 2) {
    this.toast.text = text;
    this.toast.t = 0;
    this.toast.dur = dur;
  }

  update(dt) {
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 6);
    for (const g of this.ghosts) if (g.alive) { g.life -= dt; if (g.life <= 0) g.alive = false; }
    for (const n of this.numbers) {
      if (!n.alive) continue;
      n.life -= dt;
      n.y += n.vy * dt;
      n.vy *= 0.92;
      if (n.life <= 0) n.alive = false;
    }
    for (const w of this.waves) if (w.alive) { w.life -= dt; if (w.life <= 0) w.alive = false; }
    if (this.toast.dur > 0) {
      this.toast.t += dt;
      if (this.toast.t > this.toast.dur) this.toast.dur = 0;
    }
  }

  /** World-space FX (ghosts, waves) — call inside camera transform. */
  renderWorld(renderer, camX, camY) {
    const ctx = renderer.ctx;
    for (const g of this.ghosts) {
      if (!g.alive) continue;
      const t = g.life / g.maxLife;
      renderer.drawSprite({
        img: g.img, meta: g.meta,
        x: g.x - camX, y: g.y - camY,
        flip: g.flip, alpha: 0.1 + 0.4 * t,
        flash: 1, // silhouette
      });
    }
    for (const w of this.waves) {
      if (!w.alive) continue;
      const t = 1 - w.life / w.maxLife;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.strokeStyle = w.color;
      ctx.lineWidth = 4 * (1 - t) + 1;
      ctx.beginPath();
      ctx.ellipse(w.x - camX, w.y - camY, w.radius * t + 4, (w.radius * t + 4) * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Screen-space FX (damage numbers drawn in world coords though). */
  renderNumbers(ctx, camX, camY) {
    for (const n of this.numbers) {
      if (!n.alive) continue;
      const age = n.maxLife - n.life;
      // pop-scale in: 1.4 -> 1.0 over 0.1s
      const scale = age < 0.1 ? 1.4 - 4 * age : 1.0;
      const alpha = n.life < 0.25 ? n.life / 0.25 : 1;
      ctx.save();
      ctx.translate(Math.round(n.x - camX), Math.round(n.y - camY));
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = `bold ${n.crit ? 26 : 19}px "Courier New", monospace`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(`${n.value}`, 0, 0);
      ctx.fillStyle = n.crit ? '#ffd24a' : '#ffffff';
      ctx.fillText(`${n.value}`, 0, 0);
      ctx.restore();
    }
  }

  /** Full-screen overlays: flash + toast. Call after HUD. */
  renderScreen(ctx) {
    if (this.flashAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.flashAlpha);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
      ctx.restore();
    }
    if (this.toast.dur > 0) {
      const { t, dur, text } = this.toast;
      let a = 1;
      if (t < 0.2) a = t / 0.2;
      else if (t > dur - 0.4) a = Math.max(0, (dur - t) / 0.4);
      const slide = t < 0.2 ? (1 - t / 0.2) * -18 : 0;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = 'bold 26px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(text, CONFIG.WIDTH / 2, 150 + slide);
      ctx.fillStyle = '#aef2c1';
      ctx.fillText(text, CONFIG.WIDTH / 2, 150 + slide);
      ctx.restore();
    }
  }
}
