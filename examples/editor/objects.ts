import {
  boxGeometry,
  coneGeometry,
  cylinderGeometry,
  latheGeometry,
  mergeGeometries,
  planeGeometry,
  roundedBoxGeometry,
  sphereGeometry,
  torusGeometry,
  transformGeometry,
  type BufferGeometry,
} from "fourJS/geometry";
import {
  StandardMaterial,
  type StandardMaterialOptions,
} from "fourJS/materials";
import {
  Matrix4,
  Quaternion,
  Vector3,
  parseColor,
  srgbToLinearRGBA,
} from "fourJS/math";
import { Mesh } from "fourJS/render";
import { Group, type Node } from "fourJS/scene";
import type { Item, Vec } from "./types.ts";

/** Decode authored sRGB swatches to the linear factors required by glTF materials. */
export function linearColor(css: string) {
  return srgbToLinearRGBA(parseColor(css), [0, 0, 0, 1]);
}

const quarter = Math.PI / 2;
const front: Vec = [quarter, 0, 0];
const side: Vec = [0, 0, -quarter];
const finishes = {
  Paint: {},
  Ceramic: { baseColor: linearColor("#faf8f3"), roughness: 0.39 },
  Gasket: { baseColor: linearColor("#161726"), roughness: 0.68 },
  Alloy: { baseColor: linearColor("#71738d"), roughness: 0.4, metalness: 0.3 },
  Purple: { baseColor: linearColor("#8054eb"), roughness: 0.42 },
  Amber: {
    baseColor: linearColor("#ff9a18"),
    roughness: 0.38,
    emissive: [0.24, 0.07, 0],
  },
  Lamp: { baseColor: linearColor("#fff2c0"), emissive: [0.65, 0.52, 0.28] },
  Glass: { baseColor: linearColor("#101226"), roughness: 0.21 },
  Lens: { baseColor: linearColor("#744ab5"), roughness: 0.24 },
} satisfies Record<string, StandardMaterialOptions>;
type Finish = keyof typeof finishes;

/** Bake fixed details into a single draw per finish, retaining each assembly's own pivot. */
class Assembly {
  readonly root = new Group();
  private readonly batches = new Map<Finish, BufferGeometry[]>();

  add(
    finish: Finish,
    geometry: BufferGeometry,
    position: Vec = [0, 0, 0],
    rotation: Vec = [0, 0, 0],
  ) {
    const [x, y, z] = rotation;
    const transform = new Matrix4().compose(
      new Vector3(...position),
      new Quaternion().setFromEuler({ x, y, z, order: "XYZ" }),
      new Vector3(1, 1, 1),
    );
    let parts = this.batches.get(finish);
    if (!parts) this.batches.set(finish, (parts = []));
    parts.push(transformGeometry(geometry, transform));
    geometry.dispose();
  }

  box(
    finish: Finish,
    position: Vec,
    [width, height, depth]: Vec,
    radius = 0,
    rotation?: Vec,
  ) {
    this.add(
      finish,
      roundedBoxGeometry({
        width,
        height,
        depth,
        radius,
        segments: radius > 0.08 ? 3 : 1,
      }),
      position,
      rotation,
    );
  }

  disc(
    finish: Finish,
    position: Vec,
    radius: number,
    height: number,
    rotation?: Vec,
  ) {
    this.add(
      finish,
      cylinderGeometry({
        radius,
        height,
        radialSegments: radius > 0.1 ? 32 : 12,
      }),
      position,
      rotation,
    );
  }

  ball(finish: Finish, position: Vec, radius: number) {
    this.add(
      finish,
      sphereGeometry({ radius, widthSegments: 16, heightSegments: 8 }),
      position,
    );
  }

  finish(item: Item): Group {
    for (const [name, parts] of this.batches) {
      const material = new StandardMaterial(
        name === "Paint"
          ? {
              baseColor: linearColor(item.color),
              roughness: item.roughness,
              metalness: item.metalness,
            }
          : finishes[name],
      );
      const mesh = new Mesh(
        parts.length === 1 ? parts[0] : mergeGeometries(parts),
        material,
      );
      mesh.name = name;
      this.root.add(mesh);
      if (parts.length > 1) for (const part of parts) part.dispose();
    }
    return this.root;
  }
}

