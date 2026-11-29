// Drawing only: the game state in, pixels out. The 1280x720 playfield is scaled to fit
// the canvas and centred; the sky, hills and ground are painted first, then the challenge
// markers, then every body, then dust, flashes and the tool ghost. Flat shapes with a darker
// edge and a lighter top, so wood, steel and TNT read as materials with weight.
import { FIELD, FLAG, FONT, GAP, PALETTE, PLATFORM, TOWER_LINE_Y } from './config.js';
import { MODE_BRIDGE, MODE_KNOCKDOWN, MODE_TOWER } from './world.js';

export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';

const TOOL_LABEL = {
  grab: 'Grab', block: 'Block', beam: 'Beam', ball: 'Ball', wheel: 'Wheel',
  rope: 'Rope', spring: 'Spring', tnt: 'TNT', pin: 'Pin', weld: 'Weld', erase: 'Erase',
};

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0, width: 0, height: 0 };

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio) || Math.round(window.innerWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio) || Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.width = width;
    view.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  /** Convert a page position on the canvas element to playfield coordinates. */
  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const px = (clientX - rect.left) * ratio;
    const py = (clientY - rect.top) * ratio;
    return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align = 'left', weight = '') {
    const key = `${weight}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight} ${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = 'alphabetic';
    context.fillText(value, x, y);
  }

  function drawSky(time) {
    const grad = context.createLinearGradient(0, 0, 0, FIELD.height);
    grad.addColorStop(0, PALETTE.skyTop);
    grad.addColorStop(1, PALETTE.skyBottom);
    context.fillStyle = grad;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    // Drifting clouds.
    context.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 4; i += 1) {
      const cx = ((i * 340 + time * 12) % 1500) - 110;
      const cy = 60 + i * 36;
      context.beginPath();
      context.ellipse(cx, cy, 52, 16, 0, 0, Math.PI * 2);
      context.ellipse(cx + 34, cy + 6, 36, 12, 0, 0, Math.PI * 2);
      context.fill();
    }
    // Hills.
    context.fillStyle = PALETTE.hillFar;
    context.beginPath();
    context.moveTo(0, FIELD.groundY);
    context.quadraticCurveTo(320, 480, 640, FIELD.groundY);
    context.quadraticCurveTo(980, 520, 1280, FIELD.groundY);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.hillNear;
    context.beginPath();
    context.moveTo(0, FIELD.groundY);
    context.quadraticCurveTo(240, 580, 560, FIELD.groundY);
    context.quadraticCurveTo(900, 600, 1280, FIELD.groundY);
    context.closePath();
    context.fill();
  }

  function drawGround(mode) {
    const g = FIELD.groundY;
    context.fillStyle = PALETTE.groundDirt;
    if (mode === 'bridge') {
      context.fillRect(0, g, GAP.x1, FIELD.height - g);
      context.fillRect(GAP.x2, g, FIELD.width - GAP.x2, FIELD.height - g);
      // The pit is dark: falling in is the end of the run.
      context.fillStyle = PALETTE.pit;
      context.fillRect(GAP.x1, g, GAP.x2 - GAP.x1, FIELD.height - g);
    } else {
      context.fillRect(0, g, FIELD.width, FIELD.height - g);
    }
    // Grass strip along the top of the ground.
    context.fillStyle = PALETTE.groundTop;
    if (mode === 'bridge') {
      context.fillRect(0, g, GAP.x1, 12);
      context.fillRect(GAP.x2, g, FIELD.width - GAP.x2, 12);
    } else {
      context.fillRect(0, g, FIELD.width, 12);
    }
    // Dirt speckles.
    context.fillStyle = PALETTE.groundDark;
    for (let i = 0; i < 40; i += 1) {
      const x = (i * 97) % FIELD.width;
      const y = g + 22 + ((i * 53) % 34);
      if (mode === 'bridge' && x > GAP.x1 && x < GAP.x2) continue;
      context.fillRect(x, y, 5, 3);
    }
  }

  function drawChallengeMarkers(game) {
    const { state } = game;
    if (state.mode === MODE_BRIDGE) {
      // The flag the ball must reach.
      context.strokeStyle = PALETTE.flagPole;
      context.lineWidth = 4;
      context.beginPath();
      context.moveTo(FLAG.x + FLAG.width / 2, FLAG.y);
      context.lineTo(FLAG.x + FLAG.width / 2, FLAG.y - 120);
      context.stroke();
      context.fillStyle = PALETTE.flag;
      context.beginPath();
      context.moveTo(FLAG.x + FLAG.width / 2, FLAG.y - 120);
      context.lineTo(FLAG.x + FLAG.width / 2 + 52, FLAG.y - 102);
      context.lineTo(FLAG.x + FLAG.width / 2, FLAG.y - 84);
      context.closePath();
      context.fill();
      text('FLAG', FLAG.x + FLAG.width / 2, FLAG.y - 132, 18, '#1e7a44', 'center', 'bold ');
      // The gap's warning chevrons.
      context.fillStyle = 'rgba(229,83,75,0.9)';
      for (let i = 0; i < 3; i += 1) {
        const x = GAP.x1 + 20 + i * 66;
        context.beginPath();
        context.moveTo(x, FIELD.groundY + 8);
        context.lineTo(x + 14, FIELD.groundY + 22);
        context.lineTo(x, FIELD.groundY + 36);
        context.lineTo(x + 8, FIELD.groundY + 22);
        context.closePath();
        context.fill();
      }
    }
    if (state.mode === MODE_TOWER) {
      context.strokeStyle = PALETTE.line;
      context.lineWidth = 3;
      context.setLineDash([14, 10]);
      context.beginPath();
      context.moveTo(0, TOWER_LINE_Y);
      context.lineTo(FIELD.width, TOWER_LINE_Y);
      context.stroke();
      context.setLineDash([]);
      text('BUILD ABOVE THIS LINE', FIELD.width / 2, TOWER_LINE_Y - 12, 20, PALETTE.line, 'center', 'bold ');
    }
    if (state.mode === MODE_KNOCKDOWN) {
      context.fillStyle = PALETTE.steelDark;
      context.fillRect(PLATFORM.x1, PLATFORM.y, PLATFORM.x2 - PLATFORM.x1, 14);
      context.fillStyle = PALETTE.steelLight;
      context.fillRect(PLATFORM.x1, PLATFORM.y, PLATFORM.x2 - PLATFORM.x1, 4);
      text('KNOCK THEM OFF', (PLATFORM.x1 + PLATFORM.x2) / 2, PLATFORM.y - 12, 18, '#3a4152', 'center', 'bold ');
    }
  }

  function quad(points) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) context.lineTo(points[i].x, points[i].y);
    context.closePath();
  }

  function drawBody(body) {
    const p = body.particles;
    if (body.kind === 'block' || body.kind === 'crate' || body.kind === 'tnt') {
      // The corners are particles 0, 2, 4, 6; the odd ones are edge midpoints.
      const corners = [p[0], p[2], p[4], p[6]];
      quad(corners);
      context.fillStyle = body.color;
      context.fill();
      context.strokeStyle = body.dark;
      context.lineWidth = 3;
      context.stroke();
      // A lighter top edge and a grain line, so the part reads as a solid.
      context.strokeStyle = body.light;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(corners[0].x, corners[0].y);
      context.lineTo(corners[1].x, corners[1].y);
      context.stroke();
      const cx = (corners[0].x + corners[2].x) / 2;
      const cy = (corners[0].y + corners[2].y) / 2;
      if (body.kind === 'tnt') {
        text('TNT', cx, cy + 7, 20, '#ffffff', 'center', 'bold ');
      } else if (body.kind === 'crate') {
        context.strokeStyle = body.dark;
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(corners[0].x, corners[0].y);
        context.lineTo(corners[2].x, corners[2].y);
        context.moveTo(corners[1].x, corners[1].y);
        context.lineTo(corners[3].x, corners[3].y);
        context.stroke();
      } else {
        // Wood grain across the middle.
        context.strokeStyle = body.dark;
        context.lineWidth = 1.5;
        context.beginPath();
        context.moveTo((corners[0].x + corners[3].x) / 2, (corners[0].y + corners[3].y) / 2);
        context.lineTo((corners[1].x + corners[2].x) / 2, (corners[1].y + corners[2].y) / 2);
        context.stroke();
      }
    } else if (body.kind === 'beam') {
      const a = p[0];
      const b = p[1];
      context.strokeStyle = body.color;
      context.lineWidth = 16;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();
      context.strokeStyle = body.dark;
      context.lineWidth = 16;
      context.globalAlpha = 0.25;
      context.beginPath();
      context.moveTo(a.x, a.y + 4);
      context.lineTo(b.x, b.y + 4);
      context.stroke();
      context.globalAlpha = 1;
      context.fillStyle = body.dark;
      context.beginPath();
      context.arc(a.x, a.y, 5, 0, Math.PI * 2);
      context.arc(b.x, b.y, 5, 0, Math.PI * 2);
      context.fill();
    } else if (body.kind === 'ball') {
      const c = p[0];
      context.fillStyle = body.color;
      context.beginPath();
      context.arc(c.x, c.y, body.radius, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = body.dark;
      context.lineWidth = 3;
      context.stroke();
      // A highlight and a spin marker, so rolling reads at a glance.
      context.fillStyle = 'rgba(255,255,255,0.45)';
      context.beginPath();
      context.arc(c.x - body.radius * 0.3, c.y - body.radius * 0.35, body.radius * 0.28, 0, Math.PI * 2);
      context.fill();
      const sx = Math.cos(body.spinAngle) * body.radius * 0.62;
      const sy = Math.sin(body.spinAngle) * body.radius * 0.62;
      context.fillStyle = body.dark;
      context.beginPath();
      context.arc(c.x + sx, c.y + sy, 4, 0, Math.PI * 2);
      context.fill();
    } else if (body.kind === 'wheel') {
      const hub = p[0];
      context.fillStyle = body.color;
      context.beginPath();
      context.arc(hub.x, hub.y, body.radius, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = body.dark;
      context.lineWidth = 3;
      context.stroke();
      // Spokes from the hub to the rim particles.
      context.strokeStyle = body.light;
      context.lineWidth = 4;
      for (let i = 1; i < p.length; i += 1) {
        context.beginPath();
        context.moveTo(hub.x, hub.y);
        context.lineTo(p[i].x, p[i].y);
        context.stroke();
      }
      context.fillStyle = PALETTE.wheelHub;
      context.beginPath();
      context.arc(hub.x, hub.y, 8, 0, Math.PI * 2);
      context.fill();
    } else if (body.kind === 'rope') {
      context.strokeStyle = PALETTE.rope;
      context.lineWidth = 4;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(p[0].x, p[0].y);
      for (let i = 1; i < p.length; i += 1) context.lineTo(p[i].x, p[i].y);
      context.stroke();
      context.fillStyle = PALETTE.rope;
      for (const pt of p) {
        context.beginPath();
        context.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        context.fill();
      }
    } else if (body.kind === 'spring') {
      const a = p[0];
      const b = p[1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      context.strokeStyle = PALETTE.spring;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(a.x, a.y);
      const coils = 7;
      for (let i = 1; i < coils; i += 1) {
        const t = i / coils;
        const off = (i % 2 === 0 ? -1 : 1) * 10;
        context.lineTo(a.x + dx * t + nx * off, a.y + dy * t + ny * off);
      }
      context.lineTo(b.x, b.y);
      context.stroke();
      context.fillStyle = PALETTE.spring;
      for (const pt of p) {
        context.beginPath();
        context.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        context.fill();
      }
    } else if (body.kind === 'pin') {
      const c = p[0];
      context.fillStyle = PALETTE.pin;
      context.beginPath();
      context.arc(c.x, c.y, 8, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = '#ffffff';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(c.x, c.y, 4, 0, Math.PI * 2);
      context.stroke();
    }
  }

  function drawMotes(game) {
    for (const m of game.state.motes) {
      const alpha = Math.max(0, m.life / m.maxLife);
      context.globalAlpha = alpha;
      context.fillStyle = m.color;
      context.beginPath();
      context.arc(m.x, m.y, m.size * (0.5 + alpha * 0.5), 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    for (const f of game.state.flashes) {
      const alpha = Math.max(0, f.life / f.maxLife);
      const grad = context.createRadialGradient(f.x, f.y, 4, f.x, f.y, f.radius * alpha);
      grad.addColorStop(0, 'rgba(255,220,90,0.9)');
      grad.addColorStop(0.5, 'rgba(255,120,50,0.55)');
      grad.addColorStop(1, 'rgba(255,120,50,0)');
      context.fillStyle = grad;
      context.beginPath();
      context.arc(f.x, f.y, f.radius * alpha, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawWelds(game) {
    context.fillStyle = '#ffd94d';
    context.strokeStyle = '#8a6d00';
    context.lineWidth = 2;
    for (const w of game.welds) {
      const x = (w.a.x + w.b.x) / 2;
      const y = (w.a.y + w.b.y) / 2;
      context.beginPath();
      context.arc(x, y, 7, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.strokeStyle = '#8a6d00';
      context.beginPath();
      context.moveTo(x - 4, y);
      context.lineTo(x + 4, y);
      context.moveTo(x, y - 4);
      context.lineTo(x, y + 4);
      context.stroke();
    }
  }

  /** The translucent preview of the part the cursor is about to place. */
  function drawGhost(input) {
    if (!input || !input.mouse.inField) return;
    const tool = input.state.tool;
    if (tool === 'grab' || tool === 'erase') return;
    const { x, y } = input.mouse.field;
    const drag = input.state.drag;
    context.globalAlpha = 0.55;
    if (tool === 'beam' && drag) {
      context.strokeStyle = PALETTE.wood;
      context.lineWidth = 16;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(drag.x, drag.y);
      context.lineTo(x, y);
      context.stroke();
    } else if (tool === 'rope' && drag) {
      context.strokeStyle = PALETTE.rope;
      context.lineWidth = 4;
      context.beginPath();
      context.moveTo(drag.x, drag.y);
      context.lineTo(x, y);
      context.stroke();
    } else if (tool === 'spring' && drag) {
      context.strokeStyle = PALETTE.spring;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(drag.x, drag.y);
      context.lineTo(x, y);
      context.stroke();
    } else if (tool === 'block') {
      context.fillStyle = PALETTE.wood;
      context.fillRect(x - 42, y - 21, 84, 42);
    } else if (tool === 'ball') {
      context.fillStyle = PALETTE.ball;
      context.beginPath();
      context.arc(x, y, 26, 0, Math.PI * 2);
      context.fill();
    } else if (tool === 'wheel') {
      context.fillStyle = PALETTE.wheel;
      context.beginPath();
      context.arc(x, y, 34, 0, Math.PI * 2);
      context.fill();
    } else if (tool === 'tnt') {
      context.fillStyle = PALETTE.tnt;
      context.fillRect(x - 28, y - 28, 56, 56);
      text('TNT', x, y + 7, 18, '#ffffff', 'center', 'bold ');
    } else if (tool === 'pin' || tool === 'weld') {
      context.fillStyle = PALETTE.pin;
      context.beginPath();
      context.arc(x, y, 8, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  function drawGrabLine(input) {
    if (!input || !input.state.grabbed) return;
    const { x, y } = input.mouse.field;
    context.strokeStyle = 'rgba(255,255,255,0.8)';
    context.lineWidth = 2;
    context.setLineDash([6, 6]);
    context.beginPath();
    context.moveTo(input.state.grabbed.x, input.state.grabbed.y);
    context.lineTo(x, y);
    context.stroke();
    context.setLineDash([]);
  }

  function drawCaption(game, screen) {
    const { state } = game;
    // The challenge banner, and the pause veil.
    if (state.caption) {
      text(state.caption, FIELD.width / 2, 44, 26, '#20242e', 'center', 'bold ');
    }
    if (screen === SCREEN_PAUSED) {
      context.fillStyle = 'rgba(20,24,32,0.45)';
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      text('PAUSED', FIELD.width / 2, FIELD.height / 2 - 8, 56, PALETTE.text, 'center', 'bold ');
      text('Space to resume', FIELD.width / 2, FIELD.height / 2 + 34, 22, PALETTE.muted, 'center');
    }
    if (state.challenge === 'won') {
      context.fillStyle = 'rgba(32,36,46,0.85)';
      const w = 560;
      const h = 92;
      const x = (FIELD.width - w) / 2;
      const y = 120;
      context.fillRect(x, y, w, h);
      context.strokeStyle = PALETTE.accent;
      context.lineWidth = 3;
      context.strokeRect(x, y, w, h);
      text('CHALLENGE COMPLETE!', FIELD.width / 2, y + 40, 30, PALETTE.accent, 'center', 'bold ');
      text(`Score ${state.score}  ·  ${state.partsUsed} parts used`, FIELD.width / 2, y + 72, 20, PALETTE.text, 'center');
    }
  }

  /** Paint one frame. `input` is optional: the ghost and grab line need it. */
  function draw(game, screen, input, time) {
    resize();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#20242e';
    context.fillRect(0, 0, view.width, view.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawSky(time);
    drawGround(game.state.mode);
    drawChallengeMarkers(game);
    for (const body of game.physics.bodies) drawBody(body);
    drawWelds(game);
    drawMotes(game);
    drawGhost(input);
    drawGrabLine(input);
    drawCaption(game, screen);
    context.setTransform(1, 0, 0, 1, 0, 0);
  }

  return { draw, resize, toField, TOOL_LABEL };
}
