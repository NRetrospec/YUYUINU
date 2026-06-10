/**
 * CONFIG — every tunable "magic number" in the game lives here.
 * Units are pixels and seconds unless noted. 1 world unit ≈ 52 px
 * (spec values like "run 8 u/s" were converted at that scale, then
 * hand-tuned for feel at the native sprite sizes).
 */
export const CONFIG = {
  // ── Display ────────────────────────────────────────────────────────────
  WIDTH: 960,
  HEIGHT: 540,
  FIXED_DT: 1 / 60,
  MAX_SUBSTEPS: 5,

  // ── Movement (Hollow Knight DNA) ───────────────────────────────────────
  RUN_SPEED: 430,            // max ground speed
  RUN_ACCEL_TIME: 0.08,      // 0 → max
  RUN_DECEL_TIME: 0.05,      // max → 0 (snappy stops)
  AIR_CONTROL: 0.72,         // fraction of ground accel while airborne
  GRAVITY: 3400,
  FALL_GRAVITY_MULT: 1.6,    // descending
  APEX_GRAVITY_MULT: 0.7,    // near-apex hang
  APEX_THRESHOLD: 90,        // |vy| below this = apex zone
  MAX_FALL: 1500,
  JUMP_VELOCITY: 1230,
  DOUBLE_JUMP_VELOCITY: 1120,
  JUMP_CUT_MULT: 0.5,        // early release cuts velocity 50%
  COYOTE_TIME: 0.12,
  JUMP_BUFFER: 0.10,
  ATTACK_BUFFER: 0.15,
  DASH_SPEED: 1450,
  DASH_TIME: 0.16,
  DASH_COOLDOWN: 0.8,
  DASH_GHOSTS: 3,            // afterimages per dash
  DROP_THROUGH_TIME: 0.18,   // one-way platform drop window

  // ── Squash & stretch (draw-scale only, sprites untouched) ──────────────
  JUMP_STRETCH: 1.15,
  LAND_SQUASH: 1.2,
  SQUASH_RECOVER: 0.1,       // lerp-back seconds

  // ── Combat ─────────────────────────────────────────────────────────────
  COMBO_WINDOW: 0.4,
  HITSTOP_LIGHT: 3 / 60,
  HITSTOP_MED: 4 / 60,
  HITSTOP_HEAVY: 5 / 60,
  SHAKE_LIGHT: 0.25,         // trauma added per event (shake = trauma²)
  SHAKE_MED: 0.4,
  SHAKE_HEAVY: 0.6,
  SHAKE_MAX_OFFSET: 22,      // px at trauma 1
  SHAKE_DECAY: 1.6,          // trauma per second
  KNOCKBACK_LIGHT: 320,
  KNOCKBACK_HEAVY: 720,
  LAUNCH_VY: -620,           // heavy finisher launch
  ENEMY_STUN_TIME: 0.35,
  PLAYER_HURT_TIME: 0.3,
  PLAYER_IFRAMES: 0.9,
  PLUNGE_SPEED: 1500,
  PLUNGE_SHOCK_RADIUS: 150,

  // ── SP / abilities ─────────────────────────────────────────────────────
  SP_MAX: 100,
  SP_REGEN: 2,               // per second
  SP_PER_HIT: 3,             // per landed hit
  SWAP_COOLDOWN: 3,

  // ── Camera ─────────────────────────────────────────────────────────────
  CAM_LOOKAHEAD: 80,         // px in facing direction
  CAM_LOOKAHEAD_EASE: 3.2,   // 1/s
  CAM_SMOOTH_X: 8,           // 1/s exponential
  CAM_SMOOTH_Y: 6,
  CAM_DEADZONE_W: 90,
  CAM_DEADZONE_H: 60,
  CAM_VERTICAL_OFFSET: -120, // bias view upward from feet

  // ── Slow-mo / punch-zoom ───────────────────────────────────────────────
  BOSS_KILL_SLOWMO: 0.3,
  BOSS_KILL_SLOWMO_TIME: 0.7,
  BOSS_KILL_ZOOM: 1.05,
  CLEAR_SLOWMO: 0.5,

  // ── Collectibles ───────────────────────────────────────────────────────
  ORB_MAGNET_RADIUS: 80,     // ~1.5 u
  ORB_SP_SMALL: 15,
  ORB_SP_LARGE: 40,
  ORB_HP_LARGE: 10,
  HEALTH_FRAGMENT_HP: 25,

  // ── HUD ────────────────────────────────────────────────────────────────
  HUD_TWEEN: 0.15,
  GHOST_HP_DELAY: 0.4,
  GHOST_HP_SPEED: 0.8,       // fraction of bar per second
  LOW_HP_FRACTION: 0.25,

  // ── Audio ──────────────────────────────────────────────────────────────
  MASTER_VOL: 0.8,
  MUSIC_VOL: 0.35,
  SFX_VOL: 0.7,
  PITCH_VARIANCE: 0.05,
};

/** Mutable debug switches (F1 toggles DEBUG.enabled). */
export const DEBUG = {
  enabled: false,
  freeSP: false,
};
