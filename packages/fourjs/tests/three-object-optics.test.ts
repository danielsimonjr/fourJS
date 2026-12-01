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
import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject, writeThreeObject } from "../src/index.js";

it("reproduces tiled and shifted perspective and orthographic Three projection matrices", () => {
  const scene = new THREE.Scene(),
    a = new THREE.PerspectiveCamera(57, 1.6, 0.25, 92),
    b = new THREE.OrthographicCamera(-4, 3, 2, -1, 0.1, 33);
  a.zoom = 1.3;
  a.filmOffset = 2;
  a.focus = 7;
  a.setViewOffset(320, 200, 40, 20, 200, 140);
  b.zoom = 1.7;
  b.setViewOffset(300, 220, 80, 10, 160, 160);
  b.clearViewOffset();
  scene.add(a, b);
  scene.updateMatrixWorld(true);
  const json = scene.toJSON(),
    asset = parseThreeObject(json),
    oracle = new THREE.ObjectLoader().parse(json);
  for (const original of [a, b]) {
    const camera = asset.nodes.get(original.uuid) as
      PerspectiveCamera | OrthographicCamera;
    const expected = oracle.getObjectByProperty("uuid", original.uuid) as
      THREE.PerspectiveCamera | THREE.OrthographicCamera;
    expected.updateProjectionMatrix();
    expect(camera.view?.enabled).toBe(expected.view?.enabled);
    for (let i = 0; i < 16; i++)
      expect(camera.projectionMatrix.elements[i]).toBeCloseTo(
        expected.projectionMatrix.elements[i],
        6,
      );
  }
  expect(asset.nodes.get(a.uuid)!.metadata.threeFocus).toBe(7);
  expect((asset.nodes.get(a.uuid) as PerspectiveCamera).focus).toBe(a.focus);
});
it("resolves moving directional and spot targets after parsing and keeps authored shadow framing", () => {
  const s = new THREE.Scene(),
    p = new THREE.Group(),
    target = new THREE.Object3D(),
    sun = new THREE.DirectionalLight(0x804020, 3),
    spot = new THREE.SpotLight(0xffaa00, 4, 15, 0.6, 0.3);
  p.position.set(1, 2, 0);
  p.add(target);
  target.position.set(1, 0, -1);
  sun.position.set(-3, 4, 1);
  spot.position.set(0, 4, 2);
  sun.target = target;
  spot.target = target;
  sun.castShadow = true;
  sun.shadow.camera.left = -3;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 5;
  sun.shadow.camera.bottom = -2;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.01;
  sun.shadow.intensity = 0.4;
  s.add(sun, spot, p);
  s.updateMatrixWorld(true);
  const asset = parseThreeObject(s.toJSON()),
    d = asset.nodes.get(sun.uuid) as DirectionalLight,
    l = asset.nodes.get(spot.uuid) as SpotLight,
    n = asset.nodes.get(target.uuid)!;
  expect(d.color[0]).toBeCloseTo(sun.color.r);
  expect(l.intensity).toBeCloseTo(4 / Math.PI);
  expect(l.range).toBe(15);
  expect(l.innerConeAngle).toBeCloseTo(0.42);
  expect(d.castShadow).toBe(true);
  expect(d.shadow.mapSize).toBe(1024);
  expect(d.shadow.bias).toBeCloseTo(0.01);
  expect(d.shadow.intensity).toBe(0.4);
  for (const x of [1, 5]) {
    target.position.x = x;
    n.position.set(x, 0, -1);
    s.updateMatrixWorld(true);
    for (const [native, ref] of [
      [d, sun],
      [l, spot],
    ] as const) {
      const ray = target
        .getWorldPosition(new THREE.Vector3())
        .sub(ref.getWorldPosition(new THREE.Vector3()))
        .normalize();
      const targeted = native as typeof native & {
        getWorldTargetPosition(out: Vector3): Vector3;
      };
      const actualTarget = targeted.getWorldTargetPosition(new Vector3());
      const referenceTarget = ref.target.getWorldPosition(new THREE.Vector3());
      expect(actualTarget.toArray()).toEqual(referenceTarget.toArray());
      const direction = native.getWorldDirection(new Vector3());
      expect(direction.x).toBeCloseTo(ray.x, 6);
      expect(direction.y).toBeCloseTo(ray.y, 6);
      expect(direction.z).toBeCloseTo(ray.z, 6);
    }
    sun.shadow.updateMatrices(sun);
    const camera = sun.shadow.camera,
      projection = camera.projectionMatrix
        .clone()
        .multiply(camera.matrixWorldInverse);
    const m = d.computeShadowMatrix(new Matrix4());
    for (let i = 0; i < 16; i++)
      expect(m.elements[i]).toBeCloseTo(projection.elements[i], 5);
  }
});
it("loads point, rectangle, hemisphere, ambient and spherical harmonic sources", () => {
  const s = new THREE.Scene(),
    point = new THREE.PointLight(0xffffff, 1.5, 19),
    rect = new THREE.RectAreaLight(0x123456, 2, 5, 3),
    hemi = new THREE.HemisphereLight(0x4070ff, 0x208010, 0.5),
    ambient = new THREE.AmbientLight(0xff0000, 2),
    probe = new THREE.LightProbe();
  hemi.position.set(1, 2, -1);
  probe.sh.coefficients[3].set(0.2, 0.3, 0.7);
  s.add(point, rect, hemi, ambient, probe);
  s.updateMatrixWorld(true);
  const a = parseThreeObject(s.toJSON()),
    h = a.nodes.get(hemi.uuid) as HemisphereLight;
  expect((a.nodes.get(point.uuid) as PointLight).range).toBe(19);
  expect((a.nodes.get(rect.uuid) as RectAreaLight).width).toBe(5);
  expect(h.groundColor[1]).toBeCloseTo(hemi.groundColor.g);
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
  const scene = new THREE.Scene(),
    sun = new THREE.DirectionalLight();
  sun.position.set(3, 0, 0);
  scene.add(sun);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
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
  const pairs: readonly [
    PerspectiveCamera | OrthographicCamera,
    THREE.PerspectiveCamera | THREE.OrthographicCamera,
  ][] = [
    [
      new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1.5,
        near: 0.5,
        far: 16,
      }),
      new THREE.PerspectiveCamera(60, 1.5, 0.5, 16),
    ],
    [
      new OrthographicCamera({
        left: -3,
        right: 2,
        top: 2,
        bottom: -2,
        near: 0.5,
        far: 16,
      }),
      new THREE.OrthographicCamera(-3, 2, 2, -2, 0.5, 16),
    ],
  ];
  for (const [c, r] of pairs) {
    c.position.set(2, 1, 4);
    r.position.set(2, 1, 4);
    r.updateMatrixWorld(true);
    const input = new Vector3(0.25, -0.5, -2),
      reference = new THREE.Vector3(0.25, -0.5, -2).project(r);
    const native = projectWorldToNdc(c, input, new Vector3());
    native
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(reference.toArray()[i], 11));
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
  const source = new THREE.SpotLight(0xffffff, 2, 12, 0.57);
  const scene = new THREE.Scene();
  source.position.set(1, 3, 6);
  source.target.position.set(-1, 0, 0);
  source.castShadow = true;
  source.shadow.mapSize.set(128, 64);
  source.shadow.focus = 0.7;
  source.shadow.aspect = 0.8;
  source.shadow.camera.near = 0.3;
  source.shadow.camera.far = 22;
  scene.add(source, source.target);
  scene.updateMatrixWorld(true);
  const asset = parseThreeObject(scene.toJSON());
  const native = asset.nodes.get(source.uuid) as SpotLight;
  try {
    for (const range of [12, 8, 0]) {
      source.distance = native.range = range;
      source.shadow.camera.far = 22;
      source.shadow.camera.updateProjectionMatrix();
      source.shadow.updateMatrices(source);
      const out = collectSceneLights(asset.root, createSceneLights());
      const camera = source.shadow.camera;
      const reference = new THREE.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      expect(out.shadowPunctualRange[1]).toBe(range || 22);
      for (let i = 0; i < 16; i++)
        expect(out.shadowTileMatrices[0].elements[i]).toBeCloseTo(
          reference.elements[i],
          5,
        );
    }
  } finally {
    asset.dispose();
  }
});