/** Build an independently disposable group. The viewport owns the editable transform. */
export function buildObject(item: Item): Node {
  const model = new Assembly();
  switch (item.kind) {
    case "Body":
      body(model);
      break;
    case "Cabin":
      cabin(model);
      break;
    case "Wheels":
      wheels(model);
      break;
    case "Antenna":
      antenna(model);
      break;
    case "Box":
      model.add("Paint", boxGeometry());
      break;
    case "Sphere":
      model.add("Paint", sphereGeometry({ radius: 0.6 }));
      break;
    case "Cylinder":
      model.add("Paint", cylinderGeometry({ radius: 0.5, height: 1.2 }));
      break;
    case "Cone":
      model.add("Paint", coneGeometry({ radius: 0.6, height: 1.2 }));
      break;
    case "Torus":
      model.add(
        "Paint",
        torusGeometry({ radius: 0.5, tubeRadius: 0.18 }),
        [0, 0, 0],
        front,
      );
      break;
    case "Plane":
      model.add(
        "Paint",
        planeGeometry({ width: 3, height: 3 }),
        [0, 0, 0],
        [-quarter, 0, 0],
      );
      break;
  }
  return model.finish(item);
}

const signs = [-1, 1];

function wheels(m: Assembly) {
  for (const s of signs)
    for (const z of [-1.12, 1.12]) {
      const x = s * 1.33;
      const contact = new Group();
      contact.name = "Contact";
      contact.position.set(x, -0.69, z);
      m.root.add(contact);

      // A continuous round shoulder behind two offset rows of tire lugs.
      const profile = [
        [0.38, -0.3],
        [0.51, -0.325],
        [0.6, -0.3],
        [0.64, -0.22],
        [0.64, 0.22],
        [0.6, 0.3],
        [0.51, 0.325],
        [0.38, 0.3],
      ];
      m.add(
        "Paint",
        latheGeometry({ points: profile.map(([x, y]) => ({ x, y })) }),
        [x, 0, z],
        side,
      );
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        for (const strip of [0, 1]) {
          const a = angle + (strip * Math.PI) / 16;
          m.box(
            "Paint",
            [x, 0.63 * Math.cos(a), z + 0.63 * Math.sin(a)],
            strip ? [0.22, 0.12, 0.18] : [0.64, 0.106, 0.171],
            0.035,
            [a, 0, 0],
          );
        }
      }
      m.disc("Gasket", [x, 0, z], 0.435, 0.644, side);
      m.disc("Ceramic", [s * 1.63, 0, z], 0.408, 0.07, side);
      m.disc("Gasket", [s * 1.66, 0, z], 0.326, 0.02, side);
      m.disc("Purple", [s * 1.664, 0, z], 0.299, 0.019, side);
      m.disc("Gasket", [s * 1.67, 0, z], 0.19, 0.04, side);
      m.disc("Purple", [s * 1.7, 0, z], 0.165, 0.07, side);
      m.disc("Alloy", [s * 1.74, 0, z], 0.095, 0.02, side);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        m.disc(
          "Alloy",
          [s * 1.68, 0.257 * Math.cos(a), z + 0.257 * Math.sin(a)],
          0.029,
          0.032,
          side,
        );
      }
    }
}

