/**
 * camera.js — modern platformer camera:
 * soft deadzone, eased facing lookahead, grounded vertical snapping,
 * trauma-based shake (shake = trauma², linear decay), zoom impulses,
 * world-bounds clamping, and prev-state interpolation for smooth render.
 */
import { CONFIG } from '../config.js';

export class Camera {
  constructor(viewW, viewH) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.x = 0;               // top-left, world px
    this.y = 0;
    this.prevX = 0;
    this.prevY = 0;
    this.lookahead = 0;       // eased current lookahead offset
    this.groundY = 0;         // last grounded target y (vertical snap)
    this.trauma = 0;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.bounds = { x0: 0, y0: 0, x1: 10000, y1: 2000 };
    this._shakeX = 0;
    this._shakeY = 0;
    this._t = 0;
  }

  setBounds(x0, y0, x1, y1) {
    this.bounds = { x0, y0, x1, y1 };
  }

  /** Hard-snap to a target (level start / respawn). */
  snapTo(tx, ty) {
    this.x = tx - this.viewW / 2;
    this.y = ty - this.viewH / 2;
    this.groundY = ty;
    this._clamp();
    this.prevX = this.x;
    this.prevY = this.y;
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  punchZoom(scale, _dur = 0.25) {
    this.zoomTarget = scale;
  }

  /**
   * @param target {{x:number,y:number,facing:number,grounded:boolean}}
   */
  update(dt, target) {
    this.prevX = this.x;
    this.prevY = this.y;
    this._t += dt;

    // ── lookahead in facing direction, eased ──
    const wantLook = target.facing * CONFIG.CAM_LOOKAHEAD;
    this.lookahead += (wantLook - this.lookahead) *
      Math.min(1, CONFIG.CAM_LOOKAHEAD_EASE * dt);

    // ── horizontal: soft deadzone around view center ──
    const cx = this.x + this.viewW / 2;
    const targetX = target.x + this.lookahead;
    const dzw = CONFIG.CAM_DEADZONE_W / 2;
    let errX = 0;
    if (targetX > cx + dzw) errX = targetX - (cx + dzw);
    else if (targetX < cx - dzw) errX = targetX - (cx - dzw);
    this.x += errX * Math.min(1, CONFIG.CAM_SMOOTH_X * dt);

    // ── vertical: only retarget when grounded (prevents jump jitter), but
    //    chase if the player leaves the view while airborne ──
    if (target.grounded) this.groundY = target.y;
    const targetY = this.groundY + CONFIG.CAM_VERTICAL_OFFSET;
    const cy = this.y + this.viewH / 2;
    const dzh = CONFIG.CAM_DEADZONE_H / 2;
    let errY = 0;
    if (targetY > cy + dzh) errY = targetY - (cy + dzh);
    else if (targetY < cy - dzh) errY = targetY - (cy - dzh);
    // emergency chase: airborne player escaping the frame
    const screenY = target.y - this.y;
    if (screenY < 90) errY = Math.min(errY, target.y - 90 - this.y);
    if (screenY > this.viewH - 60) errY = Math.max(errY, target.y - (this.viewH - 60) - this.y);
    this.y += errY * Math.min(1, CONFIG.CAM_SMOOTH_Y * dt);

    this._clamp();

    // ── trauma shake ──
    this.trauma = Math.max(0, this.trauma - CONFIG.SHAKE_DECAY * dt);
    const shake = this.trauma * this.trauma;
    const m = CONFIG.SHAKE_MAX_OFFSET * shake;
    this._shakeX = m * noise1(this._t * 31);
    this._shakeY = m * noise1(this._t * 37 + 100);

    // ── zoom ease back to 1 ──
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, 10 * dt);
    this.zoomTarget += (1 - this.zoomTarget) * Math.min(1, 3 * dt);
  }

  _clamp() {
    const { x0, y0, x1, y1 } = this.bounds;
    this.x = Math.max(x0, Math.min(x1 - this.viewW, this.x));
    this.y = Math.max(y0, Math.min(y1 - this.viewH, this.y));
  }

  /** Interpolated render position incl. shake. alpha = accumulator fraction. */
  renderPos(alpha) {
    return {
      x: this.prevX + (this.x - this.prevX) * alpha + this._shakeX,
      y: this.prevY + (this.y - this.prevY) * alpha + this._shakeY,
      zoom: this.zoom,
    };
  }
}

/** Cheap smooth-ish noise in [-1, 1]. */
function noise1(t) {
  return Math.sin(t * 1.0) * 0.55 + Math.sin(t * 2.347 + 1.3) * 0.45;
}
