/**
 * hud.js — canvas-drawn HUD with modern motion design:
 * tweened bars, ghost-damage HP trail, SP pulse, radial ability cooldown,
 * ability dots, swap indicator, portrait shake, low-HP vignette, combo
 * counter with color ramp + break pop, collectible counter, progress bar,
 * stage title card, mash prompt.
 */
import { CONFIG } from '../config.js';
import { CHARACTERS, CHARACTER_IDS } from './characters.js';
import { ABILITIES } from './abilities.js';

export class HUD {
  constructor(assets, frameMeta) {
    this.assets = assets;
    this.frameMeta = frameMeta;

    // tweened display values
    this.dispHP = 1;       // fraction
    this.ghostHP = 1;
    this.ghostDelay = 0;
    this.dispSP = 0;
    this.spFlash = 0;
    this.spPulse = 0;

    this.portraitShake = 0;
    this.abilitySlide = 0; // 1 → 0 slide+fade on cycle

    // combo counter
    this.combo = 0;
    this.comboTimer = 0;
    this.comboScale = 1;
    this.comboBreak = 0;
    this.comboBreakVal = 0;

    // title card
    this.titleCard = { t: -1, text: '' };
    this.mashPrompt = 0;
  }

  showTitleCard(text) {
    this.titleCard.t = 0;
    this.titleCard.text = text;
  }

  registerHit() {
    this.combo++;
    this.comboTimer = 2.2;
    this.comboScale = 1.5;
  }

  breakCombo() {
    if (this.combo >= 3) {
      this.comboBreak = 0.5;
      this.comboBreakVal = this.combo;
    }
    this.combo = 0;
    this.comboTimer = 0;
  }

  onPlayerDamaged() {
    this.portraitShake = 0.35;
    this.ghostDelay = CONFIG.GHOST_HP_DELAY;
  }

  onAbilityCycled() {
    this.abilitySlide = 1;
  }

  flashSPBar() {
    this.spFlash = 0.4;
  }

  showMashPrompt() { this.mashPrompt = 0.2; }
  hideMashPrompt() { this.mashPrompt = 0; }

  update(game, dt) {
    const p = game.player;
    const tw = Math.min(1, dt / CONFIG.HUD_TWEEN);

    // HP tween + ghost trail
    const hpFrac = Math.max(0, p.hp / p.maxHP);
    this.dispHP += (hpFrac - this.dispHP) * tw;
    if (this.ghostDelay > 0) {
      this.ghostDelay -= dt;
    } else if (this.ghostHP > this.dispHP) {
      this.ghostHP = Math.max(this.dispHP, this.ghostHP - CONFIG.GHOST_HP_SPEED * dt);
    }
    if (this.ghostHP < this.dispHP) this.ghostHP = this.dispHP;

    // SP
    const spFrac = p.sp / CONFIG.SP_MAX;
    this.dispSP += (spFrac - this.dispSP) * tw;
    this.spPulse = spFrac >= 0.999 ? this.spPulse + dt : 0;
    if (this.spFlash > 0) this.spFlash -= dt;

    if (this.portraitShake > 0) this.portraitShake -= dt;
    if (this.abilitySlide > 0) this.abilitySlide = Math.max(0, this.abilitySlide - dt / 0.18);

    // combo decay
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.breakCombo();
    }
    this.comboScale += (1 - this.comboScale) * Math.min(1, dt / 0.08);
    if (this.comboBreak > 0) this.comboBreak -= dt;
    if (this.mashPrompt > 0) this.mashPrompt -= dt;

