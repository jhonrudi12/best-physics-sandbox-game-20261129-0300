// The screenshot scenes behind ?shot=cover|collapse|flight|build. Each one builds a real
// scene from the game's own spawn functions, then plays the real physics forward a fixed
// number of steps, so the frame is what a short game really looks like — and the same seed
// always gives the same frame. main.js paints the staged world twice and sets
// window.__shotReady for the screenshot.
import { FIELD, STEP } from './config.js';
import { MODE_BRIDGE, MODE_SANDBOX } from './world.js';
import { buildBall, buildBeam, buildBlock, buildCar, buildPin, buildTnt, makeConstraint } from './physics.js';

const WOOD = { color: '#c98f4a', dark: '#9a6a2e', light: '#e0aa63' };
const STEEL = { color: '#7d8aa0', dark: '#55627a', light: '#a7b4c8' };
const RED = { color: '#e5534b', dark: '#b03028', light: '#ff8a80' };
const BLUE = { color: '#4fc3f7', dark: '#2b7fb8', light: '#9fe0ff' };
const GOLD = { color: '#f2c94c', dark: '#b08d1e', light: '#ffe98a' };

/** Pin two particles together with a stiff rod (an axle, a bridge anchor, a rope hanger).
 *  Anchors never snap: a pinned bridge or ramp must hold while a ball hits it. */
function pinJoint(game, a, b) {
  if (a === b) return null; // already the same particle: the joint is the snap itself
  const joint = makeConstraint(a, b, { kind: 'rod', breakStrain: Infinity, stiffness: 1 });
  game.physics.addConstraint(joint);
  return joint;
}

/** Place a car from the physics builder, with an optional rolling start. */
function placeCar(game, x, y, vx = 0) {
  const car = buildCar(x, y);
  for (const b of car.bodies) game.physics.addBody(b);
  for (const j of car.joints) game.physics.addConstraint(j);
  if (vx !== 0) {
    for (const b of car.bodies) {
      game.physics.wakeBody(b);
      for (const p of b.particles) p.ox = p.x - vx;
    }
  }
  return car;
}

/** Give a body a starting velocity, in px per substep. */
function shove(game, body, vx, vy = 0) {
  game.physics.wakeBody(body);
  for (const p of body.particles) {
    p.ox = p.x - vx;
    p.oy = p.y - vy;
  }
}

function runSteps(game, count) {
  for (let i = 0; i < count; i += 1) game.step(STEP);
}

/** A tower of blocks, straight up so it stands until something hits it. Layers sit 2 px
 *  into each other: blocks placed exactly corner-on-corner share a point, and a point
 *  contact has no direction to push along, so the stack falls apart. */
function buildTower(game, x, baseY, layers) {
  for (let i = 0; i < layers; i += 1) {
    const colors = i % 2 === 0 ? WOOD : STEEL;
    game.physics.addBody(buildBlock(x, baseY - i * 40, 84, 42, colors));
  }
}

// ---- the four scenes ----

function stageCover(game) {
  game.setMode(MODE_BRIDGE);
  game.clearWorld();
  game.state.caption = 'TUMBLEYARD — build it, break it, launch it';
  // One straight plank bridge across the gap, pinned to both ledges.
  const pinL = buildPin(520, 660);
  const pinR = buildPin(760, 660);
  game.physics.addBody(pinL);
  game.physics.addBody(pinR);
  const bridge = game.spawn('beam', 520, 660, 760, 660);
  pinJoint(game, pinL.particles[0], bridge.particles[0]);
  pinJoint(game, bridge.particles[1], pinR.particles[0]);
  // A car rolls across the bridge.
  placeCar(game, 600, 596, 2.0);
  // A tall tower on the left, a gold ball balanced on top.
  buildTower(game, 280, 620, 5);
  game.physics.addBody(buildBall(280, 416, 24, GOLD));
  // A rope swing from a high pin, with a ball on the end.
  const pinHigh = buildPin(1080, 220);
  game.physics.addBody(pinHigh);
  const rope = game.spawn('rope', 1080, 220, 1150, 420);
  pinJoint(game, pinHigh.particles[0], rope.particles[0]);
  const swingBall = buildBall(1150, 430, 24, BLUE);
  game.physics.addBody(swingBall);
  pinJoint(game, rope.particles[rope.particles.length - 1], swingBall.particles[0]);
  // Balls in flight over the yard.
  const fly1 = buildBall(480, 330, 22, RED);
  game.physics.addBody(fly1);
  shove(game, fly1, 2.5, -3);
  const fly2 = buildBall(900, 300, 20, BLUE);
  game.physics.addBody(fly2);
  shove(game, fly2, -2, -2);
  // TNT by the flag, far enough from the bridge that the blast leaves it standing.
  const tnt = buildTnt(1080, 632, 56, 56);
  game.physics.addBody(tnt);
  const wrecker = buildBall(420, 620, 26, RED);
  game.physics.addBody(wrecker);
  shove(game, wrecker, 3, 0);
  game.physics.addBody(buildBall(180, 620, 20, BLUE));
  runSteps(game, 24);
  // The TNT goes off while the car is mid-crossing.
  game.detonate(tnt);
  runSteps(game, 6);
  return { screen: 'play' };
}

