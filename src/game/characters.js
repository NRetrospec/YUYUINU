/**
 * characters.js — data-driven character definitions. One player entity,
 * two characters that hot-swap. All stats and ability lists live here.
 */
export const CHARACTERS = {
  yusuke: {
    name: 'YUSUKE',
    maxHP: 120,
    speedMult: 1.0,
    jumpMult: 1.0,
    attackPower: 15,
    auraColor: '#4db8ff',
    auraColorDim: '#1c4a6e',
    abilities: ['spiritGun', 'shotgun', 'spiritWave'],
    sprites: 'yusuke',
    hitbox: { w: 34, h: 150 },
    // 3-hit ground combo: damage scales off attackPower, windows in seconds
    combo: [
      { anim: 'attack1', dmgMult: 1.0, reach: 86, hitH: 90, active: [0.03, 0.1], kb: 'light' },
      { anim: 'attack2', dmgMult: 1.1, reach: 96, hitH: 90, active: [0.03, 0.1], kb: 'light' },
      { anim: 'attack3', dmgMult: 1.6, reach: 100, hitH: 130, active: [0.07, 0.17], kb: 'launch' },
    ],
    plunge: { dmgMult: 1.4, radius: 150 },
  },
  inuyasha: {
    name: 'INUYASHA',
    maxHP: 150,
    speedMult: 0.875,
    jumpMult: 1.08,
    attackPower: 20,
    auraColor: '#ffb347',
    auraColorDim: '#7a4d14',
    abilities: ['windScar', 'ironReaver', 'backlashWave'],
    sprites: 'inuyasha',
    hitbox: { w: 36, h: 112 },
    combo: [
      { anim: 'attack1', dmgMult: 1.0, reach: 110, hitH: 95, active: [0.03, 0.11], kb: 'light' },
      { anim: 'attack2', dmgMult: 1.1, reach: 116, hitH: 120, active: [0.05, 0.14], kb: 'light' },
      { anim: 'attack3', dmgMult: 1.5, reach: 140, hitH: 110, active: [0.07, 0.19], kb: 'launch' },
    ],
    plunge: { dmgMult: 1.5, radius: 160 },
  },
};

export const CHARACTER_IDS = Object.keys(CHARACTERS);
