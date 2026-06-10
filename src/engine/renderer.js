/**
 * renderer.js — internal-resolution canvas, integer upscale w/ letterbox,
 * crisp pixel rendering, CRT overlay, and the sprite-draw helper that
 * applies flip / squash & stretch / white-flash WITHOUT touching source
 * sprite pixels (flash uses an offscreen 'source-atop' composite).
 */
import { CONFIG } from '../config.js';

export class Renderer {
  /** @param {HTMLCanvasElement} displayCanvas */
  constructor(displayCanvas) {
    this.display = displayCanvas;
    this.displayCtx = displayCanvas.getContext('2d');

    this.canvas = document.createElement('canvas');
    this.canvas.width = CONFIG.WIDTH;
    this.canvas.height = CONFIG.HEIGHT;
    this.ctx = this.canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;

    // offscreen scratch for white-flash silhouettes
    this._flash = document.createElement('canvas');
    this._flash.width = 512;
    this._flash.height = 512;
    this._flashCtx = this._flash.getContext('2d');

    // pre-rendered scanline pattern
    this.crtEnabled = true;
    this._crt = document.createElement('canvas');
    this._crt.width = 4;
    this._crt.height = 4;
    const cctx = this._crt.getContext('2d');
    cctx.fillStyle = 'rgba(0,0,0,0.45)';
    cctx.fillRect(0, 2, 4, 1);
    this._crtPattern = this.ctx.createPattern(this._crt, 'repeat');

    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this._resize = this._resize.bind(this);
    window.addEventListener('resize', this._resize);
    this._resize();
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // integer scale that fits, min 1
    this.scale = Math.max(1, Math.min(Math.floor(w / CONFIG.WIDTH), Math.floor(h / CONFIG.HEIGHT)));
    // allow fractional only if window is smaller than internal res
    if (w < CONFIG.WIDTH || h < CONFIG.HEIGHT) {
      this.scale = Math.min(w / CONFIG.WIDTH, h / CONFIG.HEIGHT);
    }
    this.display.width = Math.round(CONFIG.WIDTH * this.scale);
    this.display.height = Math.round(CONFIG.HEIGHT * this.scale);
    this.display.style.width = `${this.display.width}px`;
    this.display.style.height = `${this.display.height}px`;
    this.displayCtx.imageSmoothingEnabled = false;
  }

  /** Start an internal frame. */
  begin() {
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.clearRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    return this.ctx;
  }

  /** Blit internal canvas to the display with letterboxing. */
  present() {
    const dctx = this.displayCtx;
    dctx.fillStyle = '#000';
    dctx.fillRect(0, 0, this.display.width, this.display.height);
    dctx.imageSmoothingEnabled = false;
    dctx.drawImage(this.canvas, 0, 0, this.display.width, this.display.height);
  }

  /** Draw the CRT scanline overlay (call last, before present). */
  drawCRT() {
    if (!this.crtEnabled) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = this._crtPattern;
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    // soft vignette
    const g = ctx.createRadialGradient(
      CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2, CONFIG.HEIGHT * 0.45,
      CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2, CONFIG.HEIGHT * 0.95
    );
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    ctx.restore();
  }

  /**
   * Draw a sprite frame anchored at feet (bottom-center).
   * @param {object} o options:
   *   img, meta {w,h,ax,ay}, x, y (screen feet pos), flip,
   *   scaleX/scaleY (squash & stretch), alpha, flash (0..1 white silhouette)
   */
  drawSprite(o) {
    const ctx = this.ctx;
    const m = o.meta;
    const sx = o.scaleX ?? 1;
    const sy = o.scaleY ?? 1;
    ctx.save();
    ctx.translate(Math.round(o.x), Math.round(o.y));
    ctx.scale(o.flip ? -sx : sx, sy);
    if (o.alpha !== undefined && o.alpha < 1) ctx.globalAlpha = o.alpha;

    if (o.flash && o.flash > 0.01) {
      // white silhouette via source-atop on scratch canvas (sprite untouched)
      const fc = this._flashCtx;
      fc.clearRect(0, 0, m.w + 2, m.h + 2);
      fc.globalCompositeOperation = 'source-over';
      fc.drawImage(o.img, 0, 0);
      fc.globalCompositeOperation = 'source-atop';
      fc.globalAlpha = Math.min(1, o.flash);
      fc.fillStyle = '#ffffff';
      fc.fillRect(0, 0, m.w, m.h);
      fc.globalAlpha = 1;
      ctx.drawImage(this._flash, 0, 0, m.w, m.h, -m.ax, -m.ay, m.w, m.h);
    } else {
      ctx.drawImage(o.img, -m.ax, -m.ay);
    }
    ctx.restore();
  }
}