function stageCollapse(game) {
  game.setMode(MODE_SANDBOX);
  game.clearWorld();
  game.state.caption = 'One good shove…';
  // A tall tower, and a heavy wrecking ball flying into its middle: the top half
  // has nothing pinning it down, so it comes off in one piece.
  buildTower(game, 700, 620, 8);
  game.physics.addBody(buildBall(700, 240, 22, GOLD));
  const wrecker = buildBall(430, 480, 40, RED);
  game.physics.addBody(wrecker);
  shove(game, wrecker, 10, 0);
  // A plank bridge and a parked car watch from the side.
  game.physics.addBody(buildBeam(120, 640, 300, 640, WOOD));
  game.physics.addBody(buildBlock(180, 596, 84, 42, STEEL));
  placeCar(game, 900, 596, 0);
  runSteps(game, 30);
  return { screen: 'play' };
}

function stageFlight(game) {
  game.setMode(MODE_BRIDGE);
  game.clearWorld();
  game.state.caption = 'Clear the gap!';
  // A launch ramp up the left ledge, pinned at both ends.
  const pinA = buildPin(360, 660);
  const pinB = buildPin(520, 548);
  game.physics.addBody(pinA);
  game.physics.addBody(pinB);
  const ramp = game.spawn('beam', 360, 660, 520, 548);
  pinJoint(game, pinA.particles[0], ramp.particles[0]);
  pinJoint(game, pinB.particles[0], ramp.particles[1]);
  // The gold ball rockets up the ramp and over the gap.
  const ball = buildBall(400, 590, 26, GOLD);
  game.physics.addBody(ball);
  shove(game, ball, 7.5, 0);
  // A tower and a parked car frame the scene. The car sits clear of the tower:
  // its right wheel must not overlap the tower's left face, or the tower's
  // solid sides shove the car back toward the pit.
  buildTower(game, 1020, 620, 4);
  placeCar(game, 820, 596, 0);
  game.physics.addBody(buildBall(150, 620, 22, BLUE));
  runSteps(game, 36);
  return { screen: 'play' };
}

function stageBuild(game) {
  game.setMode(MODE_SANDBOX);
  game.clearWorld();
  game.state.caption = 'Build it your way — beams, ropes, wheels, TNT';
  // A rope hanging from a high pin.
  const pin = buildPin(760, 300);
  game.physics.addBody(pin);
  const rope = game.spawn('rope', 760, 300, 760, 470);
  pinJoint(game, pin.particles[0], rope.particles[0]);
  // A half-finished bridge: beams and blocks mid-construction.
  const beam1 = game.spawn('beam', 420, 640, 600, 640);
  const beam2 = game.spawn('beam', 600, 640, 760, 612);
  game.physics.addBody(buildBlock(480, 596, 84, 42, STEEL));
  game.physics.addBody(buildBlock(660, 578, 84, 42, WOOD));
  buildTower(game, 220, 620, 3);
  placeCar(game, 900, 596, 0);
  game.physics.addBody(buildTnt(1080, 632, 56, 56));
  game.physics.addBody(buildBall(1040, 600, 22, BLUE));
  runSteps(game, 50);
  // The player's next beam, mid-drag, so the shot shows the tool in use.
  return {
    screen: 'play',
    ghost: { tool: 'beam', drag: { x: 760, y: 612 }, mouse: { x: 940, y: 560 } },
  };
}

/**
 * Set `game` to the named scene and return the screen to draw, plus an optional tool ghost
 * (a drag in progress) for the renderer to show.
 */
export function stageShot(name, game) {
  if (name === 'collapse') return stageCollapse(game);
  if (name === 'flight') return stageFlight(game);
  if (name === 'build') return stageBuild(game);
  return stageCover(game);
}
