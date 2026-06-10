/**
 * input.js — action-mapped input: keyboard + gamepad, both live at once.
 * All game code reads ACTIONS (never raw keys), so rebinding = editing
 * the BINDINGS tables. Press timestamps enable jump/attack buffering.
 */

export const ACTIONS = [
  'left', 'right', 'up', 'down',
  'jump', 'attack', 'special', 'cycle', 'dash', 'switch',
  'pause', 'confirm', 'cancel', 'debug', 'crt',
];

/** Keyboard: action -> KeyboardEvent.code list (rebind here). */
export const KEY_BINDINGS = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  jump: ['Space'],
  attack: ['KeyJ', 'KeyZ'],
  special: ['KeyK', 'KeyX'],
  cycle: ['KeyQ'],
  dash: ['ShiftLeft', 'ShiftRight', 'KeyL'],
  switch: ['Tab'],
  pause: ['Escape'],
  confirm: ['Enter', 'Space', 'KeyJ', 'KeyZ'],
  cancel: ['Escape', 'KeyK', 'KeyX'],
  debug: ['F1'],
  crt: ['F2'],
};

/** Gamepad: action -> standard-mapping button indices. */
export const PAD_BINDINGS = {
  jump: [0],        // A / Cross
  attack: [2],      // X / Square
  special: [3],     // Y / Triangle
  cycle: [5],       // RB
  dash: [4],        // LB
  switch: [8],      // Select / Back
  pause: [9],       // Start
  confirm: [0],
  cancel: [1],
  left: [14],       // d-pad
  right: [15],
  up: [12],
  down: [13],
};
const PAD_DEADZONE = 0.35;

export class Input {
  constructor(target = window) {
    this.down = new Set();          // actions currently held
    this.pressed = new Set();       // actions newly pressed this frame
    this.released = new Set();      // actions released this frame
    this.pressTime = new Map();     // action -> performance.now() of press
    this._keysDown = new Set();
    this._padDown = new Set();
    this._prevDown = new Set();
    this._eventPresses = new Set(); // latches taps shorter than one frame
    this._codeToActions = new Map();

    for (const [action, codes] of Object.entries(KEY_BINDINGS)) {
      for (const code of codes) {
        if (!this._codeToActions.has(code)) this._codeToActions.set(code, []);
        this._codeToActions.get(code).push(action);
      }
    }

    target.addEventListener('keydown', (e) => {
      if (this._codeToActions.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      for (const a of this._codeToActions.get(e.code) || []) {
        this._keysDown.add(`${a}:${e.code}`);
        this._eventPresses.add(a);
      }
    });
    target.addEventListener('keyup', (e) => {
      for (const a of this._codeToActions.get(e.code) || []) {
        this._keysDown.delete(`${a}:${e.code}`);
      }
    });
    target.addEventListener('blur', () => {
      this._keysDown.clear();
      this._padDown.clear();
    });
  }

  /** Poll gamepad + diff key/pad state into pressed/released sets. Call once per render frame. */
  update() {
    this._padDown.clear();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      for (const [action, buttons] of Object.entries(PAD_BINDINGS)) {
        for (const b of buttons) {
          if (pad.buttons[b] && pad.buttons[b].pressed) this._padDown.add(action);
        }
      }
      if (pad.axes[0] < -PAD_DEADZONE) this._padDown.add('left');
      if (pad.axes[0] > PAD_DEADZONE) this._padDown.add('right');
      if (pad.axes[1] < -PAD_DEADZONE) this._padDown.add('up');
      if (pad.axes[1] > PAD_DEADZONE) this._padDown.add('down');
      break; // first connected pad only
    }

    this._prevDown = new Set(this.down);
    this.down.clear();
    for (const entry of this._keysDown) this.down.add(entry.split(':')[0]);
    for (const a of this._padDown) this.down.add(a);

    this.pressed.clear();
    this.released.clear();
    const now = performance.now();
    for (const a of this.down) {
      if (!this._prevDown.has(a)) {
        this.pressed.add(a);
        this.pressTime.set(a, now);
      }
    }
    // taps that went down AND up between two updates still count
    for (const a of this._eventPresses) {
      if (!this.pressed.has(a) && !this._prevDown.has(a)) {
        this.pressed.add(a);
        this.pressTime.set(a, now);
      }
    }
    this._eventPresses.clear();
    for (const a of this._prevDown) {
      if (!this.down.has(a)) this.released.add(a);
    }
  }

  isDown(action) { return this.down.has(action); }
  justPressed(action) { return this.pressed.has(action); }
  justReleased(action) { return this.released.has(action); }

  /** Was `action` pressed within the last `sec` seconds? (input buffering) */
  buffered(action, sec) {
    const t = this.pressTime.get(action);
    return t !== undefined && performance.now() - t < sec * 1000;
  }

  /** Consume a buffered press so it can't double-fire. */
  consume(action) {
    this.pressTime.delete(action);
  }

  /** -1 | 0 | 1 horizontal axis */
  get axisX() {
    return (this.isDown('right') ? 1 : 0) - (this.isDown('left') ? 1 : 0);
  }
}
