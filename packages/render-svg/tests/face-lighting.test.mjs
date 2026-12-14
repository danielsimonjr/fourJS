import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { SvgRenderer, projectScene } from "../src/index.js";
import {
  FakeSurface,
  sceneOf,
  views,
  triangle,
  TestGeometry,
} from "./helpers.js";
import { referenceDocument } from "./reference-document.mjs";

afterEach(() => vi.unstubAllGlobals());
function direction(native, reference, xyz, rgb, intensity) {
  const d = new T.Vector3(...xyz).normalize(),
    c = new T.Color(...rgb);
  const l = new T.DirectionalLight(c, intensity);
  l.position.copy(d);
  reference.add(l);
  const node = sceneOf();
  Object.assign(node, {
    isDirectionalLight: true,
    color: rgb,
    intensity,
    getWorldDirection: (target) => target.set(-d.x, -d.y, -d.z),
  });
  native.add(node);
}
function point(native, reference, xyz, rgb, intensity, range) {
  const l = new T.PointLight(new T.Color(...rgb), intensity, range);
  l.position.set(...xyz);
  reference.add(l);
  const node = sceneOf();
  Object.assign(node, {
    isPunctualLight: true,
    lightType: "point",
    color: rgb,
    intensity,
    range,
    getWorldPosition: (target) => target.set(...xyz),
  });
  native.add(node);
}
it.each(["lambert", "standard"])(
  "matches r187 flat %s face color under transformed geometry and mixed lighting",
  async (kind) => {
    vi.stubGlobal("document", referenceDocument());
    const oracle = new SVGRenderer();
    oracle.setSize(100, 100);
    oracle.overdraw = 0;
    const native = new SvgRenderer(),
      surface = new FakeSurface();
    await native.initialize({ canvas: surface });
    const camera = new T.OrthographicCamera(-2, 2, 2, -2, 1, 10),
      view = views();
    view[0].camera.projectionMatrix.elements.set(
      camera.projectionMatrix.elements,
    );
    const base = [0.5, 0.4, 0.3, 1],
      emissive = [0.015, 0.025, 0.04];
    const positions = new Float32Array([
      -0.6, -0.3, 0, 0.6, -0.3, 0, 0, 0.6, 0.3,
    ]);
    const geometry = new TestGeometry(positions, new Uint16Array([1, 2, 0]));
    const colors = new Float32Array([
      0.1, 0.2, 0.3, 1, 0.65, 0.45, 0.35, 1, 0.2, 0.8, 0.1, 1,
    ]);
    geometry.colors = colors;
    const refGeo = new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(positions, 3))
      .setAttribute(
        "color",
        new T.BufferAttribute(
          new Float32Array([0.1, 0.2, 0.3, 0.65, 0.45, 0.35, 0.2, 0.8, 0.1]),
          3,
        ),
      );
    refGeo.setIndex([1, 2, 0]);
    const refMat =
      kind === "standard"
        ? new T.MeshStandardMaterial({
            color: new T.Color(...base.slice(0, 3)),
            emissive: new T.Color(...emissive),
            vertexColors: true,
          })
        : new T.MeshLambertMaterial({
            color: new T.Color(...base.slice(0, 3)),
          });
    refMat.side = T.DoubleSide;
    const refMesh = new T.Mesh(refGeo, refMat);
    refMesh.position.set(0.2, 0.1, -3);
    refMesh.rotation.x = 0.45;
    refMesh.scale.set(1.1, 0.75, 1.5);
    refMesh.updateMatrixWorld(true);
    const material =
      kind === "standard"
        ? {
            kind: "standard",
            unlit: false,
            baseColor: base,
            vertexColors: true,
            emissive,
          }
        : { kind: "lit", color: base };
    const mesh = triangle(material, geometry);
    mesh.transform.worldMatrix.elements.set(refMesh.matrixWorld.elements);
    const refScene = new T.Scene(),
      root = sceneOf(mesh);
    refScene.add(refMesh);
    function compare() {
      oracle.render(refScene, camera);
      native.render(root, view);
      const face = surface.children[1].children[0];
      expect(oracle.domElement.children[0].attrs.get("style")).toBe(
        `fill:${face.attrs.get("fill")};fill-opacity:1`,
      );
    }
    compare();
    root.ambientLight = [0.08, 0.04, 0.03];
    refScene.add(new T.AmbientLight(new T.Color(...root.ambientLight)));
    compare();
    direction(root, refScene, [1, 1, 2], [1, 0.2, 0.07], 0.65);
    compare();
    direction(root, refScene, [0, -1, 1], [0.1, 0.5, 1], 0.3);
    compare();
    point(root, refScene, [0, 0, -0.3], [0.1, 0.8, 0.25], 0.75, 0);
    compare();
    point(root, refScene, [0.5, 1, -1], [0.3, 0.2, 0.95], 0.5, 0);
    compare();
    point(root, refScene, [0, 0, 10], [1, 1, 1], 1, 1);
    compare();
  },
);
it("tints a basic unlit triangle with its first indexed vertex color", async () => {
  const surface = new FakeSurface(),
    r = new SvgRenderer(surface);
  await r.initialize();
  const g = new TestGeometry(
    new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]),
    new Uint16Array([2, 0, 1]),
  );
  g.colors = new Float32Array([0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1]);
  r.render(
    sceneOf(triangle({ color: [1, 1, 1, 1], vertexColors: true }, g)),
    views(),
  );
  expect(surface.children[1].children[0].attrs.get("fill")).toBe(
    "rgb(255,0,0)",
  );
});

