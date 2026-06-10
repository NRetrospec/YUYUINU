/**
 * main.js — bootstrap: create the game on the canvas, load assets, start.
 */
import { Game } from './engine/game.js';

const canvas = document.getElementById('game');
canvas.focus();

const game = new Game(canvas);
window.game = game;     // exposed for debugging / live tuning
game.start();           // loop runs immediately (shows loading screen)
game.load().catch((err) => {
  console.error(err);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ff5e5e';
  ctx.font = '16px monospace';
  ctx.fillText('ASSET LOAD FAILED — serve the project root over HTTP:', 24, 48);
  ctx.fillText('  npx serve .   (or: python -m http.server)', 24, 76);
  ctx.fillText(String(err), 24, 104);
});