function body(m: Assembly) {
  // Skid plate, bumper, shell and sloped bonnet.
  m.box("Gasket", [0, -0.375, 0], [1.57, 0.5, 2.85], 0.17);
  m.box("Ceramic", [0, -0.34, 0], [1.83, 0.29, 3.18], 0.12);
  m.box("Ceramic", [0, -0.47, 1.38], [1.11, 0.38, 0.48], 0.1, [0.39, 0, 0]);
  m.box("Ceramic", [0, -0.292, 1.68], [1.52, 0.195, 0.25], 0.06);
  m.box("Paint", [0, 0.12, -0.28], [1.84, 0.79, 2.8], 0.21);
  m.box("Paint", [0, 0.01, 1.16], [1.8, 0.69, 1], 0.16, [0.4, 0, 0]);
  m.box("Paint", [0, -0.06, 1.55], [1.8, 0.49, 0.46], 0.14);
  m.box("Paint", [0, 0.345, 1.3], [1.15, 0.064, 0.84], 0.032, [0.4, 0, 0]);
  for (let i = -1; i <= 1; i++) {
    m.box("Gasket", [0, 0.072 + i * 0.079, -1.68], [0.55, 0.039, 0.039], 0.013);
    m.box(
      "Gasket",
      [-0.361 + i * 0.104, 0.514, -1.08],
      [0.047, 0.021, 0.491],
      0.01,
    );
    m.box("Gasket", [0, -0.048 + i * 0.068, 1.78], [0.41, 0.04, 0.032], 0.013);
    m.box(
      "Gasket",
      [i * 0.095, -0.525, 1.625],
      [0.042, 0.122, 0.033],
      0.01,
      [0.39, 0, 0],
    );
  }
  for (const s of signs) {
    m.box(
      "Ceramic",
      [s * 0.066, 0.38, 1.319],
      [0.07, 0.009, 0.24],
      0,
      [0.4, 0.18, 0],
    );
    for (const t of signs) {
      m.disc(
        "Gasket",
        [s * 0.487, 0.381 - t * 0.124, 1.319 + t * 0.292],
        0.037,
        0.013,
        [0.4, 0, 0],
      );
      m.disc(
        "Alloy",
        [s * 0.487, 0.387 - t * 0.124, 1.321 + t * 0.292],
        0.019,
        0.013,
        [0.4, 0, 0],
      );
    }
    m.disc("Alloy", [s * 0.65, -0.295, 1.804], 0.022, 0.021, front);
    m.box("Gasket", [s * 0.521, -0.041, 1.78], [0.342, 0.175, 0.05], 0.025);
    m.box("Amber", [s * 0.521, -0.041, 1.81], [0.29, 0.12, 0.04], 0.02);
    m.box("Lamp", [s * 0.521, -0.041, 1.83], [0.21, 0.064, 0.015], 0.007);
    m.box("Gasket", [s * 0.58, 0.075, -1.68], [0.34, 0.18, 0.05], 0.02);
    m.box("Amber", [s * 0.58, 0.075, -1.71], [0.27, 0.105, 0.04], 0.02);

    // Suspension and curved mudguards.
    for (const z of [-1.12, 1.12]) {
      m.disc("Alloy", [s * 0.88, -0.56, z], 0.095, 0.54, side);
      m.box("Alloy", [s * 0.78, -0.53, z + 0.087], [0.34, 0.11, 0.091], 0.021, [
        0,
        0,
        -s * 0.29,
      ]);
      m.disc("Purple", [s * 0.952, -0.56, z], 0.17, 0.13, side);
      m.add(
        "Paint",
        latheGeometry({
          points: [
            { x: 0.765, y: -0.24 },
            { x: 0.845, y: -0.22 },
            { x: 0.855, y: 0.22 },
            { x: 0.765, y: 0.24 },
            { x: 0.76, y: -0.24 },
          ],
          segments: 16,
          phiStart: Math.PI - 0.82,
          phiLength: 1.64,
        }),
        [s * 1.03, -0.56, z],
        side,
      );
      for (const t of signs) {
        m.box(
          "Paint",
          [s * 1.03, -0.005, z + t * 0.59],
          [0.48, 0.1, 0.09],
          0.028,
          [t * 0.82, 0, 0],
        );
      }
    }
    // Grip rails and towing loops.
    for (const z of [0.55, 0.98])
      m.disc("Alloy", [s * 0.92, 0.337, z], 0.052, 0.307);
    m.box("Ceramic", [s * 0.92, 0.49, 0.765], [0.091, 0.095, 0.52], 0.045);
    m.box(
      "Alloy",
      [s * 0.47, -0.431, 1.756],
      [0.083, 0.39, 0.088],
      0.039,
      [0.3, 0, 0],
    );
    m.box("Alloy", [s * 0.47, -0.6, 1.63], [0.083, 0.088, 0.23], 0.039);

    // Side vents, chevrons and running lights.
    for (let i = 0; i < 4; i++) {
      m.box(
        "Gasket",
        [s * 0.92, 0.145, 0.268 - i * 0.102],
        [0.02, 0.205, 0.048],
        0.009,
      );
    }
    for (let i = 0; i < 3; i++) {
      m.box(
        "Ceramic",
        [s * 0.923, -0.073, -0.116 - i * 0.15],
        [0.012, 0.147, 0.084],
        0,
        [0.45, 0, 0],
      );
    }
    // Raised “04” markings, readable from either side and retained in the GLB.
    const mark = (u: number, v: number, width: number, height: number) => {
      m.box(
        "Ceramic",
        [s * 0.922, 0.159 + v, -0.453 - s * u],
        [0.012, height, width],
      );
    };
    for (const t of signs) {
      mark(-0.091 + t * 0.058, 0, 0.033, 0.168);
      mark(-0.091, t * 0.097, 0.119, 0.033);
    }
    mark(0.147, 0, 0.033, 0.221);
    mark(0.089, -0.013, 0.144, 0.033);
    mark(0.033, 0.053, 0.033, 0.102);
    m.box("Amber", [s * 0.916, 0.32, -0.976], [0.046, 0.099, 0.35], 0.021);
    m.box("Lamp", [s * 0.94, 0.32, -0.976], [0.011, 0.049, 0.276]);
  }
}

