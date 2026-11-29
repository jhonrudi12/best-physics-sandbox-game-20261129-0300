// The game itself, on top of the physics: what the player builds, the three challenges,
// the dust and debris, the score, and saving a build. No drawing and no browser in here —
// the renderer reads this state, and main.js feeds it input.
import {
  BLAST, BREAK, FIELD, FLAG, GAP, IMPACT, MAX_BODIES, PLATFORM, TOOL_SIZE, TOWER_HOLD_SECONDS, TOWER_LINE_Y,
} from './config.js';
import {
  EVENT_BREAK, EVENT_HARD, EVENT_THUD, EVENT_TNT,
  buildBall, buildBeam, buildBlock, buildCar, buildPin, buildRope, buildSpring, buildTnt, buildWheel,
  createPhysics, groundFor, makeConstraint,
} from './physics.js';

export const MODE_SANDBOX = 'sandbox';
export const MODE_BRIDGE = 'bridge';
export const MODE_TOWER = 'tower';
export const MODE_KNOCKDOWN = 'knockdown';

export const CHALLENGE_NAMES = {
  [MODE_SANDBOX]: 'Free Play',
  [MODE_BRIDGE]: 'Bridge the Gap',
  [MODE_TOWER]: 'Tower Up',
  [MODE_KNOCKDOWN]: 'Knockdown',
};

/** A puff of dust or a flying shard: position, velocity, life, size, colour. */
function makeMote(x, y, vx, vy, life, size, color) {
  return { x, y, vx, vy, life, maxLife: life, size, color };
}

