import {
  boxGeometry,
  loftGeometry,
  mergeGeometries,
  planeGeometry,
  sphereGeometry,
  type BufferGeometry,
} from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Matrix4, Vector3 } from "fourJS/math";
import { createTwoBoneIKSolution, solveTwoBoneIK } from "fourJS/motion";
import { Mesh, Renderable, Texture } from "fourJS/render";
import { Bone, Skeleton, type Group } from "fourJS/scene";

// Each skater faces local +Z. Profiles and joint offsets below are in centimetres.
const joints = [
  ["torso", 0, 100],
  ["head", 0, 159],
  ["left arm", -19, 149],
  ["right arm", 19, 149],
  ["left thigh", -9, 100],
  ["right thigh", 9, 100],
  ["left shin", -9, 57],
  ["right shin", 9, 57],
  ["left skate", -9, 15],
  ["right skate", 9, 15],
] as const;
const axisX = new Vector3(1, 0, 0);
const axisY = new Vector3(0, 1, 0);
const down = new Vector3(0, -1, 0);
const tau = 2 * Math.PI;
const clothes = [
  0xa92831, 0x235566, 0x243551, 0xad6836, 0x285747, 0xd5c5a9, 0x662c49,
  0xb1823a,
];
const wool = [0xf1dfc1, 0xb74339, 0xc08a4d, 0x87a9b9, 0xdba19e];
const faces = [0xc79171, 0x945f43, 0xe2ae91, 0x73412e, 0xae7353];
const ink = 0x171824;

function swatches(i: number) {
  const scarf = wool[i % wool.length];
  return {
    coat: clothes[i % clothes.length],
    scarf,
    face: faces[i % faces.length],
    hat: i % 3 ? scarf : ink,
    hair: i % 4 ? 0x39271f : 0x916341,
    jeans: i % 2 ? 0x232b3e : 0x343342,
    boot: i % 3 ? ink : 0xc1b9ad,
    blade: 0xafb7bd,
    trim: 0xd3ba8f,
    seam: ink,
  };
}
const fabrics = Object.keys(swatches(0));
type Fabric = keyof ReturnType<typeof swatches>;

function outfit(i: number) {
  const palette = Object.values(swatches(i));
  const data = new Uint8Array(
    palette.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255, 255]),
  );
  return new LitMaterial({
    map: new Texture({
      width: palette.length,
      height: 1,
      data,
      filter: "nearest",
    }),
  });
}

