import { Matrix4, Vector3 } from "@fourjs/math";
import {
  projectWorldToNdc,
  unprojectNdcToWorld,
  DirectionalLight,
  HemisphereLight,
  LightProbe,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  RectAreaLight,
  SpotLight,
} from "@fourjs/scene";
import { expect, it } from "vitest";
import { parseThreeObject, writeThreeObject } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

it("reproduces tiled and shifted perspective and orthographic Three projection matrices", () => {
  // A perspective and an orthographic camera, as r187 saves and reloads them
  const { doc, cameras } = reference("cameras");
  const asset = parseThreeObject(doc);
  for (const expected of cameras) {
    const camera = asset.nodes.get(expected.uuid) as
      PerspectiveCamera | OrthographicCamera;
    expect(camera.view?.enabled).toBe(expected.viewEnabled);
    for (let i = 0; i < 16; i++)
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
        expected.projection[i],
        6,
      );
  }
  const perspective = asset.nodes.get(cameras[0].uuid) as PerspectiveCamera;
  expect(perspective.metadata.threeFocus).toBe(7);
  expect(perspective.focus).toBe(7);
});
it("resolves moving directional and spot targets after parsing and keeps authored shadow framing", () => {
  // r187 saves the sun, the spot, then a group holding their shared target.
  const { doc, red } = reference("shared target"),
    [sunJson, spotJson, parentJson] = doc.object.children;
  const asset = parseThreeObject(doc),
    d = asset.nodes.get(sunJson.uuid) as DirectionalLight,
    l = asset.nodes.get(spotJson.uuid) as SpotLight,
    n = asset.nodes.get(parentJson.children[0].uuid)!;
  expect(d.color[0]).toBeCloseTo(red);
  expect(l.intensity).toBeCloseTo(4 / Math.PI);
  expect(l.range).toBe(15);
  expect(l.innerConeAngle).toBeCloseTo(0.42);
  expect(d.castShadow).toBe(true);
  expect(d.shadow.mapSize).toBe(1024);
  expect(d.shadow.bias).toBeCloseTo(0.01);
  expect(d.shadow.intensity).toBe(0.4);
  for (const x of [1, 5]) {
    n.position.set(x, 0, -1);
    // World target and direction of each light, and the sun's shadow matrix
    const expected = reference(`target x ${x}`);
    for (const [i, native] of [d, l].entries()) {
      const { target, direction: ray } = expected.lights[i];
      const targeted = native as typeof native & {
        getWorldTargetPosition(out: Vector3): Vector3;
      };
      const actualTarget = targeted.getWorldTargetPosition(new Vector3());
      expect(actualTarget.toArray()).toEqual(target);
      const direction = native.getWorldDirection(new Vector3());
      expect(direction.x).toBeCloseTo(ray[0], 6);
      expect(direction.y).toBeCloseTo(ray[1], 6);
      expect(direction.z).toBeCloseTo(ray[2], 6);
    }
    const m = d.computeShadowMatrix(new Matrix4());
    for (let i = 0; i < 16; i++)
      expect(m.elements[i]).toBeCloseTo(expected.shadow[i], 5);
  }
});
it("loads point, rectangle, hemisphere, ambient and spherical harmonic sources", () => {
  const { doc, groundGreen } = reference("five sources"),
    [point, rect, hemi, ambient, probe] = doc.object.children;
  const a = parseThreeObject(doc),
    h = a.nodes.get(hemi.uuid) as HemisphereLight;
  expect((a.nodes.get(point.uuid) as PointLight).range).toBe(19);
  expect((a.nodes.get(rect.uuid) as RectAreaLight).width).toBe(5);
  expect(h.groundColor[1]).toBeCloseTo(groundGreen);
  expect(h.getWorldUp(new Vector3()).z).toBeCloseTo(-1 / Math.sqrt(6));
  expect((a.nodes.get(ambient.uuid) as LightProbe).intensity).toBeCloseTo(
    2 / Math.PI,
  );
  const packed = new Float32Array(27),
    background = [0, 0, 0];
  const imported = a.nodes.get(ambient.uuid) as LightProbe;
  imported.addDiffuseCoefficients(packed, background);
  expect(background[0]).toBeCloseTo(2 / Math.PI);
  expect(packed.every((c) => c === 0)).toBe(true);
  imported.addDiffuseCoefficients(packed);
  expect(packed[0]).toBeCloseTo(background[0]);
  expect((a.nodes.get(probe.uuid) as LightProbe).sh.coefficients[3].z).toBe(
    0.7,
  );
});
it("uses world origin for absent target nodes and reports unsupported optics", () => {
  const doc = reference("absent target");
  const asset = parseThreeObject(doc);
  const [sun] = doc.object.children;
  expect(asset.nodes.get(sun.uuid)!.getWorldDirection(new Vector3()).x).toBe(
    -1,
  );
  for (const d of [
    { type: "PointLight", decay: -1 },
    { type: "SpotLight", map: "cookie" },
    { type: "PointLight", color: -1 },
    { type: "LightProbe", sh: [] },
    { type: "PerspectiveCamera", view: "bad" },
    { type: "PointLight", intensity: "bad" },
  ])
    expect(() => parseThreeObject({ object: { uuid: "bad", ...d } })).toThrow();
});
it("projects and unprojects world points with perspective and orthographic camera optics", () => {
  const cameras: [string, PerspectiveCamera | OrthographicCamera][] = [
    [
      "perspective",
      new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1.5,
        near: 0.5,
        far: 16,
      }),
    ],
    [
      "orthographic",
      new OrthographicCamera({
        left: -3,
        right: 2,
        top: 2,
        bottom: -2,
        near: 0.5,
        far: 16,
      }),
    ],
  ];
  for (const [name, c] of cameras) {
    c.position.set(2, 1, 4);
    const input = new Vector3(0.25, -0.5, -2),
      // Vector3.project(camera)
      projected = reference(`${name} projection`);
    const native = projectWorldToNdc(c, input, new Vector3());
    native.toArray().forEach((v, i) => expect(v).toBeCloseTo(projected[i], 11));
    for (const depth of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ] as const) {
      c.updateProjectionMatrix(depth);
      projectWorldToNdc(c, input, native);
      unprojectNdcToWorld(c, native, native);
      native
        .toArray()
        .forEach((v, i) => expect(v).toBeCloseTo(input.toArray()[i], 10));
    }
  }
});

