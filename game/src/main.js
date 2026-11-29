// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game runs in free play, or in one of three challenges picked in the toolbar.
// ?shot=cover|collapse|flight|build (with &seed=N) stages that scene instead of running
// the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, SAVE_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createGame, EVENT_BREAK, EVENT_HARD, EVENT_THUD, EVENT_TNT, EVENT_WIN, MODE_SANDBOX } from './world.js';
import { ACTION_CLEAR, ACTION_LOAD, ACTION_PAUSE, ACTION_RELEASE, ACTION_SAVE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_PAUSED, SCREEN_PLAY } from './renderer.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const partsEl = document.getElementById('parts');
const scoreEl = document.getElementById('score');
const modeEl = document.getElementById('mode');
const messageEl = document.getElementById('message');
const game = createGame(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();
const input = createInput(canvas, (x, y) => renderer.toField(x, y));

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function announce(message) {
  status.textContent = message;
  if (messageEl) messageEl.textContent = message;
}

function refreshHud() {
  if (partsEl) partsEl.textContent = `Parts ${game.physics.bodies.length}`;
  if (scoreEl) scoreEl.textContent = `Score ${game.state.score}`;
  if (modeEl) modeEl.textContent = game.state.mode === MODE_SANDBOX ? 'Free Play' : game.state.mode;
  if (messageEl && game.state.challengeMessage) messageEl.textContent = game.state.challengeMessage;
}

/** Wire the toolbar buttons and sliders to the game. */
function bindToolbar() {
  const tools = document.querySelectorAll('[data-tool]');
  for (const button of tools) {
    button.addEventListener('click', () => {
      input.setTool(button.dataset.tool);
      for (const other of tools) other.classList.toggle('active', other === button);
      audio.unlock();
      audio.click();
      announce(`${button.textContent.trim()} tool — click to place, drag for beams, ropes and springs.`);
    });
  }
  const modeSelect = document.getElementById('mode-select');
  if (modeSelect) {
    modeSelect.addEventListener('change', () => {
      game.setMode(modeSelect.value);
      refreshHud();
      announce(`Mode: ${modeSelect.options[modeSelect.selectedIndex].text}.`);
    });
  }
  const gravity = document.getElementById('gravity');
  if (gravity) {
    gravity.addEventListener('input', () => {
      game.state.gravityScale = Number(gravity.value);
      document.getElementById('gravity-value').textContent = `${Number(gravity.value).toFixed(1)}×`;
    });
  }
  const wind = document.getElementById('wind');
  if (wind) {
    wind.addEventListener('input', () => {
      game.state.wind = Number(wind.value);
      document.getElementById('wind-value').textContent = `${Number(wind.value) > 0 ? '+' : ''}${wind.value}`;
    });
  }
  const pauseButton = document.getElementById('pause-btn');
  if (pauseButton) pauseButton.addEventListener('click', () => { input.state.actions |= ACTION_PAUSE; });
  const releaseButton = document.getElementById('release-btn');
  if (releaseButton) {
    releaseButton.addEventListener('click', () => {
      if (game.releaseBall()) announce('The ball is rolling!');
      else game.startChallenge();
    });
  }
  const clearButton = document.getElementById('clear-btn');
  if (clearButton) clearButton.addEventListener('click', () => { input.state.actions |= ACTION_CLEAR; });
  const saveButton = document.getElementById('save-btn');
  if (saveButton) {
    saveButton.addEventListener('click', () => {
      try {
        window.localStorage.setItem(SAVE_KEY, game.serialize());
        announce('Build saved in this browser.');
      } catch {
        announce('Could not save — storage is off in this browser.');
      }
    });
  }
  const loadButton = document.getElementById('load-btn');
  if (loadButton) {
    loadButton.addEventListener('click', () => {
      let json = null;
      try {
        json = window.localStorage.getItem(SAVE_KEY);
      } catch {
        json = null;
      }
      if (json && game.deserialize(json)) {
        refreshHud();
        announce('Saved build loaded.');
      } else announce('No saved build in this browser yet.');
    });
  }
  const soundButton = document.getElementById('sound-btn');
  if (soundButton) {
    soundButton.addEventListener('click', () => {
      audio.setMuted(!audio.isMuted());
      soundButton.textContent = audio.isMuted() ? 'Sound off' : 'Sound on';
    });
  }
}

function runShot(name) {
  document.body.classList.add('shot');
  const staged = stageShot(name, game);
  if (staged.ghost) {
    input.setTool(staged.ghost.tool);
    input.state.drag = staged.ghost.drag;
    input.mouse.field = staged.ghost.mouse;
    input.mouse.inField = true;
    const grabButton = document.querySelector('[data-tool="beam"]');
    if (grabButton) grabButton.classList.add('active');
    const grab = document.querySelector('[data-tool="grab"]');
    if (grab) grab.classList.remove('active');
  }
  refreshHud();
  let painted = 0;
  function paint() {
    renderer.draw(game, SCREEN_PLAY, input, 1.5);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  bindToolbar();
  const best = readBest();
  game.state.best = best;
  let screen = SCREEN_PLAY;
  let accumulator = 0;
  let last = performance.now();
  let time = 0;

  /** The mouse click or drag this frame becomes a spawn, a grab, or an erase. */
  function handleClick() {
    const click = input.takeClick();
    if (!click) return;
    const tool = input.state.tool;
    const { x, y } = click;
    audio.unlock();
    if (tool === 'grab') {
      const p = game.physics.nearestParticle(x, y, 60);
      if (p) {
        const body = game.bodyOf(p);
        if (body) game.physics.wakeBody(body);
        input.state.grabbed = p;
      }
      return;
    }
    if (tool === 'erase') {
      if (game.eraseAt(x, y)) audio.poof();
      return;
    }
    if (tool === 'weld') {
      if (game.weldAt(x, y)) {
        audio.click();
        announce('Welded — those parts are now joined. It snaps under strain.');
      }
      return;
    }
    if (tool === 'tnt') {
      // Clicking TNT that is already there sets it off.
      const lit = game.detonateAt(x, y);
      if (lit) {
        audio.boom();
        announce('Boom!');
        return;
      }
    }
    // Drag tools place on release; click tools place at once.
    if (tool === 'beam' || tool === 'rope' || tool === 'spring') return;
    const body = game.spawn(tool, x, y);
    if (body) audio.poof();
  }

  /** A finished drag places a beam, rope or spring between its ends. */
  function handleDragEnd() {
    const drag = input.state.drag;
    input.state.drag = null;
    input.state.dragReleased = false;
    const tool = input.state.tool;
    if (tool !== 'beam' && tool !== 'rope' && tool !== 'spring') return;
    const f = input.mouse.field;
    if (Math.hypot(f.x - drag.x, f.y - drag.y) < 24) return;
    const body = game.spawn(tool, drag.x, drag.y, f.x, f.y);
    if (body) audio.poof();
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_PAUSE) {
      screen = screen === SCREEN_PLAY ? SCREEN_PAUSED : SCREEN_PLAY;
      announce(screen === SCREEN_PAUSED ? 'Paused. Space to resume.' : 'Playing.');
    }
    if (actions & ACTION_CLEAR) {
      game.setMode(game.state.mode);
      refreshHud();
      announce('Cleared — a fresh yard.');
    }
    if (actions & ACTION_RELEASE) {
      if (game.releaseBall()) announce('The ball is rolling!');
      else game.startChallenge();
    }
    if (actions & ACTION_SAVE) {
      try {
        window.localStorage.setItem(SAVE_KEY, game.serialize());
        announce('Build saved in this browser.');
      } catch {
        announce('Could not save — storage is off in this browser.');
      }
    }
    if (actions & ACTION_LOAD) {
      let json = null;
      try {
        json = window.localStorage.getItem(SAVE_KEY);
      } catch {
        json = null;
      }
      if (json && game.deserialize(json)) {
        refreshHud();
        announce('Saved build loaded.');
      } else announce('No saved build in this browser yet.');
    }
  }

  function step() {
    const result = game.step(STEP);
    if (result.events & EVENT_TNT) audio.boom();
    else if (result.events & EVENT_BREAK) audio.snap();
    else if (result.events & EVENT_HARD) audio.thud(1);
    else if (result.events & EVENT_THUD) audio.thud(Math.min(1, result.loudest / 500));
    if (result.events & EVENT_WIN) {
      audio.win();
      if (game.state.score > game.state.best) {
        game.state.best = game.state.score;
        saveBest(game.state.best);
      }
      announce(game.state.challengeMessage);
    }
    refreshHud();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    time += dt;
    handleActions();
    handleClick();
    // Releasing the mouse ends a drag-to-place.
    if (input.state.dragReleased) handleDragEnd();
    // Holding the mouse drags the grabbed particle toward it, so parts can be flung.
    if (input.state.grabbed) {
      if (!input.mouse.down) input.state.grabbed = null;
      else {
        const p = input.state.grabbed;
        const f = input.mouse.field;
        p.x += (f.x - p.x) * 0.35;
        p.y += (f.y - p.y) * 0.35;
      }
    }
    if (screen === SCREEN_PLAY && game.state.running) {
      accumulator += dt;
      while (accumulator >= STEP) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(game, screen, input, time);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  refreshHud();
  announce('TUMBLEYARD. Pick a tool, build something, then break it. Space pauses, C clears.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