it("attenuates a point light by its world distance from the face center", async () => {
  const surface = new FakeSurface(),
    r = new SvgRenderer(surface);
  await r.initialize();
  const g = new TestGeometry(new Float32Array([-1, -1, 0, 1, -1, 0, 0, 2, 0]));
  const root = sceneOf(triangle({ kind: "lit", color: [1, 1, 1, 1] }, g));
  point(root, new T.Scene(), [0, 0, 3], [1, 1, 1], 1, 4);
  r.render(root, views());
  expect(surface.children[1].children[0].attrs.get("fill")).toBe(
    "rgb(137,137,137)",
  );
});

it("shades each face orientation independently and selects lights per viewport layer", async () => {
  const surface = new FakeSurface(),
    r = new SvgRenderer(surface);
  await r.initialize();
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]);
  const g = new TestGeometry(positions, new Uint16Array([0, 1, 2, 0, 2, 1]));
  const root = sceneOf(
    triangle({ kind: "lit", color: [1, 0, 0, 1] }, g),
    triangle({ kind: "lit", color: [0, 1, 0, 1] }, g),
  );
  direction(root, new T.Scene(), [0, 0, 1], [1, 1, 1], 1);
  root.children[2].layers = 2;
  r.render(root, [
    ...views(undefined, { layerMask: 3 }),
    ...views(undefined, { id: "other", layerMask: 1 }),
  ]);
  const colors = (i) =>
    surface.children[i].children.map((el) => el.attrs.get("fill"));
  expect(colors(1)).toEqual([
    "rgb(255,0,0)",
    "rgb(0,0,0)",
    "rgb(0,255,0)",
    "rgb(0,0,0)",
  ]);
  expect(colors(3)).toEqual(Array(4).fill("rgb(0,0,0)"));
});

it("retains a mapped face's flat color and skips programmable draws without reusing its fill", async () => {
  vi.stubGlobal("document", referenceDocument());
  const oracle = new SVGRenderer();
  oracle.setSize(100, 100);
  oracle.overdraw = 0;
  const surface = new FakeSurface();
  const renderer = new SvgRenderer(surface);
  await renderer.initialize();
  const camera = new T.OrthographicCamera(-2, 2, 2, -2, 1, 10);
  const view = views();
  view[0].camera.projectionMatrix.elements.set(
    camera.projectionMatrix.elements,
  );
  const positions = new Float32Array([-1, -1, -2, 1, -1, -2, 0, 1, -2]);
  const uv = new Float32Array([0, 0, 1, 0, 0.5, 1]);
  const geometry = new T.BufferGeometry()
    .setAttribute("position", new T.BufferAttribute(positions, 3))
    .setAttribute("uv", new T.BufferAttribute(uv, 2));
  const pixels = new Uint8Array([0, 255, 0, 255]);
  const material = new T.MeshBasicMaterial({
    map: new T.DataTexture(pixels, 1, 1),
    color: 0xff0000,
  });
  const reference = new T.Scene();
  reference.add(new T.Mesh(geometry, material));
  oracle.render(reference, camera);
  expect(oracle.domElement.children[0].attrs.get("style")).toBe(
    "fill:rgb(255,0,0);fill-opacity:1",
  );
  const g = new TestGeometry(positions);
  g.uvs = uv;
  const flat = triangle(
    {
      kind: "standard",
      unlit: true,
      baseColor: [1, 0, 0, 1],
      map: { width: 1, height: 1, data: pixels },
    },
    g,
  );
  const programmable = triangle({ kind: "node" }, g);
  const root = sceneOf(flat, programmable);
  const projected = projectScene(root, view[0]);
  expect(projected.elements).toHaveLength(1);
  expect(projected.elements[0].uvs.map((v) => v.toArray())).toEqual([
    [0, 0],
    [1, 0],
    [0.5, 1],
  ]);
  renderer.render(root, view);
  expect(renderer.skippedItems).toBe(1);
  expect(surface.children[1].children).toHaveLength(1);
  expect(surface.children[1].children[0].attrs.get("fill")).toBe(
    "rgb(255,0,0)",
  );
  flat.visible = false;
  renderer.render(root, view);
  expect(renderer.skippedItems).toBe(2);
  expect(surface.children[1].children).toHaveLength(0);
});
