import {
  capsuleGeometry,
  circleSectorGeometry2D,
  coneGeometry,
  curveTubeGeometry,
  cylinderGeometry,
  dodecahedronGeometry,
  icosahedronGeometry,
  latheGeometry,
  octahedronGeometry,
  planeGeometry,
  ringGeometry,
  segmentedBoxGeometry,
  spherePatchGeometry,
  tetrahedronGeometry,
  torusGeometry,
  torusKnotGeometry,
  transformGeometry,
  type BufferGeometry,
} from "fourJS/geometry";
import { Matrix4, Vector3 } from "fourJS/math";
import {
  ArcLengthPath,
  CatmullRomTrajectory,
  CubicBezierTrajectory,
} from "fourJS/motion";
import { buildText } from "./text-mesh.js";
import type { Item, Kind, primitives } from "./types.js";

/** License distributed with the pinned Noto Sans outlines. */
export const fontLicenseUrl = new URL(
  "../../tests/fixtures/fonts/OFL.txt",
  import.meta.url,
).href;

/** A property shared by the geometry inspector and project decoder. Angles use degrees. */
export interface GeometryField {
  key: string;
  label: string;
  defaultValue: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  choices?: readonly string[];
}

function field(
  key: string,
  label: string,
  defaultValue: number,
  min = 0.01,
  max = 100,
  step = 0.01,
): GeometryField {
  return { key, label, defaultValue, min, max, step };
}
function count(key: string, label: string, value: number, min = 1, max = 24) {
  return field(key, label, value, min, max, 1);
}
const radius = field("radius", "Radius", 0.6);
const dimensions = [field("width", "Width", 1), field("height", "Height", 1)];
const grid = [
  count("widthSegments", "Width segments", 1),
  count("heightSegments", "Height segments", 1),
];
const radial = count("radialSegments", "Radial segments", 32, 3, 64);
const tube = [
  count("tubularSegments", "Tubular segments", 64, 4, 128),
  count("radialSegments", "Radial segments", 12, 3, 24),
];
const angularFields = new Set([
  "thetaStart",
  "thetaLength",
  "phiStart",
  "phiLength",
  "arc",
]);
const theta = [
  field("thetaStart", "Theta start (°)", 0, -360, 360),
  field("thetaLength", "Theta length (°)", 360, 0.01, 360),
];
const phi = [
  field("phiStart", "Phi start (°)", 0, -360, 360),
  field("phiLength", "Phi length (°)", 360, 0.01, 360),
];
const solid = [radius, count("detail", "Detail", 0, 0, 4)];
const barrel = [
  field("height", "Height", 1.2),
  radial,
  grid[1],
  { key: "openEnded", label: "Open ended", defaultValue: false },
  ...theta,
];

function coordinates(points: number[][]) {
  return points.flatMap((point, index) =>
    point.map((value, i) => {
      const axis = ["X", "Y", "Z"][i];
      const n = String(index + 1);
      return field(
        "point" + n + axis,
        "Point " + n + " " + axis,
        value,
        point.length === 2 && i === 0 ? 0 : -100,
      );
    }),
  );
}

