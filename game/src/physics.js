// TUMBLEYARD's physics: a hand-written verlet engine. Every part is a set of point masses
// (particles) held together by distance constraints; blocks are four corners plus two
// diagonals, beams are two ends, wheels are a hub plus a rim, ropes are a chain. Collisions
// are particle-vs-particle and particle-vs-ground-segment, solved together with the
// constraints by relaxation, so stacking, rolling, swinging and breaking all fall out of the
// same few rules. Nothing here allocates after the world is built, and step() is fully
// deterministic: the same inputs give the same motion, which is what the screenshot scenes
// rely on.

import { BREAK, FIELD, GRAVITY, SOLVER } from './config.js';

let nextBodyId = 1;
let nextParticleId = 1;

export const EVENT_THUD = 1;
export const EVENT_HARD = 2;
export const EVENT_BREAK = 4;
export const EVENT_TNT = 8;

/** One point mass. `ox, oy` is where it was last step: velocity is (x-ox, y-oy). */
export function makeParticle(x, y, opts = {}) {
  return {
    id: nextParticleId++,
    x, y, ox: x, oy: y,
    invMass: opts.pinned ? 0 : 1 / (opts.mass ?? 1),
    r: opts.r ?? 4,
    pinned: !!opts.pinned,
    friction: opts.friction ?? 0.35,
    restitution: opts.restitution ?? 0.15,
    /** Tangential velocity kept per substep while in contact: 0.997 rolls, 0.99 slides. */
    roll: opts.roll ?? 0.99,
    body: null,
    /** How many bodies share this particle (a joint two beams meet at counts twice). */
    refs: 0,
    /** An end particle of a beam, rope or spring: a joint another part can snap to. */
    joint: false,
    /** Asleep: at rest long enough that the solver leaves it alone until something hits it. */
    sleeping: false,
    /** Where the particle was at the start of the current step (for the sleep check). */
    sx: x, sy: y,
    /** Substep a box face last pushed this particle in (one push per substep). */
    _bs: -1,
    /** Which box pushed it that substep. */
    _bsBox: -1,
    _fs: -1,
  };
}

/** A distance rule between two particles. `kind` decides how it behaves under strain. */
export function makeConstraint(a, b, opts = {}) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return {
    a, b,
    rest: opts.rest ?? Math.hypot(dx, dy),
    stiffness: opts.stiffness ?? 1,
    kind: opts.kind ?? 'rod',
    breakStrain: opts.breakStrain ?? Infinity,
    springK: opts.springK ?? 0.12,
    broken: false,
  };
}

/** A body is a named group of particles and constraints, drawn as one part. */
export function makeBody(kind, particles, constraints, opts = {}) {
  return {
    id: nextBodyId++,
    kind,
    particles,
    constraints,
    color: opts.color ?? '#888888',
    dark: opts.dark ?? '#555555',
    light: opts.light ?? '#aaaaaa',
    label: opts.label ?? '',
    explosive: !!opts.explosive,
    /** Its four edges are solid surfaces other parts rest on (built as segment colliders). */
    hasEdges: !!opts.hasEdges,
    score: opts.score ?? 0,
    spin: 0,
    spinAngle: opts.spinAngle ?? 0,
    radius: opts.radius ?? 0,
    length: opts.length ?? 0,
    width: opts.width ?? 0,
    height: opts.height ?? 0,
    dead: false,
  };
}

// ---- body builders: each one makes a part the player can place ----

/** A rigid box: four corners plus an edge midpoint on each side, so the top and bottom
 *  edges meet the world along three points, not one — a stack of corner-only boxes walks
 *  itself apart, a stack of these stays put. Twelve constraints hold it rigid. */
