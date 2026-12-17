import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { CatmullRomTrajectory } from "fourJS/motion";
import { Group, type Scene } from "fourJS/scene";
import { Model } from "../model.js";

const route = new CatmullRomTrajectory({
  closed: true,
  duration: 1,
  points: [
    [-24, 21, -16],
    [-29, 18, -15],
    [-33, 9, -7],
    [-33, 4, 2],
    [-30, 6, 10],
    [-23, 11, 16],
    [-16, 8, 17.9],
    [-7, 3.6, 17.5],
    [2, 6, 17],
    [9, 4, 17.8],
    [18, 4.7, 18],
    [27, 11, 18.7],
    [30, 12.2, 17.57],
    [31.2, 12.6, 14.65],
    [30, 12.1, 11.73],
    [27, 11, 10.6],
    [16, 5.2, 11.4],
    [7, 8.3, 11.15],
    [-2, 5.4, 11.4],
    [-9, 4.5, 10],
    [-14, 6, 5],
    [-12, 10, -3],
    [-15, 14, -11],
  ].map(([x, y, z]) => new Vector3(x, y, z)),
});

// Integrate travel time along the spline. Energy conservation sets the speed
// at each height. The train uses a single clock and fixed offsets in metres.
const count = 4096;
const arc = new Float64Array(count + 1);
const clock = new Float64Array(count + 1);
function gravitySpeed(y: number) {
  return Math.sqrt(36 + 2 * 9.81 * (21.5 - y));
}
let previous = route.samplePosition(0);
for (let i = 1; i <= count; i++) {
  const point = route.samplePosition(i / count);
  const length = point.distanceTo(previous);
  arc[i] = arc[i - 1] + length;
  clock[i] =
    clock[i - 1] +
    (2 * length) / (gravitySpeed(point.y) + gravitySpeed(previous.y));
  previous = point;
}

export const coasterDuration = clock[count];
const length = arc[count];

function interval(table: Float64Array, value: number) {
  const end = table[count];
  const wrapped = ((value % end) + end) % end;
  let lo = 0,
    hi = count;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (table[mid] <= wrapped) lo = mid;
    else hi = mid;
  }
  return lo + (wrapped - table[lo]) / (table[hi] - table[lo]);
}

function distance(seconds: number) {
  const index = interval(clock, seconds);
  const i = Math.floor(index);
  return arc[i] + (index - i) * (arc[i + 1] - arc[i]);
}

function at(metres: number, out: Vector3) {
  route.samplePosition(interval(arc, metres) / count, out);
}

const vertical = new Vector3(0, 1, 0);
function makeFrame() {
  return {
    position: new Vector3(),
    forward: new Vector3(),
    right: new Vector3(),
    up: new Vector3(),
  };
}
type Frame = ReturnType<typeof makeFrame>;

function sample(metres: number, frame: Frame) {
  const { position, forward, right, up } = frame;
  at(metres, position);
  at(metres + 0.65, forward);
  at(metres - 0.65, up);
  forward.sub(up).normalize();
  right.crossVectors(forward, vertical).normalize();
  // Estimate lateral curvature across a wider chord for smooth bank transitions.
  at(metres + 2.4, up);
  let bend = up.sub(position).dot(right);
  at(metres - 2.4, up);
  bend += up.sub(position).dot(right);
  up.crossVectors(right, forward)
    .addScaledVector(right, 1.28 * Math.tanh(bend * 1.6))
    .normalize();
  right.crossVectors(forward, up);
  return frame;
}

/** Sample the lead car in world space. Positive right points to the rider's right. */
export function coasterFrame(seconds: number) {
  return sample(distance(seconds), makeFrame());
}
const speedSample = new Vector3();
/** Return the speed in metres per second at a given lap time. */
export function coasterSpeed(seconds: number) {
  at(distance(seconds), speedSample);
  return gravitySpeed(speedSample.y);
}

const coral = new LitMaterial({ color: [1, 0.065, 0.055, 1] });
const ivory = new LitMaterial({ color: [1, 0.91, 0.68, 1] });
const teal = new LitMaterial({ color: [0.045, 0.53, 0.54, 1] });
const steel = new LitMaterial({ color: [0.055, 0.093, 0.15, 1] });
const gold = new LitMaterial({ color: [1, 0.55, 0.04, 1] });
const lamp = new UnlitMaterial({ color: [1, 0.88, 0.43, 1] });

function offset(f: Frame, x: number, y: number) {
  return f.position
    .clone()
    .addScaledVector(f.right, x)
    .addScaledVector(f.up, y);
}