    if (this.titleCard.t >= 0) {
      this.titleCard.t += dt;
      if (this.titleCard.t > 3.4) this.titleCard.t = -1;
    }
  }

  render(game) {
    const ctx = game.renderer.ctx;
    const p = game.player;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;

    this._renderPanel(ctx, game);
    this._renderComboCounter(ctx);
    this._renderCollectibles(ctx, game);
    this._renderProgressBar(ctx, game);
    this._renderLowHP(ctx, p);
    this._renderTitleCard(ctx);

    if (this.mashPrompt > 0) {
      ctx.save();
      ctx.font = 'bold 24px "Courier New", monospace';
      ctx.textAlign = 'center';
      const sc = 1 + 0.1 * Math.sin(performance.now() / 50);
      ctx.translate(W / 2, H * 0.62);
      ctx.scale(sc, sc);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#000';
      ctx.strokeText('MASH ATTACK!', 0, 0);
      ctx.fillStyle = '#ffe14a';
      ctx.fillText('MASH ATTACK!', 0, 0);
      ctx.restore();
    }
  }

  // ── top-right character panel ────────────────────────────────────────────

  _renderPanel(ctx, game) {
    const p = game.player;
    const char = p.char;
    const W = CONFIG.WIDTH;
    const pw = 268, ph = 92;
    let px = W - pw - 14, py = 12;

    if (this.portraitShake > 0) {
      px += (Math.random() - 0.5) * 8 * (this.portraitShake / 0.35);
      py += (Math.random() - 0.5) * 6 * (this.portraitShake / 0.35);
    }

    ctx.save();

    // panel bg
    ctx.fillStyle = 'rgba(6,8,18,0.72)';
    roundRect(ctx, px, py, pw, ph, 9);
    ctx.fill();

    // animated border glow in character color
    const glowT = 0.55 + 0.3 * Math.sin(performance.now() / 360);
    ctx.strokeStyle = char.auraColor;
    ctx.globalAlpha = glowT;
    ctx.lineWidth = 2;
    ctx.shadowColor = char.auraColor;
    ctx.shadowBlur = 10;
    roundRect(ctx, px, py, pw, ph, 9);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    // ── portrait (sprite head crop, drawn 1:1) ──
    const ps = 64;
    const portX = px + 10, portY = py + 12;
    ctx.fillStyle = 'rgba(14,18,36,0.9)';
    ctx.fillRect(portX, portY, ps, ps);
    const frameId = char.sprites === 'yusuke' ? 'yusuke_gun_0' : 'inu_idle_0';
    const img = this.assets.image(frameId);
    const meta = this.frameMeta[frameId];
    ctx.save();
    ctx.beginPath();
    ctx.rect(portX, portY, ps, ps);
    ctx.clip();
    // head fills the box: crop the top of the frame
    const crop = Math.min(meta.w, 64);
    ctx.drawImage(img, Math.max(0, (meta.w - crop) / 2), 4, crop, crop, portX, portY, ps, ps);
    ctx.restore();
    ctx.strokeStyle = char.auraColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(portX, portY, ps, ps);

    // name
    ctx.font = 'bold 13px "Courier New", monospace';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(char.name, portX + ps + 10, py + 22);

    // swap-ready indicator (inactive character)
    const otherId = CHARACTER_IDS.find((id) => id !== p.characterId);
    const other = CHARACTERS[otherId];
    const swapReady = p.swapCooldown <= 0;
    ctx.font = '10px "Courier New", monospace';
    ctx.fillStyle = swapReady ? other.auraColor : '#555c70';
    ctx.textAlign = 'right';
    ctx.fillText(
      swapReady ? `⇄ ${other.name} READY` : `⇄ ${Math.ceil(p.swapCooldown)}s`,
      px + pw - 10, py + 22
    );
    ctx.textAlign = 'left';

    // ── HP bar with ghost damage ──
    const bx = portX + ps + 10, bw = pw - ps - 32;
    const hpY = py + 30, hpH = 13;
    ctx.fillStyle = '#101422';
    ctx.fillRect(bx, hpY, bw, hpH);
    // ghost (pale red, trails behind)
    ctx.fillStyle = '#a8403f';
    ctx.fillRect(bx, hpY, bw * this.ghostHP, hpH);
    // main bar
    const hpGrad = ctx.createLinearGradient(bx, hpY, bx, hpY + hpH);
    const hpColor = this.dispHP > 0.5 ? ['#71e88a', '#3aa554'] : this.dispHP > 0.25 ? ['#ffd24a', '#cf9b22'] : ['#ff6a5a', '#c23a2e'];
    hpGrad.addColorStop(0, hpColor[0]);
    hpGrad.addColorStop(1, hpColor[1]);
    ctx.fillStyle = hpGrad;
    ctx.fillRect(bx, hpY, bw * this.dispHP, hpH);
    ctx.strokeStyle = '#5c6886';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, hpY, bw, hpH);
    ctx.font = '9px "Courier New", monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText(`${Math.ceil(Math.max(0, p.hp))}/${p.maxHP}`, bx + 4, hpY + 10);

    // ── SP bar ──
    const spY = hpY + 18, spH = 9;
    ctx.fillStyle = '#101422';
    ctx.fillRect(bx, spY, bw, spH);
    const pulse = this.spPulse > 0 ? 0.75 + 0.25 * Math.sin(this.spPulse * 8) : 1;
    ctx.globalAlpha = pulse;
    const spGrad = ctx.createLinearGradient(bx, spY, bx + bw, spY);
    spGrad.addColorStop(0, '#3f8cff');
    spGrad.addColorStop(1, '#9be8ff');
    ctx.fillStyle = spGrad;
    ctx.fillRect(bx, spY, bw * this.dispSP, spH);
    ctx.globalAlpha = 1;
    if (this.spFlash > 0) {
      ctx.globalAlpha = this.spFlash * 2;
      ctx.fillStyle = '#ff5a5a';
      ctx.fillRect(bx, spY, bw, spH);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = '#5c6886';
    ctx.strokeRect(bx, spY, bw, spH);
    ctx.font = '8px "Courier New", monospace';
    ctx.fillStyle = '#cfe8ff';
    ctx.fillText('SP', bx - 0, spY - 2);

    // ── ability icon w/ radial cooldown + dots ──
    const aSize = 30;
    const ax = bx, ay = spY + 16;
    const abilityId = p.currentAbilityId;
    const ability = ABILITIES[abilityId];
    const cd = Math.max(0, p.cooldowns[abilityId] || 0);
    const slide = this.abilitySlide;

    ctx.save();
    ctx.globalAlpha = 1 - slide;
    ctx.translate(slide * -10, 0);
    ctx.fillStyle = 'rgba(14,18,36,0.95)';
    roundRect(ctx, ax, ay, aSize, aSize, 5);
    ctx.fill();
    ctx.strokeStyle = cd <= 0 && p.sp >= ability.spCost ? ability.color : '#39415a';
    ctx.lineWidth = 1.5;
    roundRect(ctx, ax, ay, aSize, aSize, 5);
    ctx.stroke();
    // glyph: first letter
    ctx.font = 'bold 16px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = cd <= 0 ? ability.color : '#6b7390';
    ctx.fillText(ability.name[0], ax + aSize / 2, ay + aSize / 2 + 6);

    // radial cooldown sweep
    if (cd > 0) {
      const frac = cd / ability.cooldown;
      ctx.fillStyle = 'rgba(8,10,20,0.75)';
      ctx.beginPath();
      ctx.moveTo(ax + aSize / 2, ay + aSize / 2);
      ctx.arc(ax + aSize / 2, ay + aSize / 2, aSize * 0.72,
        -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.closePath();
      ctx.fill();
      ctx.font = 'bold 11px "Courier New", monospace';
      ctx.fillStyle = '#fff';
      ctx.fillText(`${Math.ceil(cd)}`, ax + aSize / 2, ay + aSize / 2 + 4);
    }
    ctx.restore();

    // ability name + SP cost
    ctx.font = '10px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = p.sp >= ability.spCost ? '#dfe8ff' : '#8a91a8';
    ctx.fillText(`${ability.name}  ·  ${ability.spCost} SP`, ax + aSize + 8, ay + 13);

    // 3-dot cycle indicator
    for (let i = 0; i < char.abilities.length; i++) {
      const dx = ax + aSize + 8 + i * 14;
      const dy = ay + 24;
      ctx.beginPath();
      ctx.arc(dx, dy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = i === p.abilityIndex ? ability.color : '#39415a';
      ctx.fill();
    }

    ctx.restore();
  }

  // ── combo counter ────────────────────────────────────────────────────────

  _renderComboCounter(ctx) {
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;
    if (this.combo >= 2) {
      const ramp = this.combo < 5 ? '#ffffff' : this.combo < 10 ? '#ffe14a' : this.combo < 15 ? '#ff9a3c' : '#ff5040';
      ctx.save();
      ctx.translate(W / 2, H - 64);
      ctx.scale(this.comboScale, this.comboScale);
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px "Courier New", monospace';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(`${this.combo} HITS`, 0, 0);
      ctx.fillStyle = ramp;
      ctx.fillText(`${this.combo} HITS`, 0, 0);
      // timer underline
      const tw2 = 120 * Math.max(0, this.comboTimer / 2.2);
      ctx.fillStyle = ramp;
      ctx.fillRect(-tw2 / 2, 8, tw2, 3);
      ctx.restore();
    }
    // break pop
    if (this.comboBreak > 0) {
      const t = 1 - this.comboBreak / 0.5;
      ctx.save();
      ctx.translate(W / 2, H - 64);
      ctx.globalAlpha = 1 - t;
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px "Courier New", monospace';
      // breaks apart: two halves fly out
      ctx.save();
      ctx.translate(-30 - 60 * t, -20 * t);
      ctx.rotate(-0.3 * t);
      ctx.fillStyle = '#8a91a8';
      ctx.fillText(`${this.comboBreakVal}`, 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(40 + 70 * t, 10 * t);
      ctx.rotate(0.35 * t);
      ctx.fillStyle = '#8a91a8';
      ctx.fillText('HITS', 0, 0);
      ctx.restore();
      ctx.restore();
    }
  }

  // ── counters / progress ──────────────────────────────────────────────────

  _renderCollectibles(ctx, game) {
    const st = game.stage;
    ctx.save();
    ctx.font = 'bold 14px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    const text = `◆ ${st.largeFound}/${st.largeTotal}`;
    ctx.strokeText(text, 16, 30);
    ctx.fillStyle = '#ffd24a';
    ctx.fillText(text, 16, 30);
    ctx.font = '12px "Courier New", monospace';
    const killText = `KO ${game.player.kills}`;
    ctx.strokeText(killText, 16, 50);
    ctx.fillStyle = '#c9d4ee';
    ctx.fillText(killText, 16, 50);
    ctx.restore();
  }

  _renderProgressBar(ctx, game) {
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;
    const frac = Math.max(0, Math.min(1, game.player.x / game.stage.length));
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, H - 4, W, 4);
    ctx.fillStyle = 'rgba(125,224,255,0.5)';
    ctx.fillRect(0, H - 4, W * frac, 4);
    // player marker
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(W * frac, H - 7);
    ctx.lineTo(W * frac - 4, H);
    ctx.lineTo(W * frac + 4, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _renderLowHP(ctx, p) {
    if (p.hp / p.maxHP >= CONFIG.LOW_HP_FRACTION || p.dead) return;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;
    const pulse = 0.25 + 0.18 * Math.sin(performance.now() / 220);
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, H * 0.8);
    g.addColorStop(0, 'rgba(200,30,30,0)');
    g.addColorStop(1, `rgba(200,30,30,${pulse})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // ── stage title card ─────────────────────────────────────────────────────

  _renderTitleCard(ctx) {
    const t = this.titleCard.t;
    if (t < 0) return;
    const W = CONFIG.WIDTH, H = CONFIG.HEIGHT;
    const parts = this.titleCard.text.split(' — ');

    ctx.save();
    ctx.textAlign = 'center';

    // 2-part stamp: part 1 slams in at t=0, part 2 at t=0.25; hold; slide out at 2.6
    const stamp = (text, delay, y, size) => {
      const tt = t - delay;
      if (tt < 0) return;
      let scale = 1, alpha = 1, x = W / 2;
      if (tt < 0.18) {
        scale = 2.2 - (tt / 0.18) * 1.2;
        alpha = tt / 0.18;
      } else if (t > 2.6) {
        const out = (t - 2.6) / 0.5;
        x = W / 2 + out * out * W * 0.7;
        alpha = 1 - out;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `bold ${size}px "Courier New", monospace`;
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(text, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, 0, 0);
      ctx.restore();
      // impact ring on land
      if (tt > 0.16 && tt < 0.3) {
        ctx.save();
        ctx.globalAlpha = 1 - (tt - 0.16) / 0.14;
        ctx.strokeStyle = '#7de0ff';
        ctx.lineWidth = 2;
        const r = 30 + (tt - 0.16) * 900;
        ctx.beginPath();
        ctx.ellipse(W / 2, y - size * 0.35, r * 2.2, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };

    stamp(parts[0] || '', 0, H * 0.4, 44);
    stamp(parts[1] || '', 0.25, H * 0.4 + 52, 30);
    ctx.restore();
  }
}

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
