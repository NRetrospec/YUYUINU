# Phase 0 — Codebase & Asset Audit

Date: 2026-06-10 · Auditor: Claude (rebuild agent)

## 1. What exists

### Code (React 19 + TypeScript + Vite)

| System | File | Verdict |
|---|---|---|
| Shell | `src/App.tsx`, `src/main.tsx` | **Replace.** React + Vite contradicts the target stack (vanilla ES modules, no build step). DOM-based CRT overlay moves to canvas. |
| Game loop | `src/game/GameEngine.ts` | **Replace.** Variable timestep tied to rAF (`dt = timestamp - last`, capped 50ms). No fixed timestep, no interpolation, no substep cap, no `visibilitychange` pause. Combat resolution, state flow (title/playing/gameover/victory) are usable as reference only. |
| Input | `src/game/core/InputManager.ts` | **Concepts kept.** Keyboard buffering via timestamps is sound. Hardcoded key checks everywhere, no gamepad, no rebindable action map. Rebuilt as action-mapped input with kb+gamepad. |
| Camera | `src/game/core/Camera.ts` | **Concepts kept.** Smooth follow + bounds + shake exist, but shake is `Math.random()` jitter (not trauma-based), no lookahead, no deadzone, no vertical platform snapping. |
| Particles | `src/game/core/ParticleSystem.ts` | **Concepts kept.** Good preset vocabulary (hitSpark, dashTrail, landDust, spiritGunBlast, windScar). **No pooling** — `push`/`splice` allocates in the hot loop. Rebuilt pooled. |
| Player | `src/game/characters/Player.ts` | **Best code in the old build.** Coyote time (80ms → spec 120ms), jump buffer (100ms ✓), variable jump cut, dash with i-frames, AABB resolution by min-overlap, one-way platforms (no drop-through). Tuning constants migrate into CONFIG. Missing: double jump FX/squash-stretch, apex hang, fast-fall gravity, attack canceling, hitstop is a self-freeze stub only. |
| Animation | `src/game/characters/AnimationController.ts` | **Design kept.** Priority-layered, event-driven FSM (hurt > special > attack > dash > land > air > locomotion) with LOOP/ONCE/ONCE_THEN. This is genuinely good architecture; ported to JS and made data-driven from `animations.json`. |
| Sprite draw | `src/game/characters/CharacterRenderer.ts` | **Broken.** Loads per-frame PNGs (`/sprites/Y-idle-0.png` …) that **do not exist in the repo**. Both characters currently render as nothing (silent fail on `img.complete` check). |
| Enemies | `src/game/enemies/Enemy.ts` | **Replace.** Vector-doodle bodies (rect+ellipse "thug"/"demon"), ad-hoc 5-state AI without Alert state, no separation steering, no telegraphs, no mini-boss, allocates per frame. |
| Level | `src/game/level/LevelData.ts` | **Shape kept.** Platform/enemy/collectible/decoration data layout is fine; geometry redesigned around the 4-zone spec (gates, vertical alley, rooftop run, boss arena). Moves to `src/data/stage01.json`. |
| Level render | `src/game/level/LevelRenderer.ts` | **Partially kept.** Parallax tiling, lamp/neon/vending drawing all reusable as foreground dressing. Parallax factors (0.1/0.3/0.5) re-tuned to spec (0.1/0.4/0.75); backgrounds were drawn alpha-blended on top of each other rather than as proper bands. |
| HUD | `src/game/ui/GameUI.ts` | **Replace.** Static panel, instant value snapping, no SP bar, no ghost damage, no combo counter, no cooldown sweep, switch "wheel" is a passive 0.5s toast, not an interactive menu. |
| Audio | — | **Missing entirely.** No AudioContext anywhere in the project. |

### Other gaps vs. spec (missing entirely)
SP/spirit-energy system · ability definitions (all 6) · interactive switch overlay · hitstop on victims · hit flash · damage numbers · combo counter · zones/gates/progression · drop-through one-ways · moving platforms · collectible magnet · mini-boss · slow-mo/punch-zoom · debug overlay (F1) · object pooling · offscreen static layers · letterbox integer scaling · gamepad · audio.

## 2. Asset reality check (important)

### Sprites — `public/sprites/`
The two files are **labeled reference sheets (1280×714 JPG)** on grid-paper backgrounds, *not* sliced transparent sheets:

- `photo_…640_y.jpg` — **Yusuke**, 3 rows × 8 cells (cell ≈160px wide):
  - Row 1 *SPIRIT GUN*: idle, form gun, gathering, charging, fired-small, fired-med, fired-large, recoil
  - Row 2 *PUNCH COMBO*: ready, jab prep, jab execute, cross prep, cross execute, uppercut prep, uppercut execute, follow through
  - Row 3 *SPIRIT WAVE KICK*: jump, mid-air stance, kick execute, kick impact, kick reset, descent, landing, idle
- `photo_…643_y.jpg` — **Inuyasha**, 5 labeled groups: Idle/Prepare (4), Sword Unsheathing (5), Wind Scar Vertical (6), Wind Scar Horizontal (7), Finishing Blow/Jump Attack (5), After-Slash Pose (3)

The PNG frames the old code expects were never produced; `scripts/process_sprites.py` expects yet another set of files (`Y-idle.png` strips) that also don't exist, and it resamples with LANCZOS (violates pixel integrity).

**Consequence:** a slicing pipeline is required: cell extraction → grid-paper background removal (edge flood-fill; safe because the art has thick dark outlines) → content crop → transparent PNG at **native resolution, zero resampling**. Frame data goes to `src/data/animations.json`.

**⚠ Missing animation frames (flagged per spec rule 6 — these do not exist in the sheets):**
- Both characters: **run, walk, dash, hurt** cycles
- Inuyasha: **jump/fall/land** (Yusuke's kick row provides jump/descent/landing)
- Both: death, charge-loop, parry pose

These are mapped to the closest existing frames (translation/flip only — never distortion) and clearly marked `"placeholder": true` in `animations.json`. Supplying real sheets later means editing JSON only.

### Backgrounds — `public/images/` (1408×768 JPG, excellent quality)
- `bg-city-far.jpg` — night skyline w/ neon. Clean far layer (0.1×).
- `bg-city-mid.jpg` — alley storefronts. Mid layer (0.4×).
- `bg-city-near.jpg` — street level w/ vending machines. Near layer (0.75×).

Note: each is a *full scene* with its own ground/sky, not a cutout layer. They are used as horizontally-tiled parallax bands with crop + edge blending; the near layer is cropped above its street so the gameplay ground reads as the true floor.

## 3. Rebuild decisions

- **Internal resolution 960×540** (not 480×270): sliced characters are ~110–150px tall natively; at 960×540 they read at Streets-of-Rage proportions (~25% screen height) with **zero sprite scaling (1×)**. Integer-scales cleanly to 1080p/4K.
- Vanilla JS ES modules in the spec's exact layout; old `src/game` TS removed at the end. ES modules cannot load over `file://`, so deliverable runs with a one-line static server (`npx serve` / `python -m http.server`) — noted in README.
- Old tuned values (gravity 1800, run 280 px/s ≈ 8u/s @ 35px/u, jump −520) seed the new CONFIG, adjusted to spec (coyote 120ms, dash 0.15s/0.8s CD, apex hang, fast-fall 1.6×).
