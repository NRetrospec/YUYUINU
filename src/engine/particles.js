/**
 * particles.js — pooled particle system. Zero allocation in the hot loop:
 * a fixed-size pool is allocated once; emit() recycles dead slots.
 */
const POOL_SIZE = 600;

class Particle {
  constructor() { this.reset(); }
  reset() {
    this.alive = false;
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.life = 0; this.maxLife = 1;
    this.size = 2; this.color = '#fff';
    this.type = 'circle'; // circle | spark | slash | ring | star | dust
    this.rotation = 0; this.rotationSpeed = 0;
    this.gravity = 0; this.friction = 1;
    this.fadeOut = true; this.shrink = true;
  }
}

export class Particles {
  constructor() {
    this.pool = new Array(POOL_SIZE);
    for (let i = 0; i < POOL_SIZE; i++) this.pool[i] = new Particle();
    this._cursor = 0;
    this.activeCount = 0;
  }

  _next() {
    // scan from cursor for a dead slot; steal oldest if all alive
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.pool[(this._cursor + i) % POOL_SIZE];
      if (!p.alive) {
        this._cursor = (this._cursor + i + 1) % POOL_SIZE;
        return p;
      }
    }
    const p = this.pool[this._cursor];
    this._cursor = (this._cursor + 1) % POOL_SIZE;
    return p;
  }

  emit(opts) {
    const count = opts.count || 1;
    for (let i = 0; i < count; i++) {
      const p = this._next();
      p.reset();
      p.alive = true;
      p.x = opts.x; p.y = opts.y;
      const angle = lerp(opts.angleMin ?? 0, opts.angleMax ?? Math.PI * 2, Math.random());
      const speed = lerp(opts.speedMin ?? 50, opts.speedMax ?? 150, Math.random());
      p.vx = Math.cos(angle) * speed + (opts.vx || 0);
      p.vy = Math.sin(angle) * speed + (opts.vy || 0);
      p.maxLife = p.life = lerp(opts.lifeMin ?? 0.2, opts.lifeMax ?? 0.6, Math.random());
      p.size = lerp(opts.sizeMin ?? 2, opts.sizeMax ?? 6, Math.random());
      p.color = opts.colors
        ? opts.colors[(Math.random() * opts.colors.length) | 0]
        : (opts.color || '#ffffff');
      p.type = opts.type || 'circle';
      p.rotation = Math.random() * Math.PI * 2;
      p.rotationSpeed = (Math.random() - 0.5) * 12;
      p.gravity = opts.gravity || 0;
      p.friction = opts.friction ?? 0.98;
      p.fadeOut = opts.fadeOut ?? true;
      p.shrink = opts.shrink ?? true;
    }
  }

  update(dt) {
    let n = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; continue; }
      n++;
      p.vy += p.gravity * dt;
      p.vx *= p.friction;
      p.vy *= p.friction;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.rotationSpeed * dt;
    }
    this.activeCount = n;
  }

  render(ctx, camX, camY) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      const t = p.life / p.maxLife;
      const alpha = p.fadeOut ? t : 1;
      const size = p.shrink ? p.size * (0.4 + 0.6 * t) : p.size;
      const sx = p.x - camX;
      const sy = p.y - camY;
      if (sx < -40 || sx > ctx.canvas.width + 40 || sy < -40 || sy > ctx.canvas.height + 40) continue;

      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      switch (p.type) {
        case 'circle':
          ctx.beginPath();
          ctx.arc(sx, sy, size, 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'dust':
          ctx.globalAlpha = alpha * 0.6;
          ctx.beginPath();
          ctx.arc(sx, sy, size * (1.6 - 0.6 * t), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'spark':
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(p.rotation);
          ctx.fillRect(-size * 2, -size / 2, size * 4, size);
          ctx.restore();
          break;
        case 'slash':
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(p.rotation);
          ctx.beginPath();
          ctx.moveTo(-size * 2, 0);
          ctx.quadraticCurveTo(0, -size, size * 2, 0);
          ctx.quadraticCurveTo(0, size * 0.3, -size * 2, 0);
          ctx.fill();
          ctx.restore();
          break;
        case 'ring':
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1, size * 0.25);
          ctx.beginPath();
          ctx.arc(sx, sy, size * (1.8 - t), 0, Math.PI * 2);
          ctx.stroke();
          break;
        case 'star': {
          // angular anime starburst
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(p.rotation);
          ctx.beginPath();
          for (let k = 0; k < 4; k++) {
            const a = (k * Math.PI) / 2;
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a - 0.18) * size, Math.sin(a - 0.18) * size);
            ctx.lineTo(Math.cos(a) * size * 2.6, Math.sin(a) * size * 2.6);
            ctx.lineTo(Math.cos(a + 0.18) * size, Math.sin(a + 0.18) * size);
            ctx.closePath();
          }
          ctx.fill();
          ctx.restore();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // ── presets ───────────────────────────────────────────────────────────────

  landDust(x, y, strength = 1) {
    this.emit({
      x, y, count: Math.round(5 + 6 * strength),
      colors: ['#8a8296', '#6e6880', '#a39aae'],
      speedMin: 40 * strength, speedMax: 140 * strength,
      angleMin: -Math.PI * 0.95, angleMax: -Math.PI * 0.05,
      lifeMin: 0.25, lifeMax: 0.5, sizeMin: 3, sizeMax: 8,
      type: 'dust', gravity: 300, friction: 0.92,
    });
  }

  dashBurst(x, y, dir, color) {
    this.emit({
      x, y, count: 8, colors: [color, '#ffffff'],
      speedMin: 80, speedMax: 260,
      angleMin: dir > 0 ? Math.PI - 0.5 : -0.5,
      angleMax: dir > 0 ? Math.PI + 0.5 : 0.5,
      lifeMin: 0.12, lifeMax: 0.3, sizeMin: 2, sizeMax: 6,
      type: 'spark', friction: 0.9,
    });
  }

  hitSpark(x, y, dir, heavy = false) {
    this.emit({
      x, y, count: heavy ? 3 : 2,
      colors: ['#ffffff', '#ffee88'],
      speedMin: 0, speedMax: 30,
      lifeMin: 4 / 60, lifeMax: 5 / 60,
      sizeMin: heavy ? 10 : 6, sizeMax: heavy ? 16 : 10,
      type: 'star', shrink: false, friction: 1,
    });
    this.emit({
      x, y, count: heavy ? 10 : 6,
      colors: ['#ffffff', '#ffee88', '#ffaa44', '#ff6622'],
      speedMin: 140, speedMax: heavy ? 480 : 320,
      angleMin: dir - 0.6, angleMax: dir + 0.6,
      lifeMin: 0.08, lifeMax: 0.25,
      sizeMin: 2, sizeMax: 5, type: 'spark', gravity: 300, friction: 0.94,
    });
  }

  auraBurst(x, y, color) {
    this.emit({
      x, y, count: 26, colors: [color, '#ffffff'],
      speedMin: 120, speedMax: 420,
      lifeMin: 0.25, lifeMax: 0.6, sizeMin: 3, sizeMax: 9,
      type: 'spark', friction: 0.9,
    });
    this.emit({
      x, y, count: 2, colors: [color],
      speedMin: 0, speedMax: 0, lifeMin: 0.3, lifeMax: 0.4,
      sizeMin: 26, sizeMax: 40, type: 'ring', shrink: false,
    });
  }
}

function lerp(a, b, t) { return a + (b - a) * t; }