export function createGame(random) {
  const physics = createPhysics();
  const state = {
    mode: MODE_SANDBOX,
    running: true,
    gravityScale: 1,
    wind: 0,
    timeScale: 1,
    partsUsed: 0,
    score: 0,
    best: 0,
    challenge: 'idle', // idle | ready | running | won
    challengeMessage: '',
    winTimer: 0,
    elapsed: 0,
    motes: [],
    flashes: [],
    caption: '',
  };
  let challengeBall = null;
  let challengeCrates = [];
  let welds = [];
  let tntArmedAt = 0;

  function addMotes(list) {
    for (const m of list) state.motes.push(m);
    if (state.motes.length > 400) state.motes.splice(0, state.motes.length - 400);
  }

  function dustAt(x, y, count, speed, color) {
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const a = random() * Math.PI * 2;
      const s = speed * (0.3 + random() * 0.7);
      list.push(makeMote(x, y, Math.cos(a) * s, Math.sin(a) * s - speed * 0.3, 0.5 + random() * 0.6, 2 + random() * 4, color));
    }
    addMotes(list);
  }

  function explosionAt(x, y) {
    const list = [];
    for (let i = 0; i < 46; i += 1) {
      const a = random() * Math.PI * 2;
      const s = 120 + random() * 520;
      list.push(makeMote(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.5 + random() * 0.9, 3 + random() * 6, i % 3 === 0 ? '#ffd94d' : i % 3 === 1 ? '#ff7a3c' : '#5a5a5a'));
    }
    addMotes(list);
    dustAt(x, y, 18, 90, '#cbb98f');
    state.flashes.push({ x, y, life: 0.22, maxLife: 0.22, radius: BLAST.radius });
  }

  function clearWorld() {
    physics.clear();
    welds = [];
    state.motes.length = 0;
    state.flashes.length = 0;
    state.partsUsed = 0;
    state.score = 0;
    state.winTimer = 0;
    state.challenge = 'idle';
    state.challengeMessage = '';
    challengeBall = null;
    challengeCrates = [];
  }

  function setMode(mode) {
    clearWorld();
    state.mode = mode;
    physics.setGround(groundFor(mode));
    if (mode === MODE_BRIDGE) setupBridge();
    else if (mode === MODE_TOWER) setupTower();
    else if (mode === MODE_KNOCKDOWN) setupKnockdown();
    else setupSandboxDemo();
  }

  // ---- the four starting scenes ----

  function setupSandboxDemo() {
    // A little yard that already shows what the game does: a tower, a bridge, a car.
    const wood = { color: '#c98f4a', dark: '#9a6a2e', light: '#e0aa63' };
    const steel = { color: '#7d8aa0', dark: '#55627a', light: '#a7b4c8' };
    physics.addBody(buildBlock(300, 620, 84, 42, wood));
    physics.addBody(buildBlock(300, 580, 84, 42, wood));
    physics.addBody(buildBlock(300, 540, 84, 42, steel));
    physics.addBody(buildBlock(342, 620, 42, 42, steel));
    physics.addBody(buildBlock(258, 620, 42, 42, steel));
    physics.addBody(buildBall(520, 600, 26, { color: '#e5534b', dark: '#b03028', light: '#ff8a80' }));
    physics.addBody(buildBall(900, 620, 20, { color: '#4fc3f7', dark: '#2b7fb8', light: '#9fe0ff' }));
    // A car: a chassis box on two wheels, parked on the right.
    const car = buildCar(1020, 596);
    for (const b of car.bodies) physics.addBody(b);
    for (const j of car.joints) physics.addConstraint(j);
    state.challengeMessage = 'Free play — pick a tool and build something, then break it.';
  }

  function setupBridge() {
    // A steel ball waits on the left ledge; the player bridges the gap to the flag.
    const steel = { color: '#7d8aa0', dark: '#55627a', light: '#a7b4c8' };
    challengeBall = buildBall(430, FIELD.groundY - 26, 26, { color: '#f2c94c', dark: '#b08d1e', light: '#ffe98a' });
    challengeBall.particles[0].ox = challengeBall.particles[0].x + 0.001;
    physics.addBody(challengeBall);
    physics.addBody(buildBlock(180, 620, 84, 42, steel));
    physics.addBody(buildBlock(180, 580, 84, 42, steel));
    state.challenge = 'ready';
    state.challengeMessage = 'Build a bridge across the gap, then press RELEASE to roll the ball to the flag.';
  }

  function setupTower() {
    state.challenge = 'ready';
    state.challengeMessage = 'Stack parts above the red line and hold them there for 3 seconds.';
  }

  function setupKnockdown() {
    // A pyramid of crates on the platform; knock every one off it.
    const crate = { color: '#e0a458', dark: '#a5763a', light: '#f2c98a' };
    challengeCrates = [];
    const baseY = PLATFORM.y - 32;
    const xs = [1000, 1064, 1128];
    for (const x of xs) {
      const b = buildBlock(x, baseY, 64, 64, crate);
      b.kind = 'crate';
      physics.addBody(b);
      challengeCrates.push(b);
    }
    for (const x of [1032, 1096]) {
      const b = buildBlock(x, baseY - 62, 64, 64, crate);
      b.kind = 'crate';
      physics.addBody(b);
      challengeCrates.push(b);
    }
    const top = buildBlock(1064, baseY - 124, 64, 64, crate);
    top.kind = 'crate';
    physics.addBody(top);
    challengeCrates.push(top);
    physics.addBody(buildBall(300, 600, 26, { color: '#e5534b', dark: '#b03028', light: '#ff8a80' }));
    physics.addBody(buildBall(380, 600, 26, { color: '#4fc3f7', dark: '#2b7fb8', light: '#9fe0ff' }));
    state.challenge = 'ready';
    state.challengeMessage = 'Knock every crate off the platform — fling balls, or use TNT.';
  }

  // ---- building: one spawn per tool ----

  /** Two beams (or ropes, springs) that meet at a point share that joint particle, so
   *  a bridge built plank by plank holds together instead of pushing itself apart. */
  function snapEndpoints(body) {
    if (body.kind !== 'beam' && body.kind !== 'rope' && body.kind !== 'spring') return;
    const ends = [0, body.particles.length - 1];
    for (const i of ends) {
      const p = body.particles[i];
      let best = null;
      let bestD = 14;
      for (const q of physics.particles) {
        if (!q.joint || body.particles.includes(q)) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bestD) { bestD = d; best = q; }
      }
      if (!best) continue;
      body.particles[i] = best;
      for (const c of body.constraints) {
        if (c.a === p) c.a = best;
        if (c.b === p) c.b = best;
        c.rest = Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y);
      }
    }
  }

  function spawn(tool, x, y, x2, y2) {
    if (physics.bodies.length >= MAX_BODIES) return null;
    let body = null;
    const wood = { color: '#c98f4a', dark: '#9a6a2e', light: '#e0aa63' };
    const steel = { color: '#7d8aa0', dark: '#55627a', light: '#a7b4c8' };
    const red = { color: '#e5534b', dark: '#b03028', light: '#ff8a80' };
    const blue = { color: '#4fc3f7', dark: '#2b7fb8', light: '#9fe0ff' };
    if (tool === 'block') body = buildBlock(x, y, TOOL_SIZE.block.w, TOOL_SIZE.block.h, random() < 0.5 ? wood : steel);
    else if (tool === 'beam') body = buildBeam(x, y, x2 ?? x + TOOL_SIZE.beam.length, y2 ?? y, wood);
    else if (tool === 'ball') body = buildBall(x, y, TOOL_SIZE.ball.r, random() < 0.5 ? red : blue);
    else if (tool === 'wheel') body = buildWheel(x, y, TOOL_SIZE.wheel.r, { color: '#2f3542', dark: '#1c2029', light: '#57606f' });
    else if (tool === 'rope') body = buildRope(x, y, x2 ?? x + 160, y2 ?? y, TOOL_SIZE.rope.segments);
    else if (tool === 'spring') body = buildSpring(x, y, x2 ?? x + 140, y2 ?? y);
    else if (tool === 'tnt') body = buildTnt(x, y, TOOL_SIZE.tnt.w, TOOL_SIZE.tnt.h);
    else if (tool === 'pin') body = buildPin(x, y);
    else if (tool === 'crate') body = buildBlock(x, y, TOOL_SIZE.crate.w, TOOL_SIZE.crate.h, { color: '#e0a458', dark: '#a5763a', light: '#f2c98a' });
    if (!body) return null;
    snapEndpoints(body);
    physics.addBody(body);
    state.partsUsed += 1;
    return body;
  }

  function eraseAt(x, y) {
    const body = physics.bodyAt(x, y);
    if (!body) return false;
    if (body === challengeBall) return false;
    // A weld that held this body dies with it, or it would drag a ghost particle.
    for (let i = welds.length - 1; i >= 0; i -= 1) {
      const w = welds[i];
      if (body.particles.includes(w.a) || body.particles.includes(w.b)) {
        const ci = physics.constraints.indexOf(w);
        if (ci !== -1) physics.constraints.splice(ci, 1);
        welds.splice(i, 1);
      }
    }
    physics.removeBody(body);
    dustAt(x, y, 8, 60, '#d8c9a8');
    return true;
  }

  function detonate(body) {
    const cx = body.particles.reduce((s, p) => s + p.x, 0) / body.particles.length;
    const cy = body.particles.reduce((s, p) => s + p.y, 0) / body.particles.length;
    physics.removeBody(body);
    physics.explode(cx, cy, BLAST.radius, BLAST.power);
    explosionAt(cx, cy);
    return { events: EVENT_TNT, x: cx, y: cy };
  }

  function detonateAt(x, y) {
    const body = physics.bodyAt(x, y);
    if (!body || !body.explosive) return null;
    return detonate(body);
  }

  /** Weld the two nearest bodies under the cursor together with a pin joint. */
  function weldAt(x, y) {
    const near = [];
    for (const p of physics.particles) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < 70) near.push({ p, d });
    }
    near.sort((a, b) => a.d - b.d);
    // Find two particles from different bodies and pin them together.
    for (let i = 0; i < near.length; i += 1) {
      for (let j = i + 1; j < near.length; j += 1) {
        const bi = bodyOf(near[i].p);
        const bj = bodyOf(near[j].p);
        if (bi && bj && bi !== bj) {
          const joint = makeConstraint(near[i].p, near[j].p, { kind: 'rod', breakStrain: BREAK.pin, stiffness: 1 });
          physics.addConstraint(joint);
          welds.push(joint);
          return joint;
        }
      }
    }
    return null;
  }

  function bodyOf(particle) {
    for (const b of physics.bodies) if (b.particles.includes(particle)) return b;
    return null;
  }

  // ---- challenges ----

  function releaseBall() {
    if (state.mode !== MODE_BRIDGE || !challengeBall || state.challenge !== 'ready') return false;
    physics.wakeBody(challengeBall);
    const p = challengeBall.particles[0];
    p.ox = p.x - 3.2; // a rolling start toward the gap
    state.challenge = 'running';
    state.challengeMessage = 'The ball is rolling — did your bridge hold?';
    return true;
  }

  function startChallenge() {
    if (state.mode === MODE_SANDBOX) return;
    if (state.challenge === 'ready' || state.challenge === 'won') {
      if (state.mode === MODE_BRIDGE) releaseBall();
      else {
        state.challenge = 'running';
        state.challengeMessage = 'Challenge running — good luck!';
      }
    }
  }

  function checkWin() {
    if (state.challenge !== 'running') return false;
    if (state.mode === MODE_BRIDGE && challengeBall) {
      const p = challengeBall.particles[0];
      if (p.x > FLAG.x && p.x < FLAG.x + FLAG.width && p.y > FLAG.y - 130 && p.y < FIELD.groundY + 4) {
        return winChallenge();
      }
      if (p.y > FIELD.groundY + 20 && p.x > GAP.x1 && p.x < GAP.x2) {
        state.challenge = 'ready';
        state.challengeMessage = 'The ball fell in the pit! Rebuild the bridge and release it again.';
        challengeBall.particles[0].x = 430;
        challengeBall.particles[0].y = FIELD.groundY - 26;
        challengeBall.particles[0].ox = 430;
        challengeBall.particles[0].oy = FIELD.groundY - 26;
      }
    } else if (state.mode === MODE_TOWER) {
      let above = false;
      for (const p of physics.particles) {
        if (p.y < TOWER_LINE_Y && !p.pinned) { above = true; break; }
      }
      if (above) {
        state.winTimer += 1 / 60;
        if (state.winTimer >= TOWER_HOLD_SECONDS) return winChallenge();
      } else state.winTimer = 0;
    } else if (state.mode === MODE_KNOCKDOWN) {
      let onPlatform = false;
      for (const crate of challengeCrates) {
        if (crate.dead) continue;
        for (const p of crate.particles) {
          if (p.x >= PLATFORM.x1 - 10 && p.x <= PLATFORM.x2 + 10 && p.y < PLATFORM.y + 4 && p.y > PLATFORM.y - 140) {
            onPlatform = true;
            break;
          }
        }
        if (onPlatform) break;
      }
      if (!onPlatform && challengeCrates.length > 0) return winChallenge();
    }
    return false;
  }

  function winChallenge() {
    state.challenge = 'won';
    const bonus = Math.max(100, 1200 - 25 * state.partsUsed);
    state.score += bonus;
    state.challengeMessage = `Challenge complete! +${bonus} points — ${state.partsUsed} parts used.`;
    // Confetti over the field.
    const list = [];
    for (let i = 0; i < 90; i += 1) {
      const colors = ['#f2c94c', '#e5534b', '#4fc3f7', '#2ecc71', '#ff8a80'];
      list.push(makeMote(120 + random() * 1040, 80 + random() * 120, (random() - 0.5) * 120, 40 + random() * 120, 1.6 + random(), 3 + random() * 4, colors[i % colors.length]));
    }
    addMotes(list);
    return true;
  }

  // ---- save / load ----

  function serialize() {
    return JSON.stringify({
      mode: state.mode,
      bodies: physics.bodies.filter((b) => b !== challengeBall && !challengeCrates.includes(b)).map((b) => ({
        kind: b.kind,
        cx: Math.round(b.particles.reduce((s, p) => s + p.x, 0) / b.particles.length),
        cy: Math.round(b.particles.reduce((s, p) => s + p.y, 0) / b.particles.length),
        points: b.particles.map((p) => [Math.round(p.x), Math.round(p.y)]),
        width: b.width, height: b.height, radius: b.radius, length: b.length,
      })),
    });
  }

  function deserialize(json) {
    let data;
    try {
      data = JSON.parse(json);
    } catch {
      return false;
    }
    if (!data || !Array.isArray(data.bodies)) return false;
    setMode(data.mode && CHALLENGE_NAMES[data.mode] ? data.mode : MODE_SANDBOX);
    for (const item of data.bodies) {
      const x = item.cx ?? item.points[0]?.[0] ?? 640;
      const y = item.cy ?? item.points[0]?.[1] ?? 300;
      let body = null;
      if (item.kind === 'block') body = buildBlock(x, y, item.width || 84, item.height || 42, { color: '#c98f4a', dark: '#9a6a2e', light: '#e0aa63' });
      else if (item.kind === 'beam' && item.points[1]) body = buildBeam(x, y, item.points[1][0], item.points[1][1], { color: '#c98f4a', dark: '#9a6a2e', light: '#e0aa63' });
      else if (item.kind === 'ball') body = buildBall(x, y, item.radius || 26, { color: '#e5534b', dark: '#b03028', light: '#ff8a80' });
      else if (item.kind === 'wheel') body = buildWheel(x, y, item.radius || 34, { color: '#2f3542', dark: '#1c2029', light: '#57606f' });
      else if (item.kind === 'tnt') body = buildTnt(x, y, item.width || 56, item.height || 56);
      else if (item.kind === 'pin') body = buildPin(x, y);
      else if (item.kind === 'rope' && item.points[1]) body = buildRope(x, y, item.points[item.points.length - 1][0], item.points[item.points.length - 1][1], item.points.length - 1);
      else if (item.kind === 'spring' && item.points[1]) body = buildSpring(x, y, item.points[1][0], item.points[1][1]);
      if (body) {
        physics.addBody(body);
        state.partsUsed += 1;
      }
    }
    return true;
  }

  // ---- one fixed step of the game ----

  function step(dt) {
    state.elapsed += dt;
    const scaled = dt * state.timeScale;
    // Where every TNT particle was before this step: a hard hit is a real speed over the
    // whole step, not the jolt of two parts being placed overlapped.
    const tntBefore = [];
    for (const body of physics.bodies) {
      if (!body.explosive || body.dead) continue;
      tntBefore.push({ body, points: body.particles.map((p) => [p.x, p.y]) });
    }
    const result = physics.step(scaled, 1400 * state.gravityScale, state.wind * 260);
    let events = result.events;
    // TNT goes off on a genuine hard hit: a particle that travelled fast over the step.
    // A fresh TNT gets a short grace: the pop of two parts placed overlapped is not a hit.
    for (const { body, points } of tntBefore) {
      if (body.dead) continue;
      if (body._bornAt === undefined) body._bornAt = state.elapsed;
      if (state.elapsed - body._bornAt < 0.3) continue;
      let hard = false;
      for (let i = 0; i < body.particles.length; i += 1) {
        const p = body.particles[i];
        const [bx, by] = points[i];
        const speed = Math.hypot(p.x - bx, p.y - by) / Math.max(0.001, scaled);
        if (speed > IMPACT.tnt) { hard = true; break; }
      }
      if (hard) {
        const r = detonate(body);
        events |= r.events;
        tntArmedAt = state.elapsed;
      }
    }
    // Dust and sound for the loudest impacts.
    for (const hit of result.impacts) {
      if (hit.snap) {
        dustAt(hit.x, hit.y, 6, 70, '#d8c9a8');
      } else if (hit.speed > IMPACT.hard) {
        dustAt(hit.x, hit.y, 10, 140, '#d8c9a8');
      } else if (hit.speed > IMPACT.thud) {
        dustAt(hit.x, hit.y, 3, 60, '#d8c9a8');
      }
    }
    // Motes drift and fade.
    for (let i = state.motes.length - 1; i >= 0; i -= 1) {
      const m = state.motes[i];
      m.life -= dt;
      if (m.life <= 0) { state.motes.splice(i, 1); continue; }
      m.vy += 300 * dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y > FIELD.groundY) { m.y = FIELD.groundY; m.vy *= -0.3; m.vx *= 0.7; }
    }
    for (let i = state.flashes.length - 1; i >= 0; i -= 1) {
      state.flashes[i].life -= dt;
      if (state.flashes[i].life <= 0) state.flashes.splice(i, 1);
    }
    if (checkWin()) events |= 16; // EVENT_WIN
    return { events, loudest: result.loudest };
  }

  physics.setGround(groundFor(MODE_SANDBOX));
  setupSandboxDemo();

  return {
    state, physics,
    setMode, spawn, eraseAt, detonateAt, detonate, weldAt, bodyOf,
    releaseBall, startChallenge,
    serialize, deserialize,
    step, dustAt, explosionAt, clearWorld,
    get welds() { return welds; },
    get tntArmedAt() { return tntArmedAt; },
  };
}

export { EVENT_THUD, EVENT_HARD, EVENT_BREAK, EVENT_TNT };
export const EVENT_WIN = 16;