it("matches the authored r187 spot shadow camera across rectangular maps, focus and range edits", async () => {
  const { collectSceneLights, createSceneLights } =
    await import("@fourjs/render");
  const doc = reference("spot shadow");
  const asset = parseThreeObject(doc);
  const native = asset.nodes.get(doc.object.children[0].uuid) as SpotLight;
  try {
    for (const range of [12, 8, 0]) {
      native.range = range;
      const matrix = reference(`spot shadow range ${range}`);
      const out = collectSceneLights(asset.root, createSceneLights());
      expect(out.shadowPunctualRange[1]).toBe(range || 22);
      for (let i = 0; i < 16; i++)
        expect(out.shadowTileMatrices[0].elements[i]).toBeCloseTo(matrix[i], 5);
    }
  } finally {
    asset.dispose();
  }
});

it("renders and re-exports a zoomed and tiled r187 directional shadow lens", () => {
  for (const enabled of [true, false]) {
    // The saved scene, its shadow view offset and its shadow matrices for far 50 and 75
    const { doc, view, matrices } = reference(`view offset ${enabled}`);
    const asset = parseThreeObject(doc);
    try {
      const native = asset.nodes.get(
        doc.object.children[0].uuid,
      ) as DirectionalLight;
      const written = writeThreeObject(asset.root);
      const exported = readByThree(
        reference,
        `view offset ${enabled} export`,
        written,
      );
      expect(exported.shadow.camera.view).toEqual(view);
      expect(exported.shadow.camera.zoom).toBe(1.8);
      for (const [index, far] of [50, 75].entries()) {
        native.shadow.far = far;
        const actual = native.computeShadowMatrix(new Matrix4());
        matrices[index].forEach((x: number, i: number) =>
          expect(actual.elements[i]).toBeCloseTo(x, 9),
        );
      }
    } finally {
      asset.dispose();
    }
  }
});

it("resolves r187 serialized spotlight images and shares their exported texture definition", () => {
  const json = reference("spotlight images"),
    { textures, images } = json,
    map = textures[0].uuid,
    [a, b] = json.object.children,
    asset = parseThreeObject(json);
  try {
    const first = asset.nodes.get(a.uuid) as SpotLight,
      second = asset.nodes.get(b.uuid) as SpotLight;
    expect(first.projectorMap).toBe(asset.textureResources.textures.get(map));
    expect(second.projectorMap).toBe(first.projectorMap);
    expect(() => writeThreeObject(asset.root)).toThrow(/texture definition/);
    const doc = writeThreeObject(asset.root, {
      textures,
      images,
      lightTexture: () => map,
    });
    const { lamps, sharedMap } = readByThree(
      reference,
      "spotlight images export",
      doc,
    );
    expect(lamps).toHaveLength(2);
    expect(lamps[0].map).toBe(map);
    expect(sharedMap).toBe(true);
  } finally {
    asset.dispose();
  }
});

it.each([
  [8192, 8192],
  [16384, 16384],
  [16385, 16384],
  [1073741824, 16384],
])("imports a shadow map width of %i at %i texels", (width, expected) => {
  const asset = parseThreeObject({
    metadata: { type: "Object", version: 4.7 },
    object: {
      uuid: "sun",
      type: "DirectionalLight",
      color: 0xffffff,
      intensity: 1,
      castShadow: true,
      shadow: {
        mapSize: [width, 4096],
        camera: { type: "OrthographicCamera", near: 0.5, far: 500 },
      },
    },
  });
  const sun = asset.nodes.get("sun") as DirectionalLight;
  expect(sun.shadow.mapSize).toBe(expected);
  asset.dispose();
});