function track(scene: Scene) {
  const model = new Model();
  const steps = Math.ceil(length / 3.6) * 6;
  let lastPosts: Vector3[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = sample((length * i) / steps, makeFrame());
    if (i < steps) {
      const next = sample((length * (i + 1)) / steps, makeFrame());
      model.beam(steel, offset(f, 0, -0.38), offset(next, 0, -0.38), 0.16, 6);
      model.beam(teal, offset(f, -0.77, -0.13), offset(f, 0, -0.38), 0.074, 5);
      model.beam(teal, offset(f, 0, -0.38), offset(f, 0.77, -0.13), 0.074, 5);
      for (const side of [-1, 1]) {
        const x = side * 0.57;
        model.beam(coral, offset(f, x, 0), offset(next, x, 0), 0.106, 8);
        if (i % 3 === 0) model.ball(lamp, offset(f, side * 0.79, -0.12), 0.077);
      }
    }
    if (i % 6 !== 0) continue;
    const cap = offset(f, 0, -0.63);
    const across = new Vector3(-f.forward.z, 0, f.forward.x).normalize();
    const posts = [-1, 1].map((side) =>
      cap.clone().addScaledVector(across, side * 0.66),
    );
    // Keep the crosshead beneath both rails, including in steep banked turns.
    for (const post of posts) post.y = Math.min(cap.y, f.position.y - 0.93);
    if (i < steps) {
      model.beam(teal, posts[0], posts[1], 0.16, 6);
      model.beam(
        teal,
        offset(f, 0, -0.34),
        posts[0].clone().lerp(posts[1], 0.5),
        0.16,
        6,
      );
      for (const post of posts) {
        const foot = new Vector3(post.x, 0.15, post.z);
        model.beam(ivory, foot, post, 0.128, 7);
        model.box(teal, foot, 0.54, 0.3, 0.54);
      }
    }
    if (lastPosts.length) {
      const bays = Math.ceil(Math.max(lastPosts[0].y, posts[0].y) / 3);
      for (const side of [0, 1]) {
        const a = lastPosts[side],
          b = posts[side];
        for (let j = 0; j < bays; j++) {
          const left = new Vector3(a.x, (a.y * j) / bays, a.z);
          const right = new Vector3(b.x, (b.y * j) / bays, b.z);
          if (j > 0) model.beam(teal, left, right, 0.072, 5);
          if ((j + side) % 2 === 0) left.y = (a.y * (j + 1)) / bays;
          else right.y = (b.y * (j + 1)) / bays;
          model.beam(ivory, left, right, 0.066, 5);
        }
      }
    }
    lastPosts = posts;
  }
  model.finish(scene);
}

function carriage(scene: Scene, paint: LitMaterial, index: number) {
  const car = new Group();
  scene.add(car);
  const model = new Model();
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  model.box(steel, v(0, 0.22, 0), 1.24, 0.17, 1.46);
  model.box(paint, v(0, 0.39, 0), 1.38, 0.27, 1.5);
  model.box(paint, v(0, 0.63, -0.66), 1.33, 0.43, 0.21);
  model.box(ivory, v(0, 0.76, -0.78), 1.27, 0.08, 0.07);

  const skin = [
    new LitMaterial({ color: [1, 0.62, 0.4, 1] }),
    new LitMaterial({ color: [0.55, 0.27, 0.13, 1] }),
  ];
  for (const side of [-1, 1]) {
    const x = side * 0.314;
    model.box(paint, v(side * 0.649, 0.64, 0), 0.105, 0.35, 1.47);
    model.box(ivory, v(side * 0.707, 0.52, 0), 0.045, 0.095, 1.41);
    model.ball(lamp, v(side * 0.456, 0.62, -0.785), 0.074);
    for (const z of [-0.48, 0.48]) {
      model.beam(
        steel,
        v(0.49 * side, 0.206, z),
        v(0.665 * side, 0.206, z),
        0.123,
        10,
      );
    }
    model.box(steel, v(x, 0.84, 0.47), 0.53, 0.78, 0.16);
    model.box(steel, v(x, 0.61, 0.13), 0.51, 0.14, 0.65);
    // The front left seat belongs to the onboard viewer.
    if (index === 0 && side < 0) continue;
    const face = skin[(index + (side === 1 ? 1 : 0)) % 2];
    model.box(side === 1 ? teal : gold, v(x, 0.932, 0.17), 0.382, 0.5, 0.29);
    model.ball(face, v(x, 1.34, 0.14), 0.188);
    model.ball(steel, v(x, 1.417, 0.19), 0.181);
    for (const shoulder of [-0.14, 0.14]) {
      model.beam(
        face,
        v(x + shoulder, 1.04, 0.09),
        v(x + shoulder, 0.85, -0.245),
        0.061,
        6,
      );
    }
  }
  model.beam(steel, v(-0.655, 0.855, -0.24), v(0.655, 0.855, -0.24), 0.059, 8);
  model.finish(car);
  return car;
}

/** Drive the train and onboard camera from the same periodic distance table. */
export function buildCoaster(scene: Scene) {
  track(scene);
  const cars = [coral, gold, teal, coral, gold, teal].map((paint, index) =>
    carriage(scene, paint, index),
  );
  // A pivoting drawbar joins adjacent frames even through banked curves.
  const bars = cars.slice(1).map(() => {
    const bar = new Group();
    const model = new Model();
    model.box(steel, new Vector3(), 0.16, 0.13, 1);
    model.finish(bar);
    scene.add(bar);
    return bar;
  });
  const rear = new Vector3(),
    nose = new Vector3();
  const f = makeFrame();
  function update(seconds: number) {
    const lead = distance(seconds);
    for (let i = 0; i < cars.length; i++) {
      sample(lead - i * 2.32, f);
      cars[i].position.copy(f.position);
      cars[i].rotation.setFromLookDirection(f.forward, f.up);
      if (i > 0) {
        const bar = bars[i - 1];
        nose
          .copy(f.position)
          .addScaledVector(f.up, 0.4)
          .addScaledVector(f.forward, 0.58);
        bar.position.copy(nose).lerp(rear, 0.5);
        rear.sub(nose);
        bar.scale.z = rear.length();
        bar.rotation.setFromLookDirection(rear, f.up);
      }
      rear
        .copy(f.position)
        .addScaledVector(f.up, 0.4)
        .addScaledVector(f.forward, -0.58);
    }
  }
  update(0);
  return {
    duration: coasterDuration,
    speed: coasterSpeed,
    update,
    ride(seconds: number, eye: Vector3, look: Vector3, up: Vector3) {
      sample(distance(seconds), f);
      eye
        .copy(f.position)
        .addScaledVector(f.right, -0.314)
        .addScaledVector(f.up, 1.39)
        .addScaledVector(f.forward, 0.06);
      look.copy(eye).addScaledVector(f.forward, 4).addScaledVector(f.up, -1.17);
      up.copy(f.up);
    },
  };
}