const fields: Record<(typeof primitives)[number], GeometryField[]> = {
  Box: [
    ...dimensions,
    field("depth", "Depth", 1),
    ...grid,
    count("depthSegments", "Depth segments", 1),
  ],
  Capsule: [
    field("radius", "Radius", 0.35),
    field("height", "Height", 0.6),
    count("capSegments", "Cap segments", 6, 1, 12),
    radial,
    grid[1],
  ],
  Circle: [radius, count("segments", "Segments", 32, 3, 128), ...theta],
  Cone: [radius, ...barrel],
  Cylinder: [
    field("radiusTop", "Radius top", 0.5, 0),
    field("radiusBottom", "Radius bottom", 0.5, 0),
    ...barrel,
  ],
  Dodecahedron: solid,
  Icosahedron: solid,
  Octahedron: solid,
  Tetrahedron: solid,
  Lathe: [
    count("segments", "Segments", 32, 3, 96),
    ...phi,
    ...coordinates([
      [0.24, -0.6],
      [0.49, -0.32],
      [0.52, 0],
      [0.25, 0.41],
      [0.32, 0.6],
    ]),
  ],
  Plane: [field("width", "Width", 3), field("height", "Height", 3), ...grid],
  Ring: [
    field("innerRadius", "Inner radius", 0.31, 0),
    field("outerRadius", "Outer radius", 0.6),
    count("thetaSegments", "Theta segments", 32, 3, 96),
    count("phiSegments", "Phi segments", 1),
    ...theta,
  ],
  Sphere: [
    radius,
    count("widthSegments", "Width segments", 32, 3, 64),
    count("heightSegments", "Height segments", 16, 2, 48),
    ...phi,
    field("thetaStart", "Theta start (°)", 0, 0, 179.99),
    field("thetaLength", "Theta length (°)", 180, 0.01, 180),
  ],
  Sprite: [
    ...dimensions,
    field("centerX", "Center X", 0.5, -1000, 1000),
    field("centerY", "Center Y", 0.5, -1000, 1000),
  ],
  Text: [
    { key: "text", label: "Text", defaultValue: "fourJS", max: 32 },
    field("size", "Font size", 0.5, 0.05, 20),
    field("depth", "Extrude depth", 0.12),
    count("curveSegments", "Curve segments", 4, 2, 8),
    { key: "bevelEnabled", label: "Bevel enabled", defaultValue: false },
    field("bevelThickness", "Bevel thickness", 0.01, 0.001, 1, 0.001),
    field("bevelSize", "Bevel size", 0.001, 0, 1, 0.001),
    field("bevelOffset", "Bevel offset", 0, -1, 1, 0.001),
    count("bevelSegments", "Bevel segments", 2, 1, 4),
  ],
  Torus: [
    field("radius", "Radius", 0.5),
    field("tube", "Tube", 0.18),
    ...tube,
    field("arc", "Arc (°)", 360, 0.01, 360),
    ...theta,
  ],
  "Torus Knot": [
    field("radius", "Radius", 0.42),
    field("tube", "Tube", 0.12),
    ...tube,
    count("p", "P", 2, 1, 16),
    count("q", "Q", 3, 1, 16),
  ],
  Tube: [
    field("radius", "Radius", 0.14),
    ...tube,
    { key: "closed", label: "Closed", defaultValue: false },
    {
      key: "curveType",
      label: "Curve type",
      defaultValue: "centripetal",
      choices: ["centripetal", "chordal", "catmullrom"],
    },
    field("tension", "Tension", 0.5, 0.01, 1),
    ...coordinates([
      [0.5, 0.46, -0.5],
      [0.5, -0.46, -0.15],
      [-0.5, -0.46, 0.15],
      [-0.5, 0.46, 0.5],
    ]),
  ],
};

/** Return editable geometry controls for this shape. Other scene items have no shape parameters. */
export function geometryFields(kind: Kind): GeometryField[] {
  return Object.hasOwn(fields, kind) ? fields[kind as keyof typeof fields] : [];
}

type Overrides = NonNullable<Item["geometry"]>;
type Values = Record<string, number>;

// Numeric limits apply even when a project is opened without using the inspector.
function read(kind: Kind, geometry: Overrides) {
  const controls = geometryFields(kind);
  if (
    !geometry ||
    typeof geometry !== "object" ||
    Array.isArray(geometry) ||
    Object.keys(geometry).some((key) => !controls.some((f) => f.key === key))
  )
    throw Error("Invalid geometry settings for " + kind + ".");
  const n: Values = {};
  for (const {
    key,
    label,
    defaultValue,
    min,
    max,
    step,
    choices,
  } of controls) {
    const value = Object.hasOwn(geometry, key) ? geometry[key] : defaultValue;
    if (
      typeof value !== typeof defaultValue ||
      (typeof value === "number" &&
        (!Number.isFinite(value) ||
          value < (min ?? 0) ||
          value > (max ?? 100) ||
          (step === 1 && !Number.isInteger(value)))) ||
      (typeof value === "string" &&
        (!value.trim() ||
          value.length > (max ?? 32) ||
          (choices && !choices.includes(value))))
    ) {
      throw Error("Invalid " + label + " for " + kind + ".");
    }
    if (typeof value === "number")
      n[key] = angularFields.has(key) ? value * (Math.PI / 180) : value;
  }
  if (kind === "Cylinder" && !n.radiusTop && !n.radiusBottom)
    throw Error("Set at least one radius above zero.");
  if (kind === "Ring" && n.innerRadius >= n.outerRadius)
    throw Error("Inner radius must be smaller than outer radius.");
  if (kind === "Sphere" && n.thetaStart + n.thetaLength > Math.PI + 1e-10)
    throw Error("Theta start and length must total at most 180°.");
  return n;
}