it("renders and re-exports a zoomed and tiled r187 directional shadow lens", () => {
  const source = new THREE.DirectionalLight(),
    scene = new THREE.Scene();
  scene.add(source, source.target);
  source.position.set(4, 8, 3);
  source.target.position.set(-2, 0, -1);
  source.castShadow = true;
  const lens = source.shadow.camera;
  Object.assign(lens, { left: -7, right: 4, bottom: -3, top: 6, zoom: 1.8 });
  lens.setViewOffset(640, 480, 120, 50, 250, 300);
  for (const enabled of [true, false]) {
    if (!enabled) lens.clearViewOffset();
    scene.updateMatrixWorld(true);
    source.shadow.updateMatrices(source);
    const asset = parseThreeObject(scene.toJSON());
    try {
      const native = asset.nodes.get(source.uuid) as DirectionalLight;
      const output = new THREE.ObjectLoader().parse(
        writeThreeObject(asset.root),
      );
      const exported = output.getObjectByProperty(
        "type",
        "DirectionalLight",
      ) as THREE.DirectionalLight;
      expect(exported.shadow.camera.view).toEqual(lens.view);
      expect(exported.shadow.camera.zoom).toBe(1.8);
      for (const far of [50, 75]) {
        native.shadow.far = lens.far = far;
        lens.updateProjectionMatrix();
        source.shadow.updateMatrices(source);
        const expected = new THREE.Matrix4().multiplyMatrices(
          lens.projectionMatrix,
          lens.matrixWorldInverse,
        );
        const actual = native.computeShadowMatrix(new Matrix4());
        expected.elements.forEach((x, i) =>
          expect(actual.elements[i]).toBeCloseTo(x, 9),
        );
      }
    } finally {
      asset.dispose();
    }
  }
});

