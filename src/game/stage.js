/**
 * stage.js — stage layout, zones & gates, moving platforms, collectibles
 * (with magnet + hop-and-settle), torii portal, parallax + world rendering.
 * Geometry comes from src/data/stage01.json.
 */
import { CONFIG } from '../config.js';
import { Enemy } from './enemies.js';

const MAX_ORBS = 64;

export class Stage {
  constructor(data, assets) {
    this.data = data;
    this.assets = assets;
    this.name = data.name;
    this.length = data.length;
    this.height = data.height;
    this.groundY = data.groundY;

    // static platforms (gates appended while locked)
    this.platforms = data.platforms.map((p) => ({ ...p, dx: 0, dy: 0 }));

    // moving platforms
    this.movers = data.movers.map((m) => ({
      ...m,
      x: m.x0, y: m.y0, t: Math.random() * 6.28, dx: 0, dy: 0,
    }));

    // zones & gates
    this.zones = data.zones.map((z, i) => ({
      ...z,
      index: i,
      cleared: false,
      gateOpen: !z.gate,
      bossLocked: false,
      announced: false,
    }));

    // collectibles: pooled orbs (placed + drops share the pool)
    this.orbs = Array.from({ length: MAX_ORBS }, () => ({ alive: false }));
    this.largeTotal = 0;
    this.largeFound = 0;
    for (const c of data.collectibles) {
      this.spawnOrb(c.type, c.x, c.y, false);
      if (c.type === 'spLarge') this.largeTotal++;
    }

    this.portal = { ...data.portal, active: false, t: 0 };
    this.clock = 0;
    this._rebuildSolids();
    this._buildParallaxBands();
  }