export function buildBlock(x, y, w, h, opts = {}) {
  const hw = w / 2;
  const hh = h / 2;
  const mass = (opts.mass ?? (w * h) / 1600) / 8;
  const p = [
    makeParticle(x - hw, y - hh, { mass, r: 5, roll: 0.8 }),
    makeParticle(x, y - hh, { mass, r: 5, roll: 0.8 }),
    makeParticle(x + hw, y - hh, { mass, r: 5, roll: 0.8 }),
    makeParticle(x + hw, y, { mass, r: 5, roll: 0.8 }),
    makeParticle(x + hw, y + hh, { mass, r: 5, roll: 0.8 }),
    makeParticle(x, y + hh, { mass, r: 5, roll: 0.8 }),
    makeParticle(x - hw, y + hh, { mass, r: 5, roll: 0.8 }),
    makeParticle(x - hw, y, { mass, r: 5, roll: 0.8 }),
  ];
  const c = [
    makeConstraint(p[0], p[1]),
    makeConstraint(p[1], p[2]),
    makeConstraint(p[2], p[3]),
    makeConstraint(p[3], p[4]),
    makeConstraint(p[4], p[5]),
    makeConstraint(p[5], p[6]),
    makeConstraint(p[6], p[7]),
    makeConstraint(p[7], p[0]),
    makeConstraint(p[0], p[4]),
    makeConstraint(p[2], p[6]),
    makeConstraint(p[1], p[5]),
    makeConstraint(p[3], p[7]),
  ];
  return makeBody('block', p, c, { ...opts, width: w, height: h, hasEdges: true });
}

/** A plank between two points: two end particles, one stiff rod. */
export function buildBeam(x1, y1, x2, y2, opts = {}) {
  const mass = opts.mass ?? 2.2;
  const p = [makeParticle(x1, y1, { mass, r: 5 }), makeParticle(x2, y2, { mass, r: 5 })];
  p[0].joint = true;
  p[1].joint = true;
  const c = [makeConstraint(p[0], p[1], { breakStrain: BREAK.rod })];
  const length = Math.hypot(x2 - x1, y2 - y1);
  return makeBody('beam', p, c, { ...opts, length });
}

/** A solid ball: one particle with a radius, spinning as it rolls. */
export function buildBall(x, y, r, opts = {}) {
  const p = [makeParticle(x, y, { mass: opts.mass ?? (r * r) / 500, r, friction: 0.25, restitution: 0.35, roll: 0.997 })];
  return makeBody('ball', p, [], { ...opts, radius: r });
}

/** A rolling wheel: a hub particle and four rim particles, ringed by rods. */
export function buildWheel(x, y, R, opts = {}) {
  const rimR = 5;
  const hub = makeParticle(x, y, { mass: 1.2, r: 6, roll: 0.997 });
  const rim = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    rim.push(makeParticle(x + Math.cos(a) * (R - rimR), y + Math.sin(a) * (R - rimR), { mass: 0.9, r: rimR, friction: 0.5, restitution: 0.2, roll: 0.997 }));
  }
  const c = [];
  for (let i = 0; i < 4; i += 1) {
    c.push(makeConstraint(hub, rim[i]));
    c.push(makeConstraint(rim[i], rim[(i + 1) % 4]));
  }
  c.push(makeConstraint(rim[0], rim[2]));
  c.push(makeConstraint(rim[1], rim[3]));
  return makeBody('wheel', [hub, ...rim], c, { ...opts, radius: R });
}

/** A rope: a chain of light particles. Snaps when stretched past its limit. */
export function buildRope(x1, y1, x2, y2, segments, opts = {}) {
  const p = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    p.push(makeParticle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, { mass: 0.35, r: 3 }));
  }
  p[0].joint = true;
  p[p.length - 1].joint = true;
  const c = [];
  for (let i = 0; i < segments; i += 1) {
    c.push(makeConstraint(p[i], p[i + 1], { kind: 'rope', breakStrain: BREAK.rope, stiffness: 0.9 }));
  }
  return makeBody('rope', p, c, { ...opts, length: Math.hypot(x2 - x1, y2 - y1) });
}

/** A spring: two ends that pull toward their rest length, softly. */
export function buildSpring(x1, y1, x2, y2, opts = {}) {
  const p = [makeParticle(x1, y1, { mass: 0.6, r: 4 }), makeParticle(x2, y2, { mass: 0.6, r: 4 })];
  p[0].joint = true;
  p[1].joint = true;
  const c = [makeConstraint(p[0], p[1], { kind: 'spring', breakStrain: BREAK.spring, springK: 0.16 })];
  return makeBody('spring', p, c, { ...opts, length: Math.hypot(x2 - x1, y2 - y1) });
}