function cabin(m: Assembly) {
  m.disc("Gasket", [0, -0.471, 0], 0.53, 0.04);
  m.disc("Ceramic", [0, -0.425, 0], 0.51, 0.08);
  m.disc("Gasket", [0, -0.374, 0], 0.375, 0.15);
  m.box("Amber", [0, -0.427, 0.51], [0.21, 0.059, 0.048], 0.018);
  m.box("Paint", [0, 0, 0], [1.47, 0.676, 1.065], 0.212);
  m.box("Glass", [0, 0, 0.351], [1.274, 0.552, 0.43], 0.19);
  m.box("Alloy", [0, 0, -0.531], [0.74, 0.187, 0.031], 0.015);
  m.box("Gasket", [0, 0, -0.548], [0.636, 0.119, 0.022], 0.011);
  m.box("Amber", [0, 0, -0.561], [0.153, 0.043, 0.017], 0.008);
  m.box("Amber", [0, 0.338, 0.239], [0.064, 0.013, 0.052]);
  m.disc("Gasket", [0, 0.339, -0.053], 0.131, 0.015);
  for (const s of signs) {
    const x = 0.32 * s;
    m.box("Alloy", [s * 0.428, 0.334, -0.036], [0.088, 0.021, 0.232], 0.009);
    m.disc("Gasket", [x, 0, 0.575], 0.188, 0.04, front);
    m.disc("Alloy", [x, 0, 0.596], 0.17, 0.016, front);
    m.disc("Glass", [x, 0, 0.604], 0.154, 0.025, front);
    m.disc("Lens", [x, 0, 0.618], 0.119, 0.012, front);
    m.ball("Glass", [x, 0, 0.597], 0.1);
    m.ball("Ceramic", [x - 0.035, 0.044, 0.676], 0.019);
    for (let i = -1; i <= 1; i++) {
      m.box(
        "Gasket",
        [s * 0.734, 0, -0.015 + i * 0.123],
        [0.029, 0.236, 0.056],
        0.014,
      );
    }
    m.box("Amber", [0.7 * s, -0.226, 0.111], [0.044, 0.076, 0.191], 0.021);
  }
}

function antenna(m: Assembly) {
  m.box("Purple", [0, 0, 0], [0.444, 0.135, 0.419], 0.067);
  m.disc("Alloy", [0, 0.123, 0], 0.078, 0.18);
  m.disc("Gasket", [0, 0.86, 0], 0.023, 1.33);
  m.ball("Paint", [0, 1.48, 0], 0.094);
}