// Joint weights keep all the clothes in one draw. UVs select the garment's texel.
function figure(style: number) {
  const parts: BufferGeometry[] = [];
  function add(
    j: number,
    fabric: Fabric,
    g: BufferGeometry,
    x = 0,
    y = 0,
    z = 0,
  ) {
    const indices = new Uint16Array(g.vertexCount * 4);
    const weights = new Float32Array(indices.length);
    const u = (fabrics.indexOf(fabric) + 0.5) / fabrics.length;
    for (let i = 0; i < g.vertexCount; i++) {
      g.positions[3 * i] += (joints[j][1] + x) / 100;
      g.positions[3 * i + 1] += (joints[j][2] + y) / 100;
      g.positions[3 * i + 2] += z / 100;
      indices[4 * i] = j;
      weights[4 * i] = 1;
      // Blend the coat hem with the nearest thigh so the knee can bend underneath.
      if (j === 0 && g.positions[3 * i + 1] < 1.08) {
        const blend = Math.min(1, (1.08 - g.positions[3 * i + 1]) * 6.25);
        const left = Math.min(1, Math.max(0, 0.5 - g.positions[i * 3] * 8));
        indices[4 * i + 1] = 4;
        indices[4 * i + 2] = 5;
        weights[4 * i] = 1 - blend;
        weights[4 * i + 1] = blend * left;
        weights[4 * i + 2] = blend * (1 - left);
      }
      g.uvs![2 * i] = u;
    }
    g.joints = indices;
    g.weights = weights;
    parts.push(g);
  }
  function strip(
    j: number,
    f: Fabric,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    add(
      j,
      f,
      boxGeometry({ width: w / 100, height: h / 100, depth: d / 100 }),
      x,
      y,
      z,
    );
  }
  function bead(
    j: number,
    f: Fabric,
    x: number,
    y: number,
    z: number,
    r: number,
  ) {
    add(
      j,
      f,
      sphereGeometry({ radius: r / 100, widthSegments: 7, heightSegments: 5 }),
      x,
      y,
      z,
    );
  }
  // Each row gives elevation, side radius, front radius and optional forward offset.
  function cut(
    j: number,
    f: Fabric,
    rows: [number, number, number, number?][],
    x = 0,
  ) {
    const sides = j < 2 ? 16 : 10;
    const sections = rows.map(([y, a, b, z = 0]) =>
      Array.from({ length: sides }, (_, k) => ({
        x: (a * Math.cos((k * tau) / sides)) / 100,
        y: y / 100,
        z: (z - b * Math.sin((k * tau) / sides)) / 100,
      })),
    );
    add(j, f, loftGeometry(sections, { capStart: true, capEnd: true }), x);
  }
  const hem = style === 1 ? -18 : -8;
  cut(0, "coat", [
    [hem, 21, 14],
    [hem + 4, 22, 15],
    [5, 21, 15],
    [17, 17, 13],
    [30, 19, 14],
    [42, 21, 14],
    [49, 21, 12],
    [54, 14, 10],
    [55, 9, 8],
  ]);
  if (style === 0) {
    for (let n = 0; n < 4; n++) {
      const y = 20 + 7 * n;
      const r = 18 + n;
      cut(0, "coat", [
        [y, r, 14],
        [y + 3, r + 1, 15],
        [y + 6.5, r, 14],
      ]);
    }
  }
  strip(0, "seam", 0, 33, 14.5, 1, 32, 1.2);
  const tail = style === 1 ? 19 : 12;
  cut(
    0,
    "scarf",
    [
      [53 - 2 * tail, 4, 1, 16],
      [39, 4, 1, 16],
      [54, 4, 1, 13],
    ],
    -7,
  );
  strip(0, "trim", -7, 56 - 2 * tail, 16, 7.8, 1.2, 2.1);
  cut(0, "scarf", [
    [51, 14, 13, 1],
    [55, 15, 14],
    [58, 13, 14],
    [61, 14, 13],
    [63, 11, 11],
  ]);
  cut(1, "face", [
    [0, 5, 6],
    [3, 6, 8, 2],
    [7, 8, 9, 2],
    [14, 8, 10, 1],
    [20, 7, 8],
    [23, 4, 5],
  ]);
  bead(1, "face", 0, 9, 10.8, 1.4);
  strip(1, "hair", 0, 6, 10.75, 3.3, 0.45, 0.5);
  cut(1, "hair", [
    [style === 2 ? -1 : 5, 7, 4, -6],
    [14, 9, 7, -4],
    [21, 7, 6, -3],
  ]);
  cut(1, "hat", [
    [13, 9, 11],
    [15, 10, 12],
    [20, 10, 11],
    [24, 8, 9, -1],
    [26, 4, 5, -2],
  ]);
  cut(1, "trim", [
    [14, 10, 12],
    [15.3, 10.3, 12.3],
    [16, 10, 12],
  ]);
  if (style !== 1) bead(1, "hat", 0, 27, -2, 4.5);
  for (const k of [0, 1]) {
    const s = k === 0 ? -1 : 1;
    bead(1, "seam", s * 3.3, 10.8, 10.3, 0.65);
    strip(1, "hair", s * 3.3, 12.5, 10.2, 2.5, 0.45, 0.4);
    bead(1, "face", s * 7.8, 10, 0, 1.85);
    cut(2 + k, "coat", [
      [-56, 5, 5, 14],
      [-53, 6, 6, 13],
      [-33, 7, 7, 2],
      [-27, 6, 7],
      [-15, 7, 8],
      [-4, 8, 9],
      [1, 7, 7],
      [4, 4, 4],
    ]);
    cut(2 + k, "boot", [
      [-69, 2, 3, 20],
      [-65, 4, 6, 18],
      [-60, 5, 6, 17],
      [-56, 4, 4, 14],
      [-54, 5, 5, 14],
    ]);
    bead(2 + k, "boot", -s * 4, -61, 19, 2.3);
    cut(4 + k, "jeans", [
      [-46, 5, 5],
      [-42, 6, 7],
      [-32, 7, 7],
      [-14, 8, 10],
      [-4, 9, 11],
      [3, 8, 9],
    ]);
    cut(6 + k, "jeans", [
      [-39, 6, 6],
      [-30, 5, 5],
      [-16, 6, 8, -1],
      [0, 6, 7],
      [4, 5, 6],
    ]);
    cut(8 + k, "boot", [
      [-10, 5, 14, 6],
      [-6, 6, 15, 6],
      [-3, 6, 13, 5],
      [1, 6, 7],
      [9, 6, 6],
    ]);
    strip(8 + k, "seam", 0, -10, 6, 10, 1.5, 28);
    strip(8 + k, "blade", 0, -14, 6, 1.1, 2, 32);
    for (const z of [-4, 14]) strip(8 + k, "blade", 0, -12, z, 1.2, 4, 3);
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

// A short straight joins the two semicircles of each lane. Distance is in metres.
function glide(mesh: Mesh, distance: number, radius: number) {
  const half = 18 + Math.PI * radius;
  const d = distance % half;
  const side = distance < half ? 1 : -1;
  const turn = Math.max(0, d - 18) / radius;
  mesh.position.set(
    side * (Math.min(d, 18) - 9 + radius * Math.sin(turn)),
    0,
    18 + side * radius * Math.cos(turn),
  );
  mesh.rotation.setFromAxisAngle(axisY, (side * Math.PI) / 2 + turn);
  return Math.min(1, turn * radius, half - d);
}

// All characters use the same joint layout. Only the poses differ.
const inverseBinds = new Float32Array(16 * joints.length);
joints.forEach(([, x, y], i) => {
  new Matrix4()
    .makeTranslation(-x / 100, -y / 100, 0)
    .toArray(inverseBinds, i * 16);
});

function rig(mesh: Mesh, index: number, shadow: Renderable) {
  const bones = joints.map(([name]) => {
    const bone = new Bone();
    bone.name = name;
    return bone;
  });
  const [torso, head, left, right, ...legs] = bones;
  mesh.add(torso, ...legs);
  torso.add(head, left, right);
  head.position.set(0, 0.59, 0);
  left.position.set(-0.19, 0.49, 0);
  right.position.set(0.19, 0.49, 0);
  mesh.skeleton = new Skeleton(bones, inverseBinds);
  const hint = new Vector3();
  const direction = new Vector3();
  const angles = { x: 0, y: 0, z: 0, order: "XYZ" as const };
  const result = createTwoBoneIKSolution();
  return (seconds: number, corner: number) => {
    const cycle = seconds * (2.75 + 0.23 * (index % 5)) + index * 2.4;
    const push = Math.sin(cycle);
    const bank = 0.2 * corner;
    torso.position.set(
      -0.067 * push + 0.07 * corner,
      0.912 + 0.029 * push * push,
      0,
    );
    shadow.position.x = -0.085 * push;
    angles.x = 0.12 + 0.04 * (index % 4) + 0.04 * Math.cos(2 * cycle);
    angles.y = 0.15 * push;
    angles.z = 0.07 * push - bank;
    torso.rotation.setFromEuler(angles);
    angles.x *= -0.8;
    angles.y = 0.25 * Math.sin(0.95 * seconds + index) + bank;
    angles.z *= -0.7;
    head.rotation.setFromEuler(angles);
    for (let k = 0; k < 2; k++) {
      const s = k === 0 ? -1 : 1;
      const reach = Math.max(0, s * push);
      const release = Math.max(0, -s * Math.cos(cycle));
      const thigh = legs[k],
        shin = legs[k + 2],
        skate = legs[k + 4];
      // Lift the trailing foot during recovery. The other blade stays on the ice.
      const lift = reach * (0.064 + 0.12 * release);
      skate.position.set(
        s * (0.092 + 0.215 * reach),
        0.15 + lift,
        0.035 - 0.379 * reach,
      );
      skate.rotation.setFromAxisAngle(axisY, s * 0.33 * reach);
      thigh.position.copy(torso.position);
      thigh.position.x += s * 0.09;
      hint.set(s * 0.18, 0.55, 1);
      const { joint } = solveTwoBoneIK(
        thigh.position,
        skate.position,
        0.43,
        0.42,
        hint,
        result,
      );
      shin.position.copy(joint);
      thigh.rotation.setFromUnitVectors(
        down,
        direction.subVectors(joint, thigh.position).normalize(),
      );
      shin.rotation.setFromUnitVectors(
        down,
        direction.subVectors(skate.position, joint).normalize(),
      );
      angles.x = -s * push * 0.52 + 0.05;
      angles.y = -s * 0.2;
      angles.z = s * (0.23 + (index % 4) * 0.16 + 0.1 * reach);
      bones[2 + k].rotation.setFromEuler(angles);
    }
  };
}

function shadowMaterial() {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5;
    const y = (Math.floor(i / size) + 0.5) / size - 0.5;
    data[i * 4 + 3] = Math.round(111 * Math.exp(-22 * (x * x + y * y)));
  }
  return new UnlitMaterial({
    map: new Texture({ width: size, height: size, data }),
    transparent: true,
    depthWrite: false,
  });
}

/** Move skaters along three concentric lanes at constant speed. Time is in seconds. */
export function buildSkaters(parent: Group) {
  const bodies = [figure(0), figure(1), figure(2)];
  const shade = shadowMaterial();
  const patch = planeGeometry({ width: 1.42, height: 2.2 });
  const riders: Array<(seconds: number) => void> = [];
  for (let lane = 0; lane < 3; lane++) {
    const count = 5 + lane;
    const speed = 2.1 + 0.47 * lane;
    const radius = 2 + 2.05 * lane;
    const length = 36 + tau * radius;
    for (let k = 0; k < count; k++) {
      const i = riders.length;
      const offset =
        (length * (k + 0.28 * lane + 0.14 * Math.sin(i * 17))) / count;
      const mesh = new Mesh(bodies[i % 3], outfit(i));
      mesh.scale.setScalar(i % 5 === 0 ? 0.77 : 0.9 + 0.037 * (i % 6));
      const shadow = new Renderable(patch, shade);
      const stride = rig(mesh, i, shadow);
      shadow.position.set(0, 0.01, -0.09);
      shadow.rotation.setFromAxisAngle(axisX, -Math.PI / 2);
      mesh.add(shadow);
      parent.add(mesh);
      riders.push((seconds) => {
        const distance =
          (((offset + speed * seconds) % length) + length) % length;
        const corner = glide(mesh, distance, radius);
        stride(seconds, corner);
      });
    }
  }
  function update(seconds: number) {
    for (const ride of riders) ride(seconds);
  }
  update(0);
  return update;
}
