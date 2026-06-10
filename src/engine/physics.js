/**
 * physics.js — AABB collision vs. platform list, with one-way platforms,
 * drop-through, and moving-platform carry. Entities use feet-anchored
 * positions: (x, y) = bottom-center; hitbox = [x-w/2, y-h, w, h].
 */

export function aabbOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/**
 * Move an entity and resolve collisions against platforms.
 * @param e entity with x, y (feet), w, h, vx, vy, grounded, dropTimer
 * @param platforms array of {x, y, w, h, oneWay, vx?, vy?} (solid world rects)
 * @param dt fixed timestep
 * @returns {{landed:boolean, hitWall:boolean, hitCeil:boolean, ground:object|null}}
 */
export function moveAndCollide(e, platforms, dt) {
  const result = { landed: false, hitWall: false, hitCeil: false, ground: null };
  const wasGrounded = e.grounded;
  e.grounded = false;

  // ── horizontal pass ──
  e.x += e.vx * dt;
  let left = e.x - e.w / 2;
  const topY = () => e.y - e.h;
  for (const p of platforms) {
    if (p.oneWay) continue;
    if (!aabbOverlap(left, topY(), e.w, e.h, p.x, p.y, p.w, p.h)) continue;
    if (e.vx > 0) {
      e.x = p.x - e.w / 2;
    } else if (e.vx < 0) {
      e.x = p.x + p.w + e.w / 2;
    }
    e.vx = 0;
    result.hitWall = true;
    left = e.x - e.w / 2;
  }

  // ── vertical pass ──
  e.y += e.vy * dt;
  left = e.x - e.w / 2;
  for (const p of platforms) {
    const top = e.y - e.h;
    if (!aabbOverlap(left, top, e.w, e.h, p.x, p.y, p.w, p.h)) continue;

    if (p.oneWay) {
      // land only if falling and feet were above the surface last step
      const prevFeet = e.y - e.vy * dt;
      const dropping = e.dropTimer > 0;
      if (e.vy >= 0 && prevFeet <= p.y + Math.max(8, e.vy * dt + 1) && !dropping) {
        e.y = p.y;
        e.vy = 0;
        e.grounded = true;
        result.ground = p;
        if (!wasGrounded) result.landed = true;
      }
      continue;
    }

    if (e.vy > 0 && e.y - e.vy * dt <= p.y + 4) {
      e.y = p.y;
      e.vy = 0;
      e.grounded = true;
      result.ground = p;
      if (!wasGrounded) result.landed = true;
    } else if (e.vy < 0) {
      e.y = p.y + p.h + e.h;
      e.vy = 0;
      result.hitCeil = true;
    } else if (e.vy >= 0) {
      // overlapped from the side while falling inside: push up
      e.y = p.y;
      e.vy = 0;
      e.grounded = true;
      result.ground = p;
    }
  }

  // carry by moving platform
  if (result.ground && (result.ground.dx || result.ground.dy)) {
    e.x += result.ground.dx || 0;
    e.y += result.ground.dy || 0;
  }

  return result;
}

/** Simple ground probe: is there a platform within `dist` below feet at x? */
export function groundBelow(x, y, platforms, dist = 40) {
  for (const p of platforms) {
    if (x >= p.x && x <= p.x + p.w && p.y >= y - 1 && p.y <= y + dist) return p;
  }
  return null;
}