function pathPoints(n: Values, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const key = "point" + String(i + 1);
    return new Vector3(n[key + "X"], n[key + "Y"], n[key + "Z"] ?? 0);
  });
}

function lathe(n: Values) {
  const points = pathPoints(n, 5);
  if (
    points.every((p) => !p.x) ||
    points.some((p, i) => i && p.y <= points[i - 1].y)
  )
    throw Error("Use increasing Y coordinates and a nonzero profile radius.");
  return latheGeometry({ ...n, points });
}

// Uniform cardinal splines allow explicit tension, expressed here with cubic handles.
function cardinal(points: Vector3[], closed: boolean, tension: number) {
  const len = points.length;
  const at = (i: number) => points[(i + len) % len];
  const tangent = (i: number) => {
    if (!closed && i === 0) return at(1).clone().sub(at(0)).scale(2);
    if (!closed && i === len - 1)
      return at(i)
        .clone()
        .sub(at(i - 1))
        .scale(2);
    return at(i + 1)
      .clone()
      .sub(at(i - 1));
  };
  return Array.from(
    { length: closed ? len : len - 1 },
    (_, i) =>
      new CubicBezierTrajectory({
        duration: 1,
        p0: at(i),
        p1: at(i)
          .clone()
          .addScaled(tangent(i), tension / 3),
        p2: at(i + 1)
          .clone()
          .addScaled(tangent(i + 1), -tension / 3),
        p3: at(i + 1),
      }),
  );
}

function sweep(n: Values, geometry: Overrides) {
  const points = pathPoints(n, 4);
  if (
    points.some((p, i) =>
      points.slice(i + 1).some((q) => p.distanceTo(q) < 0.0001),
    )
  )
    throw Error("Tube path points must be distinct.");
  const closed = geometry.closed === true;
  const sections =
    geometry.curveType === "catmullrom"
      ? cardinal(points, closed, n.tension)
      : [
          new CatmullRomTrajectory({
            duration: 1,
            points,
            closed,
            alpha: geometry.curveType === "chordal" ? 1 : 0.5,
          }),
        ];
  return curveTubeGeometry(new ArcLengthPath(sections), { ...n, closed });
}

/** Reject invalid dimensions, path tangents and untriangulable lettering before committing an edit. */
export function validateGeometry(kind: Kind, geometry: Overrides): void {
  const n = read(kind, geometry);
  if (kind === "Text" || kind === "Tube" || kind === "Lathe")
    build(kind, geometry, n)?.dispose();
}

function build(
  kind: Kind,
  geometry: Overrides,
  n: Values,
): BufferGeometry | undefined {
  switch (kind) {
    case "Box":
      return segmentedBoxGeometry(n);
    case "Capsule":
      return capsuleGeometry(n);
    case "Circle": {
      const mesh = circleSectorGeometry2D(n);
      mesh.computeVertexNormals();
      return mesh;
    }
    case "Cone":
      return coneGeometry({ ...n, capped: !geometry.openEnded });
    case "Cylinder":
      return cylinderGeometry({ ...n, capped: !geometry.openEnded });
    case "Dodecahedron":
      return dodecahedronGeometry(n);
    case "Icosahedron":
      return icosahedronGeometry(n);
    case "Lathe":
      return lathe(n);
    case "Octahedron":
      return octahedronGeometry(n);
    case "Plane":
    case "Sprite":
      return planeGeometry(n);
    case "Ring":
      return ringGeometry(n);
    case "Sphere":
      return spherePatchGeometry(n);
    case "Tetrahedron":
      return tetrahedronGeometry(n);
    case "Text":
      return buildText(
        String(geometry.text ?? "fourJS"),
        n,
        geometry.bevelEnabled === true,
      );
    case "Torus":
      return torusGeometry({ ...n, tubeRadius: n.tube });
    case "Torus Knot":
      return torusKnotGeometry(n);
    case "Tube":
      return sweep(n, geometry);
  }
}

/** Construct one native shape in local coordinates. Non-geometry items use their own builders. */
export function primitiveGeometry({
  kind,
  geometry = {},
}: Item): BufferGeometry | undefined {
  const shape = build(kind, geometry, read(kind, geometry));
  if (!shape || (kind !== "Plane" && kind !== "Torus")) return shape;
  // Bake the default orientation once, including when converting to a mesh.
  try {
    return transformGeometry(
      shape,
      new Matrix4().makeRotationX(((kind === "Plane" ? -1 : 1) * Math.PI) / 2),
    );
  } finally {
    shape.dispose();
  }
}
