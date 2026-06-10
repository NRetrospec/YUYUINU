/**
 * animator.js — data-driven, priority-layered animation player.
 * Ported from the old build's AnimationController (its one good idea):
 * physics fires EVENTS / desired states; the animator resolves them by
 * priority so there are no one-frame races. Frame data comes from
 * animations.json — code never hardcodes frame lists.
 *
 * State config: { frames: [ids], fps, mode: 'loop'|'once'|'onceThen',
 *                 next?, placeholder?, bob? }
 */

const DEFAULT_PRIORITY = {
  death: -1,
  hurt: 0,
  special: 1,
  attack: 2,
  dash: 3,
  land: 4,
  jump: 5,
  fall: 6,
  run: 7,
  idle: 9,
};

/** Resolve a state name to its priority bucket. */
function priorityOf(name) {
  if (name in DEFAULT_PRIORITY) return DEFAULT_PRIORITY[name];
  if (name.startsWith('attack') || name === 'plunge') return 2;
  if (name === 'swap_in') return 1;
  return 1; // ability states behave like specials
}

export class Animator {
  /**
   * @param {object} charAnims animations.json entry: { states: {...} }
   */
  constructor(charAnims) {
    this.states = charAnims.states;
    this.state = 'idle';
    this.time = 0;
    this.frameIndex = 0;
    this.done = false; // a 'once' state finished (holding last frame)
  }

  setCharacter(charAnims) {
    this.states = charAnims.states;
    if (!this.states[this.state]) this.play('idle', true);
  }

  cfg(name = this.state) { return this.states[name]; }

  duration(name = this.state) {
    const c = this.states[name];
    return c.frames.length / c.fps;
  }

  /**
   * Request a state. Higher priority interrupts; equal/lower priority only
   * takes over when the current 'once' state has finished (or current loops).
   * @param {boolean} force bypass interrupt rules (hurt, swaps)
   */
  play(name, force = false) {
    if (!this.states[name]) return false;
    if (name === this.state && !force) return true;

    if (!force) {
      const cur = this.states[this.state];
      const canInterrupt =
        priorityOf(name) < priorityOf(this.state) ||
        cur.mode === 'loop' ||
        this.done;
      if (!canInterrupt) return false;
    }
    this.state = name;
    this.time = 0;
    this.frameIndex = 0;
    this.done = this.states[name].frames.length === 0;
    return true;
  }

  /** Force-restart the same state (combo chains re-trigger attack anims). */
  restart(name) {
    this.state = name;
    this.time = 0;
    this.frameIndex = 0;
    this.done = false;
  }

  update(dt) {
    const c = this.states[this.state];
    if (!c) return;
    this.time += dt;
    const dur = c.frames.length / c.fps;

    if (c.mode === 'loop') {
      const t = this.time % dur;
      this.frameIndex = Math.min((t / dur * c.frames.length) | 0, c.frames.length - 1);
    } else {
      if (this.time >= dur) {
        if (c.mode === 'onceThen' && c.next) {
          this.play(c.next, true);
          return;
        }
        this.done = true;
        this.frameIndex = c.frames.length - 1;
      } else {
        this.frameIndex = Math.min((this.time / dur * c.frames.length) | 0, c.frames.length - 1);
      }
    }
  }

  /** Current frame id (key into frames.json / image assets). */
  get frameId() {
    const c = this.states[this.state];
    return c.frames[Math.min(this.frameIndex, c.frames.length - 1)];
  }

  /** Normalized progress 0..1 through the current state. */
  get progress() {
    return Math.min(1, this.time / this.duration());
  }
}