  /** Pre-fade the parallax bands (soft top/bottom edges) into offscreen
   *  canvases once — avoids hard seams without per-frame gradient cost. */
  _buildParallaxBands() {
    const make = (imgKey, srcY, bandH, fadeTop, fadeBot) => {
      const img = this.assets.image(imgKey);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = bandH;
      const x = c.getContext('2d');
      x.drawImage(img, 0, srcY, img.width, bandH, 0, 0, img.width, bandH);
      x.globalCompositeOperation = 'destination-out';
      if (fadeTop > 0) {
        const g = x.createLinearGradient(0, 0, 0, fadeTop);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g;
        x.fillRect(0, 0, c.width, fadeTop);
      }
      if (fadeBot > 0) {
        const g = x.createLinearGradient(0, bandH - fadeBot, 0, bandH);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,1)');
        x.fillStyle = g;
        x.fillRect(0, bandH - fadeBot, c.width, fadeBot);
      }
      return c;
    };
    this._bands = {
      far: make('bgFar', 60, 470, 0, 90),
      mid: make('bgMid', 120, 420, 70, 90),
      near: make('bgNear', 180, 340, 80, 60),
    };
  }

  _rebuildSolids() {
    this._solids = [...this.platforms, ...this.movers];
    for (const z of this.zones) {
      if (z.gate && !z.gateOpen) {
        this._solids.push({ x: z.gate.x, y: z.gate.y - z.gate.h, w: z.gate.w, h: z.gate.h, dx: 0, dy: 0 });
      }
      if (z.bossLocked && z.bossArena) {
        this._solids.push({ x: z.bossArena.x0 - 26, y: this.groundY - 240, w: 26, h: 240, dx: 0, dy: 0 });
        this._solids.push({ x: z.bossArena.x1, y: this.groundY - 240, w: 26, h: 240, dx: 0, dy: 0 });
      }
    }
  }

  /** Solid list for physics this frame (platforms + movers + locked gates). */
  get solids() {
    return this._solids;
  }

  spawnEnemies(game) {
    game.enemies.length = 0;
    for (const z of this.zones) {
      for (const e of z.enemies) {
        const en = new Enemy(e.type, e.x, e.y, z.index);
        en.isBoss = !!e.boss;
        game.enemies.push(en);
      }
    }
  }

  spawnOrb(type, x, y, hop = true) {
    const o = this.orbs.find((o) => !o.alive);
    if (!o) return;
    o.alive = true;
    o.type = type;
    o.x = x; o.y = y;
    o.vx = hop ? (Math.random() * 160 - 80) : 0;
    o.vy = hop ? -(220 + Math.random() * 160) : 0;
    o.settled = !hop;
    o.t = Math.random() * 6.28;
    o.magnet = false;
  }

  update(game, dt) {
    this.clock += dt;

    // ── movers (sine oscillation), record deltas for carry ──
    for (const m of this.movers) {
      m.t += dt;
      const s = (Math.sin((m.t / m.period) * Math.PI * 2) + 1) / 2;
      const nx = m.x0 + (m.x1 - m.x0) * s;
      const ny = m.y0 + (m.y1 - m.y0) * s;
      m.dx = nx - m.x;
      m.dy = ny - m.y;
      m.x = nx;
      m.y = ny;
    }

    // ── zones: clearing & gates & boss arena ──
    const px = game.player.x;
    for (const z of this.zones) {
      if (!z.cleared) {
        const remaining = game.enemies.some((e) => e.zone === z.index && e.alive);
        if (!remaining) {
          z.cleared = true;
          if (z.gate && !z.gateOpen) {
            z.gateOpen = true;
            game.fx.showToast('PATH CLEARED!');
            game.audio.play('gateopen');
            game.particles.auraBurst(z.gate.x + z.gate.w / 2, z.gate.y - 80, '#aef2c1');
          }
          if (z.bossArena) {
            z.bossLocked = false;
            this.portal.active = true;
            game.audio.setIntensity(0);
            game.fx.showToast('THE PATH GLOWS AHEAD...');
          }
        }
      }
      if (z.bossArena && !z.cleared && !z.bossLocked &&
          px > z.bossArena.x0 + 60 && px < z.bossArena.x1 - 60) {
        z.bossLocked = true;
        game.audio.setIntensity(1);
        game.camera.addTrauma(0.3);
        game.fx.showToast('!! HEAVY BRAWLER !!');
      }
    }

    // ── rebuild solid list ──
    this._rebuildSolids();

    // ── collectibles ──
    const p = game.player;
    for (const o of this.orbs) {
      if (!o.alive) continue;
      o.t += dt;
      if (!o.settled) {
        o.vy += 1600 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        // settle on any solid
        for (const s of this._solids) {
          if (o.x > s.x && o.x < s.x + s.w && o.y > s.y && o.y < s.y + 24 && o.vy > 0) {
            if (o.vy > 140) { o.vy *= -0.45; o.vx *= 0.7; } // hop-and-settle bounce
            else { o.settled = true; o.y = s.y; }
          }
        }
        if (o.y > this.height) o.settled = true;
      }
      // magnet (small orbs)
      const dx = p.x - o.x;
      const dy = (p.y - p.h / 2) - o.y;
      const dist = Math.hypot(dx, dy);
      if (o.type === 'spSmall' && dist < CONFIG.ORB_MAGNET_RADIUS) o.magnet = true;
      if (o.magnet && dist > 2) {
        o.x += (dx / dist) * 620 * dt;
        o.y += (dy / dist) * 620 * dt;
      }
      // pickup
      if (dist < 34) {
        o.alive = false;
        switch (o.type) {
          case 'spSmall':
            p.sp = Math.min(CONFIG.SP_MAX, p.sp + CONFIG.ORB_SP_SMALL);
            game.audio.play('orb');
            break;
          case 'spLarge':
            p.sp = Math.min(CONFIG.SP_MAX, p.sp + CONFIG.ORB_SP_LARGE);
            p.hp = Math.min(p.maxHP, p.hp + CONFIG.ORB_HP_LARGE);
            this.largeFound++;
            game.audio.play('bigorb');
            game.fx.showToast(`SPIRIT ORB  ${this.largeFound}/${this.largeTotal}`, 1.4);
            break;
          case 'health':
            p.hp = Math.min(p.maxHP, p.hp + CONFIG.HEALTH_FRAGMENT_HP);
            game.audio.play('bigorb');
            break;
        }
        game.particles.auraBurst(o.x, o.y - 8, o.type === 'health' ? '#7dff9e' : '#7fd4ff');
      }
    }

    // ── portal ──
    if (this.portal.active) {
      this.portal.t += dt;
      if (Math.abs(p.x - this.portal.x) < 60 && Math.abs(p.y - this.portal.y) < 100) {
        game.onStageClear();
      }
    }
  }

  // ── rendering ──────────────────────────────────────────────────────────────

  /** Parallax background bands (cropped, never scaled). */
  renderBackground(renderer, cam) {
    const ctx = renderer.ctx;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;

    // night sky base
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#05050f');
    sky.addColorStop(1, '#141430');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const draw = (band, factor, dstY, alpha = 1) => {
      const iw = band.width;
      let ox = (-cam.x * factor) % iw;
      if (ox > 0) ox -= iw;
      ctx.globalAlpha = alpha;
      for (let x = ox; x < W; x += iw) {
        ctx.drawImage(band, Math.round(x), dstY);
      }
      ctx.globalAlpha = 1;
    };

    // slight vertical parallax: bands ride up as the camera descends
    const vy = Math.max(0, Math.min(1, cam.y / Math.max(1, this.height - H)));

    // far skyline / mid alley / near street bands (pre-faded edges)
    draw(this._bands.far, 0.1, -20 - vy * 24);
    draw(this._bands.mid, 0.4, 96 - vy * 40, 0.85);
    draw(this._bands.near, 0.75, 220 - vy * 56, 0.9);

    // unifying haze so gameplay reads in front
    const haze = ctx.createLinearGradient(0, 0, 0, H);
    haze.addColorStop(0, 'rgba(8,8,24,0.55)');
    haze.addColorStop(0.55, 'rgba(10,10,30,0.62)');
    haze.addColorStop(1, 'rgba(8,8,26,0.78)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, W, H);
  }

  renderWorld(renderer, cam) {
    const ctx = renderer.ctx;
    const W = CONFIG.WIDTH;

    // ── platforms ──
    for (const p of this._solids) {
      const sx = p.x - cam.x;
      const sy = p.y - cam.y;
      if (sx + p.w < -60 || sx > W + 60) continue;
      switch (p.kind) {
        case 'street': {
          const g = ctx.createLinearGradient(0, sy, 0, sy + p.h);
          g.addColorStop(0, '#34344a');
          g.addColorStop(0.06, '#23232f');
          g.addColorStop(1, '#15151d');
          ctx.fillStyle = g;
          ctx.fillRect(sx, sy, p.w, p.h);
          ctx.fillStyle = '#4a4a62';
          ctx.fillRect(sx, sy, p.w, 4);
          // sidewalk seams
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          for (let lx = Math.floor(Math.max(p.x, cam.x - 40) / 120) * 120; lx < cam.x + W + 40; lx += 120) {
            ctx.fillRect(lx - cam.x, sy + 4, 2, 16);
          }
          break;
        }
        case 'building': {
          const g = ctx.createLinearGradient(sx, sy, sx + p.w, sy);
          g.addColorStop(0, '#262638');
          g.addColorStop(0.5, '#303046');
          g.addColorStop(1, '#262638');
          ctx.fillStyle = g;
          ctx.fillRect(sx, sy, p.w, p.h);
          ctx.fillStyle = '#454560';
          ctx.fillRect(sx, sy, p.w, 6);
          ctx.fillStyle = '#1c1c2a';
          ctx.fillRect(sx, sy + 6, 4, p.h - 6);
          ctx.fillRect(sx + p.w - 4, sy + 6, 4, p.h - 6);
          // windows
          ctx.fillStyle = 'rgba(255,214,140,0.13)';
          for (let wy = sy + 40; wy < sy + p.h - 30; wy += 64) {
            for (let wx = sx + 26; wx < sx + p.w - 30; wx += 56) {
              if (((wx + wy) | 0) % 3 !== 0) ctx.fillRect(wx, wy, 22, 30);
            }
          }
          // rooftop rail
          ctx.strokeStyle = '#56567a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let rx = sx + 6; rx < sx + p.w - 4; rx += 22) {
            ctx.moveTo(rx, sy);
            ctx.lineTo(rx, sy - 12);
          }
          ctx.moveTo(sx + 4, sy - 12);
          ctx.lineTo(sx + p.w - 4, sy - 12);
          ctx.stroke();
          break;
        }
        case 'crate': {
          ctx.fillStyle = '#6b5235';
          ctx.fillRect(sx, sy, p.w, p.h);
          ctx.strokeStyle = '#8a6840';
          ctx.lineWidth = 2;
          ctx.strokeRect(sx + 3, sy + 3, p.w - 6, p.h - 6);
          ctx.beginPath();
          ctx.moveTo(sx + 3, sy + 3); ctx.lineTo(sx + p.w - 3, sy + p.h - 3);
          ctx.moveTo(sx + p.w - 3, sy + 3); ctx.lineTo(sx + 3, sy + p.h - 3);
          ctx.stroke();
          break;
        }
        case 'ledge': {
          ctx.fillStyle = '#3f4f66';
          ctx.fillRect(sx, sy, p.w, p.h);
          ctx.fillStyle = '#5d7390';
          ctx.fillRect(sx, sy, p.w, 3);
          ctx.fillStyle = '#2a3547';
          ctx.fillRect(sx + 2, sy + p.h, p.w - 4, 3);
          break;
        }
        case 'neonsign': {
          // oscillating neon-sign platform
          ctx.save();
          ctx.shadowColor = '#ff4f9e';
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#1b1b2b';
          ctx.fillRect(sx, sy, p.w, p.h);
          ctx.strokeStyle = '#ff4f9e';
          ctx.lineWidth = 2;
          ctx.strokeRect(sx + 1, sy + 1, p.w - 2, p.h - 2);
          ctx.fillStyle = '#ff8ec2';
          ctx.font = 'bold 13px "Courier New", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(p.label || 'ネオン', sx + p.w / 2, sy + 12);
          ctx.restore();
          break;
        }
        default: {
          // gates / arena walls — energy barrier
          ctx.save();
          const pulse = 0.55 + 0.25 * Math.sin(this.clock * 7);
          ctx.globalAlpha = pulse;
          ctx.fillStyle = '#63e2ff';
          ctx.shadowColor = '#63e2ff';
          ctx.shadowBlur = 16;
          ctx.fillRect(sx, sy, p.w, p.h);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#d9f7ff';
          for (let by = sy + 8; by < sy + p.h; by += 26) {
            ctx.fillRect(sx + 4, by + Math.sin(this.clock * 5 + by) * 3, p.w - 8, 4);
          }
          ctx.restore();
        }
      }
    }

    // ── lamps ──
    for (const l of this.data.lamps) {
      const sx = l.x - cam.x;
      if (sx < -120 || sx > W + 120) continue;
      const sy = this.groundY - cam.y;
      let on = 1;
      if (l.flicker) {
        const t = this.clock * 13 + l.x;
        on = (Math.sin(t) * Math.sin(t * 2.7) > -0.2) ? 1 : 0.25;
      }
      ctx.fillStyle = '#3c3c50';
      ctx.fillRect(sx - 3, sy - 200, 6, 200);
      ctx.fillRect(sx - 3, sy - 200, 26, 5);
      ctx.fillStyle = on > 0.5 ? '#ffe9b0' : '#5a5546';
      ctx.fillRect(sx + 14, sy - 206, 16, 10);
      if (on > 0.5) {
        ctx.save();
        const glow = ctx.createRadialGradient(sx + 22, sy - 200, 0, sx + 22, sy - 200, 130);
        glow.addColorStop(0, `rgba(255,233,176,${0.16 * on})`);
        glow.addColorStop(1, 'rgba(255,233,176,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(sx - 110, sy - 330, 270, 340);
        ctx.fillStyle = `rgba(255,240,200,${0.05 * on})`;
        ctx.beginPath();
        ctx.moveTo(sx + 12, sy - 198);
        ctx.lineTo(sx - 34, sy);
        ctx.lineTo(sx + 78, sy);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // ── neon signs (alpha-oscillating ambient animation) ──
    for (const n of this.data.neons) {
      const sx = n.x - cam.x;
      const sy = n.y - cam.y;
      if (sx + n.w < -60 || sx > W + 60) continue;
      const flick = 0.75 + 0.25 * Math.sin(this.clock * 3.1 + n.x * 0.13)
        * (Math.sin(this.clock * 17 + n.x) > -0.92 ? 1 : 0.2);
      ctx.save();
      ctx.globalAlpha = flick;
      ctx.shadowColor = n.color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = 'rgba(10,10,20,0.85)';
      ctx.fillRect(sx, sy, n.w, n.h);
      ctx.strokeStyle = n.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 2, sy + 2, n.w - 4, n.h - 4);
      ctx.fillStyle = n.color;
      ctx.font = 'bold 24px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.text, sx + n.w / 2, sy + n.h / 2 + 1);
      ctx.restore();
      ctx.textBaseline = 'alphabetic';
    }

    // ── torii portal ──
    this._renderPortal(ctx, cam);

    // ── orbs ──
    for (const o of this.orbs) {
      if (!o.alive) continue;
      const sx = o.x - cam.x;
      const sy = o.y - cam.y - 10 + Math.sin(o.t * 3) * 4;
      if (sx < -40 || sx > W + 40) continue;
      ctx.save();
      if (o.type === 'health') {
        ctx.shadowColor = '#7dff9e';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#7dff9e';
        ctx.fillRect(sx - 3, sy - 9, 6, 18);
        ctx.fillRect(sx - 9, sy - 3, 18, 6);
      } else {
        const big = o.type === 'spLarge';
        const r = big ? 13 : 7;
        ctx.shadowColor = big ? '#ffd24a' : '#4db8ff';
        ctx.shadowBlur = big ? 16 : 9;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, big ? '#ffe9a8' : '#aae4ff');
        g.addColorStop(1, big ? 'rgba(255,210,74,0)' : 'rgba(77,184,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        if (big) {
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1.5;
          const rot = o.t * 1.8;
          for (let i = 0; i < 4; i++) {
            const a = rot + (i * Math.PI) / 2;
            ctx.beginPath();
            ctx.moveTo(sx + Math.cos(a) * 6, sy + Math.sin(a) * 6);
            ctx.lineTo(sx + Math.cos(a) * 17, sy + Math.sin(a) * 17);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }

  _renderPortal(ctx, cam) {
    const { x, y } = this.portal;
    const sx = x - cam.x;
    const sy = y - cam.y;
    if (sx < -200 || sx > CONFIG.WIDTH + 200) return;
    const active = this.portal.active;
    const t = this.portal.t;

    ctx.save();
    // torii gate
    ctx.lineWidth = 0;
    ctx.fillStyle = active ? '#d8434e' : '#5a2c30';
    if (active) {
      ctx.shadowColor = '#ff5e6c';
      ctx.shadowBlur = 22;
    }
    // pillars
    ctx.fillRect(sx - 64, sy - 170, 16, 170);
    ctx.fillRect(sx + 48, sy - 170, 16, 170);
    // beams
    ctx.fillRect(sx - 86, sy - 190, 172, 16);
    ctx.fillRect(sx - 72, sy - 162, 144, 10);
    // kasagi curve
    ctx.beginPath();
    ctx.moveTo(sx - 92, sy - 186);
    ctx.quadraticCurveTo(sx, sy - 206, sx + 92, sy - 186);
    ctx.lineTo(sx + 86, sy - 176);
    ctx.quadraticCurveTo(sx, sy - 194, sx - 86, sy - 176);
    ctx.closePath();
    ctx.fill();

    if (active) {
      // glowing portal sheet
      const g = ctx.createLinearGradient(sx, sy - 160, sx, sy);
      g.addColorStop(0, 'rgba(140,240,255,0.55)');
      g.addColorStop(1, 'rgba(140,240,255,0.08)');
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t * 4);
      ctx.fillStyle = g;
      ctx.fillRect(sx - 48, sy - 160, 96, 160);
    }
    ctx.restore();
  }
}