/** A pinned anchor: one particle that never moves, for ropes and springs to hang from. */
export function buildPin(x, y, opts = {}) {
  const p = [makeParticle(x, y, { pinned: true, r: 6 })];
  p[0].joint = true;
  return makeBody('pin', p, [], { ...opts });
}

/** TNT: a block that detonates on a hard hit or a click. */
export function buildTnt(x, y, w, h, opts = {}) {
  const body = buildBlock(x, y, w, h, { ...opts, color: '#d42b2b', dark: '#8f1414', light: '#ff6b5e' });
  body.kind = 'tnt';
  body.explosive = true;
  body.label = 'TNT';
  return body;
}

/** A little car: a flat chassis box on two wheels, each hub triangulated to the chassis
 *  corners so the body rides above the wheels instead of sinking onto them. */
export function buildCar(x, y, opts = {}) {
  const chassis = buildBlock(x + 65, y, 140, 24, { color: '#e5534b', dark: '#b03028', light: '#ff8a80' });
  const w1 = buildWheel(x + 22, y + 34, 30);
  const w2 = buildWheel(x + 108, y + 34, 30);
  const joints = [
    makeConstraint(chassis.particles[3], w1.particles[0], { kind: 'rod', breakStrain: BREAK.rod }),
    makeConstraint(chassis.particles[2], w1.particles[0], { kind: 'rod', breakStrain: BREAK.rod }),
    makeConstraint(chassis.particles[3], w2.particles[0], { kind: 'rod', breakStrain: BREAK.rod }),
    makeConstraint(chassis.particles[2], w2.particles[0], { kind: 'rod', breakStrain: BREAK.rod }),
  ];
  return { bodies: [chassis, w1, w2], joints };
}

// ---- the world: particles, constraints, ground, and one fixed step ----

