# SPIRIT CROSSOVER — Yusuke × Inuyasha

A 2D beat-em-up platformer in pure HTML5 Canvas + vanilla JavaScript (ES modules,
no framework, no build step). Hollow Knight movement, Streets of Rage 4 combat
juice, hot-swappable characters.

## Run it

ES modules can't load over `file://`, so serve the folder (one line):

```
npm start            # npx serve . -l 8077
# or: python -m http.server 8077
```

Open http://localhost:8077

**Tests** (Playwright, headless): `npm test` (boot/smoke + screenshots) ·
`npm run test:deep` (scripted full playthrough: combat, all 6 abilities,
gates, boss, stage clear, game over).

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Move | A/D or ←/→ | Stick / D-pad |
| Jump (×2) | Space | A |
| Drop through platform | ↓ + Space | ↓ + A |
| Attack / plunge (air) | J or Z | X |
| Special ability | K or X | Y |
| Cycle ability | Q | RB |
| Dash (i-frames) | Shift or L | LB |
| Character switch | Tab | Select |
| Pause | Esc | Start |
| Debug overlay + free SP | F1 | — |
| CRT scanlines toggle | F2 | — |

Keyboard + gamepad are both live simultaneously. Rebinding = edit
`KEY_BINDINGS` / `PAD_BINDINGS` in `src/engine/input.js`.

## File map

```
index.html                  entry point
src/
  config.js                 ★ CONFIG — every tunable number + DEBUG flags
  main.js                   bootstrap (exposes window.game for live tuning)
  engine/
    game.js                 fixed 60Hz loop (accumulator + interpolation),
                            game states, render order, debug overlay
    renderer.js             960×540 internal canvas, integer upscale,
                            letterbox, CRT overlay, sprite draw (flip /
                            squash-stretch / source-atop white flash)
    input.js                action-mapped kb+gamepad, buffering, tap latching
    assets.js               manifest loader w/ progress
    audio.js                Web Audio buses, synthesized SFX (±5% pitch),
                            procedural music loop + boss intensity layer
    camera.js               deadzone, lookahead, grounded vertical snap,
                            trauma shake (trauma²), punch-zoom
    physics.js              AABB move&collide, one-way platforms, carry
    particles.js            pooled particles (600, zero alloc/frame)
    statemachine.js         generic FSM (enemy AI)
    animator.js             priority-layered animation player (data-driven)
  game/
    characters.js           ★ CHARACTERS data (stats, combos, abilities)
    player.js               movement + combat controller (shared, data-driven)
    abilities.js            6 specials + pooled projectiles
    combat.js               hit resolution: hitstop, knockback, sparks, SP
    enemies.js              Thug / Jumper / Brawler mini-boss FSMs
    stage.js                zones, gates, movers, collectibles, parallax
    hud.js                  tweened HUD, ghost HP, combo counter, title card
    switchmenu.js           character swap overlay
    fx.js                   screen flash, afterimages, damage numbers, toasts
  data/
    animations.json         ★ every animation: frames / fps / mode
    stage01.json            ★ stage layout: platforms, zones, spawns, orbs
public/sprites/frames/      extracted transparent frames + frames.json
scripts/
  slice_sprites.py          sheet JPG → frame PNG extraction pipeline
  generate_frames.py        OpenAI generation of missing animation frames
  integrate_frames.py       slices/normalizes generated strips into the game
  smoke_test.mjs            boot test + screenshots
  deep_test.mjs             full scripted playthrough test
AUDIT.md                    Phase-0 audit of the original codebase/assets
```

## Tuning guide

Everything lives in `src/config.js` — movement (accel/decel times, jump,
coyote/buffer, dash), combat (hitstop frames, trauma amounts, knockback,
combo window), camera (lookahead, deadzone, smooth), SP economy, HUD timing.
The game world is pixels; characters are drawn at native sprite resolution
(1× — never scaled). With the game running, tweak live from the browser
console via `window.game`, e.g. `game.player.sp = 100`.

Animation mappings (which frame plays for which state) are pure data in
`src/data/animations.json`; stage geometry in `src/data/stage01.json`.

## Asset pipeline

The two source sheets are labeled reference JPGs on grid paper, not clean
sprite sheets. `scripts/slice_sprites.py` extracts every cell and removes the
background by flood fill with per-sheet classifiers (Inuyasha's silver hair is
literally the same color as the grid paper — an edge-barrier flood respecting
the dark cel outlines keeps his face/hair intact). Pixels are kept verbatim or
made transparent; never recolored, never resampled.

Missing animations were generated with the OpenAI image API
(`scripts/generate_frames.py`, needs `OPENAI_API_KEY` in `.env`) using the
extracted frames as style references, then pixel-snapped to the native sprite
scale with NEAREST. Currently generated & in use: **Yusuke run cycle (3
frames), both dash poses, Yusuke charge aura**.

## Assumptions & known gaps

- **No enemy or FX sprite sheets were provided** — enemies are canvas-drawn in
  a matching cel style (thick outlines); swap `Enemy.drawBody()` for sprites
  when art exists. Projectiles/FX are canvas-drawn.
- **Sprite scale mismatch is in the source art**: Yusuke is drawn ~174 px tall,
  Inuyasha ~118 px (similar head sizes, different proportions). Both render at
  native 1× per the sprite-integrity rule.
- **Still placeholder (mapped to nearest existing pose, flagged in
  animations.json):** Inuyasha run / fall / hurt, both characters' walk.
  The generated strips for these came back unusable; regenerate later with
  `python scripts/generate_frames.py --retry inu_runstrip` etc., then
  `python scripts/integrate_frames.py`.
- `yusuke_gun_3` (charging, from the sheet) lost its face to the background
  remover (face is tinted the bg color under the aura) — replaced by the
  generated `yusuke_charge_0`.
- The three background JPGs are full scenes, not cutout layers; they're used
  as edge-faded parallax bands (0.1× / 0.4× / 0.75×).
- Directional (up/down-angled) attacks — the spec's nice-to-have — not
  implemented. Enemy respawn-on-backtrack not implemented.
- HP pool is shared across characters (clamped to the active character's max);
  SP is shared. Swap cooldown 3 s, usable mid-air, velocity preserved.
- Audio is 100% synthesized (no audio files exist in the repo); replace
  `AudioMan.play()` cases with samples when available.