it("resolves r187 serialized spotlight images and shares their exported texture definition", () => {
  const scene = new THREE.Scene(),
    a = new THREE.SpotLight(),
    b = new THREE.SpotLight();
  const tex = new THREE.DataTexture(Uint8Array.of(255, 128, 32, 255), 1, 1);
  a.map = b.map = tex;
  scene.add(a, b, a.target, b.target);
  const json = scene.toJSON(),
    asset = parseThreeObject(json);
  try {
    const first = asset.nodes.get(a.uuid) as SpotLight,
      second = asset.nodes.get(b.uuid) as SpotLight;
    expect(first.projectorMap).toBe(
      asset.textureResources.textures.get(tex.uuid),
    );
    expect(second.projectorMap).toBe(first.projectorMap);
    expect(() => writeThreeObject(asset.root)).toThrow(/texture definition/);
    // r187 emits root resource tables that SceneJSON's declaration omits.
    const { textures, images } = json as typeof json & {
      textures: Record<string, unknown>[];
      images: Record<string, unknown>[];
    };
    const doc = writeThreeObject(asset.root, {
      textures,
      images,
      lightTexture: () => tex.uuid,
    });
    const ref = new THREE.ObjectLoader().parse(doc);
    const lamps = ref.children.filter((n) => n instanceof THREE.SpotLight);
    expect(lamps).toHaveLength(2);
    expect(lamps[0].map?.uuid).toBe(tex.uuid);
    expect(lamps[0].map).toBe(lamps[1].map);
  } finally {
    asset.dispose();
    tex.dispose();
  }
});