export function createPhysics() {
  const particles = [];
  const constraints = [];
  const bodies = [];
  /** Ground segments: {x1,y1,x2,y2,friction}. The floor, the walls and the pit edges. */
  let ground = [];
  /** Events this step produced, as a bitmask plus the loudest impact spots. */
  const impacts = [];
  /** Beam capsules rebuilt every substep, so balls can roll on planks and ramps. */
  const beamColliders = [];
  /** Bodies joined by a constraint (a car's wheels to its chassis, a welded pair):
   * a box never shoves a part it is bolted to, or the axle would snap. */
  const joinedPairs = new Set();
  let substepId = 0;

  function setGround(segments) {
    ground = segments;
  }

  function addConstraint(c) {
    constraints.push(c);
    // A constraint between two bodies joins them: remember the pair so a box
    // never shoves a part it is bolted to.
    const ba = c.a.body;
    const bb = c.b.body;
    if (ba && bb && ba !== bb) {
      joinedPairs.add(ba.id < bb.id ? `${ba.id}:${bb.id}` : `${bb.id}:${ba.id}`);
    }
    return c;
  }

  function addBody(body) {
    bodies.push(body);
    for (const p of body.particles) {
      p.body = body;
      p.refs += 1;
      if (p.refs === 1) particles.push(p);
    }
    for (const c of body.constraints) constraints.push(c);
    return body;
  }

  function removeBody(body) {
    body.dead = true;
    wakeAll();
    for (const p of body.particles) {
      p.refs -= 1;
      if (p.refs > 0) continue;
      const i = particles.indexOf(p);
      if (i !== -1) particles.splice(i, 1);
    }
    for (const c of body.constraints) {
      const i = constraints.indexOf(c);
      if (i !== -1) constraints.splice(i, 1);
    }
    for (const key of [...joinedPairs]) {
      if (key.startsWith(`${body.id}:`) || key.endsWith(`:${body.id}`)) joinedPairs.delete(key);
    }
    const i = bodies.indexOf(body);
    if (i !== -1) bodies.splice(i, 1);
  }

  function clear() {
    particles.length = 0;
    constraints.length = 0;
    bodies.length = 0;
  }

  function integrate(dt, gravity, wind) {
    const damp = 0.999;
    const gx = wind;
    const gy = gravity;
    for (const p of particles) {
      if (p.pinned || p.sleeping) continue;
      const vx = (p.x - p.ox) * damp;
      const vy = (p.y - p.oy) * damp;
      p.ox = p.x;
      p.oy = p.y;
      p.x += vx + gx * dt * dt;
      p.y += vy + gy * dt * dt;
    }
  }

  function satisfyConstraints() {
    for (const c of constraints) {
      if (c.broken) continue;
      const { a, b } = c;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.0001;
      const diff = (dist - c.rest) / dist;
      // An asleep particle is a wall for this solve: it does not move.
      const wA = a.sleeping ? 0 : a.invMass;
      const wB = b.sleeping ? 0 : b.invMass;
      const wSum = wA + wB;
      if (wSum === 0) continue;
      const k = c.kind === 'spring' ? c.springK : c.stiffness;
      const move = diff * k;
      const ax = (dx * move * wA) / wSum;
      const ay = (dy * move * wA) / wSum;
      const bx = (dx * move * wB) / wSum;
      const by = (dy * move * wB) / wSum;
      if (!a.pinned && !a.sleeping) { a.x += ax; a.y += ay; }
      if (!b.pinned && !b.sleeping) { b.x -= bx; b.y -= by; }
    }
  }

  /**
   * Push a particle out of a segment (ground, or a beam's capsule). `degenerate` says what
   * to do when the particle sits exactly on the segment: the ground pushes it up (its
   * playable side is above), a beam skips it (that point is a joint, not a collision).
   */
  function collideSegment(p, s, radius, degenerate) {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = s.x1 + dx * t;
    const cy = s.y1 + dy * t;
    let nx = p.x - cx;
    let ny = p.y - cy;
    const minDist = p.r + radius;
    let dist = Math.hypot(nx, ny);
    if (dist >= minDist) return;
    if (dist < 0.0001) {
      if (degenerate === 'skip') return;
      nx = 0;
      ny = -1;
      dist = 1;
    }
    nx /= dist;
    ny /= dist;
    // Push the particle out of the segment.
    p.x = cx + nx * minDist;
    p.y = cy + ny * minDist;
    // An asleep particle never moves and never answers: the ground holds it, it holds the ground.
    if (p.sleeping) return;
    velocityResponse(p, nx, ny, s.friction ?? 0.4);
  }

  /** The velocity half of a contact, shared by segments and box faces: once per
   * substep per particle, so the position pass running six times a substep does not
   * rub all motion away. Cancels the approach (no bounce unless restitution says
   * so) and rubs the slide along the surface. */
  function velocityResponse(p, nx, ny, friction) {
    if (p._fs === substepId) return;
    p._fs = substepId;
    const vx = p.x - p.ox;
    const vy = p.y - p.oy;
    const vn = vx * nx + vy * ny;
    if (vn < 0) {
      const e = p.restitution;
      const tx = -ny;
      const ty = nx;
      // Tangential velocity: rolling keeps its speed, sliding rubs off, a hard hit skids.
      let vt = vx * tx + vy * ty;
      vt *= p.roll;
      if (-vn > 150) {
        const mu = Math.min(0.9, friction + p.friction);
        vt *= 1 - Math.min(0.5, mu * 0.4);
      }
      // New velocity: the rubbed tangential part plus a small bounce off the normal.
      const nvx = vt * tx + (-vn * e) * nx;
      const nvy = vt * ty + (-vn * e) * ny;
      p.ox = p.x - nvx;
      p.oy = p.y - nvy;
      const speed = -vn;
      if (speed > 60) impacts.push({ x: p.x, y: p.y, speed });
    }
  }

  /** A box is a solid slab, not eight points: a particle that touches it meets a
   * face, not a point. Each box is an oriented rectangle built from its corner
   * particles, and a part overlapping it is pushed out along the face the part
   * sits on the far side of. That is what makes a stack stand on its faces
   * instead of sinking point to point — and a part that spawned inside a box is
   * pushed out the face it came through, so overlapping parts never wedge apart.
   * A rigid part (box, ball, wheel, beam) is pushed as one body, by the deepest
   * overlap of any of its particles: pushing a single particle of a rigid box
   * would fight the box's own constraints, which pull it straight back in. A
   * rope or spring is flexible, so only its touching particles move. */
  function collideBoxes() {
    for (const body of bodies) {
      if (!body.hasEdges || body.particles.length < 8) continue;
      const q = body.particles;
      // Frame from corner 0: u runs along the top edge, v down the left edge.
      const ux = q[2].x - q[0].x;
      const uy = q[2].y - q[0].y;
      const vx = q[6].x - q[0].x;
      const vy = q[6].y - q[0].y;
      const w = Math.hypot(ux, uy) || 1;
      const h = Math.hypot(vx, vy) || 1;
      const uxN = ux / w;
      const uyN = uy / w;
      const vxN = vx / h;
      const vyN = vy / h;
      const ccx = (q[0].x + q[4].x) / 2;
      const ccy = (q[0].y + q[4].y) / 2;
      for (const other of bodies) {
        if (other === body) continue;
        // A box never shoves a part it is bolted to (a car's wheels, a weld).
        const pairKey = body.id < other.id ? `${body.id}:${other.id}` : `${other.id}:${body.id}`;
        if (joinedPairs.has(pairKey)) continue;
        // One push per substep per pair: the position pass runs six times, and a
        // part the box's own constraints pull back in would be shoved out again
        // every time, pumping energy into the stack until it flies apart.
        if (other._pushStep === substepId && other._pushBox === body.id) continue;
        // Which face is the other part on the far side of? From the other body's
        // centre, not from where one particle happens to sit: a corner particle
        // of the box above is a hair closer to this box's side face than its top
        // face, and the nearest face would shove it sideways and walk the stack
        // apart; but the box above sits ABOVE this one, so the top face is the
        // contact that matters.
        let ocx = 0;
        let ocy = 0;
        for (const op of other.particles) { ocx += op.x; ocy += op.y; }
        ocx /= other.particles.length;
        ocy /= other.particles.length;
        const dcx = ocx - ccx;
        const dcy = ocy - ccy;
        const dLen = Math.hypot(dcx, dcy) || 1;
        const nxL = -uxN;
        const nyL = -uyN;
        const nxR = uxN;
        const nyR = uyN;
        const nxT = -vxN;
        const nyT = -vyN;
        const nxB = vxN;
        const nyB = vyN;
        const dotL = (nxL * dcx + nyL * dcy) / dLen;
        const dotR = (nxR * dcx + nyR * dcy) / dLen;
        const dotT = (nxT * dcx + nyT * dcy) / dLen;
        const dotB = (nxB * dcx + nyB * dcy) / dLen;
        let nx = nxT;
        let ny = nyT;
        let face = 'T';
        if (dotL >= dotR && dotL >= dotT && dotL >= dotB) { nx = nxL; ny = nyL; face = 'L'; }
        else if (dotR >= dotT && dotR >= dotB) { nx = nxR; ny = nyR; face = 'R'; }
        else if (dotB > dotT) { nx = nxB; ny = nyB; face = 'B'; }
        // How far each particle's circle reaches past the chosen face (only
        // counting particles whose circle overlaps the slab at all).
        let maxPen = 0;
        let fast = false;
        const rigid = other.kind === 'block' || other.kind === 'ball' || other.kind === 'wheel' || other.kind === 'beam';
        for (const p of other.particles) {
          if (p.pinned || p.sleeping) continue;
          const rx = p.x - q[0].x;
          const ry = p.y - q[0].y;
          const a = rx * uxN + ry * uyN; // along the top edge
          const b = rx * vxN + ry * vyN; // down the left edge
          const r = p.r;
          const penL = a + r;
          const penR = w + r - a;
          const penT = b + r;
          const penB = h + r - b;
          if (penL <= 0 || penR <= 0 || penT <= 0 || penB <= 0) continue;
          const pen = face === 'L' ? penL : face === 'R' ? penR : face === 'T' ? penT : penB;
          if (pen > maxPen) maxPen = pen;
          const speed = Math.hypot(p.x - p.ox, p.y - p.oy) * 120;
          if (speed > 120) fast = true;
          // A flexible part moves particle by particle; a rigid one is pushed
          // as a body below, by the deepest overlap found here. One push per
          // substep per box, or the six position passes would pump it apart.
          // The push moves the old position too: in verlet a change to x alone
          // IS a velocity, and a 7px push would launch the part at 840 px/s.
          if (!rigid) {
            if (p._bs === substepId && p._bsBox === body.id) continue;
            p._bs = substepId;
            p._bsBox = body.id;
            p.x += nx * pen;
            p.ox += nx * pen;
            p.y += ny * pen;
            p.oy += ny * pen;
            velocityResponse(p, nx, ny, 0.3);
          }
        }
        // A fast part hitting this box wakes it: a wrecking ball must wake the tower.
        if (fast) wakeBody(body);
        if (rigid && maxPen > 0) {
          other._pushStep = substepId;
          other._pushBox = body.id;
          for (const p of other.particles) {
            if (p.pinned || p.sleeping) continue;
            p.x += nx * maxPen;
            p.ox += nx * maxPen;
            p.y += ny * maxPen;
            p.oy += ny * maxPen;
            velocityResponse(p, nx, ny, 0.3);
          }
        }
      }
    }
  }

  function collideGround() {
    for (const p of particles) {
      if (p.pinned || p.sleeping) continue;
      for (const s of ground) collideSegment(p, s, 0, 'up');
      for (const c of beamColliders) {
        // A beam never collides with its own end particles (a shared joint included).
        if (p === c.p1 || p === c.p2) continue;
        // A fast part hitting a resting beam wakes it.
        if (!p.sleeping) {
          const hitSpeed = Math.hypot(p.x - p.ox, p.y - p.oy) * 120;
          if (hitSpeed > 120) wakeBody(c.body);
        }
        collideSegment(p, c, 9, 'skip');
      }
    }
  }

  function collideParticles() {
    for (let i = 0; i < particles.length; i += 1) {
      const a = particles[i];
      for (let j = i + 1; j < particles.length; j += 1) {
        const b = particles[j];
        // A box meets the world through its edges, not its points: two stacked boxes
        // push point-to-point only 10px apart while their faces are 42px apart, so
        // point contact alone sinks them into each other. The edge colliders above
        // carry every box contact, so point contact skips box parts entirely.
        if ((a.body && a.body.hasEdges) || (b.body && b.body.hasEdges)) continue;
        // An asleep particle is a wall for this solve: it does not move.
        const wA = a.sleeping ? 0 : a.invMass;
        const wB = b.sleeping ? 0 : b.invMass;
        const wSum = wA + wB;
        if (wSum === 0) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        // Below a pixel apart the push direction is noise, not physics: two particles
        // placed on the same spot (two beams sharing an endpoint) would explode.
        if (d2 >= min * min || d2 < 1) continue;
        const dist = Math.sqrt(d2);
        let nx = dx / dist;
        let ny = dy / dist;
        // Flat contacts: when two particles are nearly lined up vertically (a box resting
        // on a box) or horizontally (a ball against a box wall), the push is along that
        // axis alone. A sphere-on-sphere normal tilts with the tiniest offset and the
        // tilt pushes the upper box sideways, so a stack shears itself apart; a flat
        // contact has no sideways push to amplify, and the stack stands.
        if (Math.abs(dx) < 3 && Math.abs(dy) > 1) { nx = 0; ny = Math.sign(dy); }
        else if (Math.abs(dy) < 3 && Math.abs(dx) > 1) { nx = Math.sign(dx); ny = 0; }
        const overlap = min - dist;
        const pushA = (overlap * wA) / wSum;
        const pushB = (overlap * wB) / wSum;
        if (!a.pinned && !a.sleeping) { a.x -= nx * pushA; a.y -= ny * pushA; }
        if (!b.pinned && !b.sleeping) { b.x += nx * pushB; b.y += ny * pushB; }
        // A fast part hitting an asleep one wakes it: a wrecking ball must wake the tower.
        if (a.sleeping !== b.sleeping) {
          const moving = a.sleeping ? b : a;
          const speed = Math.hypot(moving.x - moving.ox, moving.y - moving.oy) * 120;
          if (speed > 120) wakeParticle(a.sleeping ? a : b);
        }
        // A contact that only pushes positions lets a stack sink: the upper box keeps
        // its downward speed and walks sideways off its point contacts. So once per
        // substep a touching pair also trades velocity: the approach along the normal
        // is cancelled (no bounce) and the slide between them is rubbed half away.
        // That is what makes a tower of boxes stand instead of slumping.
        if (a._fs === substepId && b._fs === substepId) continue;
        a._fs = substepId;
        b._fs = substepId;
        const rvx = (a.x - a.ox) - (b.x - b.ox);
        const rvy = (a.y - a.oy) - (b.y - b.oy);
        const vn = rvx * nx + rvy * ny;
        if (vn >= 0) continue;
        // Impulse J = jn*n + jt*t: a gains J*wA, b loses J*wB. A velocity change dv is
        // a change -dv to the old position, since v = x - ox.
        const tx = -ny;
        const ty = nx;
        const vt = rvx * tx + rvy * ty;
        const jn = -vn / wSum;
        const jt = -0.5 * vt / wSum;
        const jx = jn * nx + jt * tx;
        const jy = jn * ny + jt * ty;
        if (!a.pinned && !a.sleeping) {
          a.ox -= jx * wA;
          a.oy -= jy * wA;
        }
        if (!b.pinned && !b.sleeping) {
          b.ox += jx * wB;
          b.oy += jy * wB;
        }
      }
    }
  }

  /** Wake every body that holds `particle` (a shared joint belongs to two). */
  function wakeParticle(p) {
    for (const b of bodies) {
      if (b.particles.includes(p)) wakeBody(b);
    }
  }

  /** Wake one body: its particles move again from where they are. */
  function wakeBody(body) {
    body.restTimer = 0;
    for (const p of body.particles) {
      p.sleeping = false;
      p.ox = p.x;
      p.oy = p.y;
    }
  }

  /** Wake everything: erasing a part must not leave a tower hanging on air. */
  function wakeAll() {
    for (const b of bodies) wakeBody(b);
  }

  /** After a step, any body that barely moved for 20 steps in a row falls asleep.
   * "Barely" is 60 px/s: a stack still settling creeps at 20-50 px/s as its faces
   * find each other, and that creep never quite reaches zero on its own. Freezing
   * it is the point — a settled tower should stand still, not walk itself apart. */
  function sleepUpdate(dt) {
    for (const body of bodies) {
      let maxSpeed = 0;
      for (const p of body.particles) {
        const speed = Math.hypot(p.x - p.sx, p.y - p.sy) / Math.max(0.001, dt);
        if (speed > maxSpeed) maxSpeed = speed;
      }
      if (maxSpeed < 60) {
        body.restTimer = (body.restTimer ?? 0) + 1;
        if (body.restTimer >= 20) {
          for (const p of body.particles) p.sleeping = true;
        }
      } else {
        body.restTimer = 0;
      }
    }
  }

  function checkBreaks() {
    let broke = false;
    for (const c of constraints) {
      if (c.broken || c.breakStrain === Infinity) continue;
      const dx = c.b.x - c.a.x;
      const dy = c.b.y - c.a.y;
      const dist = Math.hypot(dx, dy);
      const strain = Math.abs(dist - c.rest) / c.rest;
      if (strain > c.breakStrain) {
        c.broken = true;
        broke = true;
        // A snapping joint wakes what it held: nothing hangs on a broken rope.
        wakeParticle(c.a);
        wakeParticle(c.b);
        impacts.push({ x: (c.a.x + c.b.x) / 2, y: (c.a.y + c.b.y) / 2, speed: 0, snap: true });
      }
    }
    if (broke) {
      for (let i = constraints.length - 1; i >= 0; i -= 1) {
        if (constraints[i].broken) constraints.splice(i, 1);
      }
    }
    return broke;
  }

  /** Blow a hole in the world: radial kick plus a shockwave that snaps weak joints. */
  function explode(x, y, radius, power) {
    const hits = [];
    for (const p of particles) {
      if (p.pinned) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius || dist < 1) continue;
      if (p.sleeping) wakeParticle(p);
      const fall = 1 - dist / radius;
      const kick = power * fall;
      const nx = dx / dist;
      const ny = dy / dist;
      // Kick the particle away by dragging its old position the other way.
      p.ox -= nx * kick * 0.016;
      p.oy -= ny * kick * 0.016 - 0.35 * kick * 0.016;
      hits.push(p);
    }
    for (const c of constraints) {
      if (c.breakStrain === Infinity) continue;
      const mx = (c.a.x + c.b.x) / 2;
      const my = (c.a.y + c.b.y) / 2;
      if (Math.hypot(mx - x, my - y) < radius * 0.8) c.broken = true;
    }
    for (let i = constraints.length - 1; i >= 0; i -= 1) {
      if (constraints[i].broken) constraints.splice(i, 1);
    }
    return hits;
  }

  function nearestParticle(x, y, maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const p of particles) {
      if (p.pinned) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function bodyAt(x, y) {
    for (let i = bodies.length - 1; i >= 0; i -= 1) {
      const body = bodies[i];
      for (const p of body.particles) {
        if (Math.hypot(p.x - x, p.y - y) < p.r + 10) return body;
      }
    }
    return null;
  }

  /** One fixed step. Returns the event bitmask and the impact spots it made. */
  function step(dt, gravity, wind) {
    impacts.length = 0;
    let events = 0;
    for (const p of particles) {
      p.sx = p.x;
      p.sy = p.y;
    }
    const h = dt / SOLVER.substeps;
    for (let s = 0; s < SOLVER.substeps; s += 1) {
      substepId += 1;
      integrate(h, gravity, wind);
      // Planks are drivable surfaces: rebuild their capsules from the end particles.
      beamColliders.length = 0;
      for (const body of bodies) {
        if (body.kind !== 'beam' || body.particles.length < 2) continue;
        beamColliders.push({
          x1: body.particles[0].x, y1: body.particles[0].y,
          x2: body.particles[1].x, y2: body.particles[1].y,
          friction: 0.3, body,
          p1: body.particles[0], p2: body.particles[1],
        });
      }
      for (let i = 0; i < SOLVER.iterations; i += 1) {
        satisfyConstraints();
        collideGround();
        collideBoxes();
        collideParticles();
      }
    }
    if (checkBreaks()) events |= EVENT_BREAK;
    sleepUpdate(dt);
    let loudest = 0;
    for (const hit of impacts) {
      if (hit.snap) continue;
      if (hit.speed > loudest) loudest = hit.speed;
      if (hit.speed > 120) events |= EVENT_THUD;
      if (hit.speed > 420) events |= EVENT_HARD;
    }
    // Balls and wheels spin as they roll.
    for (const body of bodies) {
      if (body.kind === 'ball' || body.kind === 'wheel') {
        const p = body.particles[0];
        const vx = p.x - p.ox;
        body.spin = vx / Math.max(10, body.radius);
        body.spinAngle += body.spin;
      }
    }
    return { events, impacts: impacts.slice(), loudest };
  }

  return {
    particles, constraints, bodies,
    setGround, addBody, addConstraint, removeBody, clear,
    step, explode, nearestParticle, bodyAt, wakeBody, wakeAll,
  };
}

