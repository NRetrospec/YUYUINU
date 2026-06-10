/**
 * statemachine.js — generic FSM used by enemies (and reusable elsewhere).
 * States are plain objects: { enter?(o), update?(o, dt), exit?(o) }.
 */
export class StateMachine {
  /**
   * @param {object} owner passed to every state callback
   * @param {Record<string, {enter?:Function, update?:Function, exit?:Function}>} states
   * @param {string} initial
   */
  constructor(owner, states, initial) {
    this.owner = owner;
    this.states = states;
    this.current = initial;
    this.time = 0; // seconds in current state
    const s = states[initial];
    if (s && s.enter) s.enter(owner);
  }

  set(name) {
    if (name === this.current) return;
    const prev = this.states[this.current];
    if (prev && prev.exit) prev.exit(this.owner);
    this.current = name;
    this.time = 0;
    const next = this.states[name];
    if (next && next.enter) next.enter(this.owner);
  }

  update(dt) {
    this.time += dt;
    const s = this.states[this.current];
    if (s && s.update) s.update(this.owner, dt);
  }

  is(name) { return this.current === name; }
}
