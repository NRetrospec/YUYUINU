/**
 * switchmenu.js — the character swap overlay (signature feature).
 * Game logic pauses; particles/UI keep animating at low speed.
 * Dark overlay fades in, two portrait cards slide in from the sides,
 * selector glows; confirm = white flash + aura burst + hot-swap.
 */
import { CONFIG } from '../config.js';
import { CHARACTERS, CHARACTER_IDS } from './characters.js';

export class SwitchMenu {
  constructor(assets, frameMeta) {
    this.assets = assets;
    this.frameMeta = frameMeta;
    this.open = false;
    this.t = 0;
    this.closing = 0;
    this.selected = 0;
  }

  /** Try to open. Returns false if on cooldown. */
  show(game) {
    if (game.player.swapCooldown > 0) {
      game.audio.play('whiff');
      return false;
    }
    this.open = true;
    this.t = 0;
    this.closing = 0;
    this.selected = CHARACTER_IDS.indexOf(game.player.characterId);
    game.audio.play('uitick');
    return true;
  }

  /** @returns true while the menu consumes the frame */
  update(game, dt) {
    if (!this.open) return false;
    this.t += dt;
    const input = game.input;

    if (this.closing > 0) {
      this.closing -= dt;
      if (this.closing <= 0) this.open = false;
      return true;
    }

    if (input.justPressed('left') || input.justPressed('right')) {
      this.selected = (this.selected + 1) % CHARACTER_IDS.length;
      game.audio.play('uitick');
    }

    if (input.justPressed('confirm') || input.justPressed('switch') ||
        input.justPressed('attack') || input.justPressed('jump')) {
      const id = CHARACTER_IDS[this.selected];
      if (id !== game.player.characterId) {
        game.fx.screenFlash(0.85, '#ffffff');
        game.player.setCharacter(id);
        game.particles.auraBurst(game.player.x, game.player.y - game.player.h / 2, CHARACTERS[id].auraColor);
        game.audio.play('swap');
      }
      this.closing = 0.12;
      input.consume('jump');
      input.consume('attack');
      return true;
    }

    if (input.justPressed('cancel') || input.justPressed('pause')) {
      this.closing = 0.12;
      game.audio.play('uitick');
    }
    return true;
  }

  render(game) {
    if (!this.open) return;
    const ctx = game.renderer.ctx;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;

    // overlay fade-in 0.15s → 60% black
    const fade = Math.min(1, this.t / 0.15) * (this.closing > 0 ? this.closing / 0.12 : 1);
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${0.6 * fade})`;
    ctx.fillRect(0, 0, W, H);

    // cards slide in from left/right
    const slide = easeOut(Math.min(1, this.t / 0.22));
    const cardW = 250, cardH = 330;
    const cy = H / 2 - cardH / 2;
    const positions = [
      { x: W / 2 - cardW - 40 + (slide - 1) * 420 },
      { x: W / 2 + 40 - (slide - 1) * 420 },
    ];

    ctx.globalAlpha = fade;
    CHARACTER_IDS.forEach((id, i) => {
      const char = CHARACTERS[id];
      const isSel = i === this.selected;
      const isCurrent = id === game.player.characterId;
      const cx = positions[i].x;
      const scale = isSel ? 1.05 : 1.0;

      ctx.save();
      ctx.translate(cx + cardW / 2, cy + cardH / 2);
      ctx.scale(scale, scale);
      ctx.translate(-cardW / 2, -cardH / 2);

      // card bg
      ctx.fillStyle = isSel ? 'rgba(20,24,46,0.95)' : 'rgba(12,14,28,0.85)';
      roundRect(ctx, 0, 0, cardW, cardH, 12);
      ctx.fill();

      // border: gold for selected
      ctx.lineWidth = isSel ? 3 : 1.5;
      ctx.strokeStyle = isSel ? '#ffd24a' : '#3a4260';
      if (isSel) {
        ctx.shadowColor = '#ffd24a';
        ctx.shadowBlur = 14 + 6 * Math.sin(performance.now() / 160);
      }
      roundRect(ctx, 0, 0, cardW, cardH, 12);
      ctx.stroke();
      ctx.shadowBlur = 0;

      if (!isSel) ctx.globalAlpha = fade * 0.6;

      // large sprite (native 1:1)
      const frameId = char.sprites === 'yusuke' ? 'yusuke_gun_0' : 'inu_idle_0';
      const img = this.assets.image(frameId);
      const meta = this.frameMeta[frameId];
      ctx.drawImage(img, Math.round(cardW / 2 - meta.w / 2), Math.round(212 - meta.h));

      // aura glow under sprite
      const glow = ctx.createRadialGradient(cardW / 2, 205, 0, cardW / 2, 205, 90);
      glow.addColorStop(0, hexA(char.auraColor, 0.28));
      glow.addColorStop(1, hexA(char.auraColor, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(cardW / 2 - 95, 120, 190, 110);

      // name + stats
      ctx.textAlign = 'center';
      ctx.font = 'bold 21px "Courier New", monospace';
      ctx.fillStyle = char.auraColor;
      ctx.fillText(char.name, cardW / 2, 250);
      ctx.font = '11px "Courier New", monospace';
      ctx.fillStyle = '#aeb6cf';
      ctx.fillText(`HP ${char.maxHP}   ATK ${char.attackPower}`, cardW / 2, 272);
      ctx.fillText(char.abilities.map((a) => a.replace(/([A-Z])/g, ' $1').toUpperCase().trim().split(' ')[0]).join(' · '), cardW / 2, 290);
      if (isCurrent) {
        ctx.fillStyle = '#6fe89a';
        ctx.fillText('— ACTIVE —', cardW / 2, 312);
      }
      ctx.restore();
      ctx.globalAlpha = fade;
    });

    // header + hints
    ctx.textAlign = 'center';
    ctx.font = 'bold 17px "Courier New", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CHARACTER SWITCH', W / 2, cy - 22);
    ctx.font = '11px "Courier New", monospace';
    ctx.fillStyle = '#8a93ad';
    ctx.fillText('◄ ► SELECT      ATTACK/JUMP CONFIRM      ESC CANCEL', W / 2, cy + cardH + 34);
    ctx.restore();
  }
}

function easeOut(t) { return 1 - (1 - t) * (1 - t) * (1 - t); }

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function hexA(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
}