/** The ground for a given mode: a full floor, or a floor with a gap to bridge. */
export function groundFor(mode) {
  const g = FIELD.groundY;
  const segs = [
    { x1: 0, y1: g, x2: FIELD.width, y2: g, friction: 0.4 },
  ];
  if (mode === 'bridge') {
    // A gap in the floor with a pit below it: anything that falls in is out.
    segs.length = 0;
    segs.push({ x1: 0, y1: g, x2: 520, y2: g, friction: 0.4 });
    segs.push({ x1: 760, y1: g, x2: FIELD.width, y2: g, friction: 0.4 });
    segs.push({ x1: 520, y1: g, x2: 520, y2: FIELD.height, friction: 0.2 });
    segs.push({ x1: 760, y1: g, x2: 760, y2: FIELD.height, friction: 0.2 });
    segs.push({ x1: 520, y1: FIELD.height, x2: 760, y2: FIELD.height, friction: 0.4 });
  }
  // The side walls, so nothing ever leaves the field.
  segs.push({ x1: 0, y1: 0, x2: 0, y2: FIELD.height, friction: 0.2 });
  segs.push({ x1: FIELD.width, y1: 0, x2: FIELD.width, y2: FIELD.height, friction: 0.2 });
  return segs;
}

/** Gravity in px/s^2 at a slider value from 0 to 2. */
export function gravityFor(scale) {
  return GRAVITY * scale;
}
