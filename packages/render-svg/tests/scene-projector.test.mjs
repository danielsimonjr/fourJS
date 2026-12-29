import { createRenderStatistics, Sprite } from "@fourjs/render";
import { expect, it } from "vitest";
import { projectScene, SvgRenderer } from "../src/index.js";
import {
  FakeSurface,
  sceneOf,
  triangle,
  TestGeometry,
  views,
} from "./helpers.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([true, false])(
  "matches recorded r187 Projector geometry and painter order with sort=%s",
  (sort) => {
    const root = sceneOf(),
      view = views()[0];
    view.camera.projectionMatrix.setPerspective(Math.PI / 3, 1, 1, 10);
    for (const [mode, coords, z] of [
      ["triangles", [-0.6, -0.3, 0, 0.6, -0.3, 0, 0, 0.6, 0], -2],
      ["lines", [-0.1, 0, 1, 0.1, 0, -1], -4],
      ["points", [0.2, -0.2, 0], -6],
    ]) {
      const geometry = new TestGeometry(new Float32Array(coords));
      geometry.mode = mode;
      const n = triangle(undefined, geometry);
      n.transform.worldMatrix.elements[14] = z;
      root.add(n);
    }
    const expected = reference(`elements with sort ${sort}`);
    const native = projectScene(root, view, {
      sortElements: sort,
      sortObjects: sort,
    });
    expect(native.elements).toHaveLength(3);
    for (const [i, actual] of native.elements.entries()) {
      const { depth, vertices } = expected[i];
      expect(actual.depth).toBeCloseTo(depth, 5);
      expect(actual.vertices).toHaveLength(vertices.length);
      actual.vertices.forEach((v, k) => {
        for (const c of ["x", "y", "z"])
          expect(v[c]).toBeCloseTo(vertices[k][c], 5);
      });
    }
  },
);

it("clips crossing faces, segments and points, rejects offscreen primitives, and retains previous results", () => {
  const view = views()[0];
  const root = sceneOf();
  function add(mode, coords) {
    const g = new TestGeometry(new Float32Array(coords));
    g.mode = mode;
    root.add(triangle(undefined, g));
  }
  add("triangles", [-1, -1, -2, 1, -1, 0, 0, 1, 0]);
  add("triangles", [-1, -1, 2, 1, -1, 2, 0, 1, 2]);
  add("lines", [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 3]);
  add("points", [0, 0, 0.5, 3, 0, 0, -3, 0, 0, 0, 3, 0, 0, -3, 0, 0, 0, 2]);
  const result = projectScene(root, view);
  expect(result.elements.map((e) => e.mode)).toEqual([
    "lines",
    "points",
    "triangles",
  ]);
  expect(result.elements[0].vertices.map((v) => v.z)).toEqual([-1, 1]);
  expect(result.elements[2].vertices).toHaveLength(4);
  view.camera.projectionDepthRange = "reversed-zero-to-one";
  const reversed = projectScene(root, view);
  expect(
    reversed.elements.find((e) => e.mode === "lines").vertices.map((v) => v.z),
  ).toEqual([0, 1]);
  expect(result.elements[0].vertices[0].z).toBe(-1);
  root.visible = false;
  expect(projectScene(root, view).elements).toHaveLength(0);
});

it.each([
  // r187 Projector returns one front-side and two double-sided faces.
  ["front", 1],
  ["double", 2],
])("honors %s winding like r187", (side, count) => {
  const p = new Float32Array([-1, -1, -2, 1, -1, -2, 0, 1, -2]),
    idx = new Uint16Array([0, 1, 2, 2, 1, 0]);
  const root = sceneOf(
    triangle({ color: [1, 1, 1, 1], side }, new TestGeometry(p, idx)),
  );
  root.ambientLight = [0.1, 0.2, 0.3];

  const view = views()[0];
  view.camera.projectionMatrix.setPerspective((70 * Math.PI) / 180, 1, 1, 10);
  const result = projectScene(root, view, {
    viewportPixels: { width: 100, height: 100 },
  });
  expect(result.elements).toHaveLength(count);
  expect(result.lights.ambientColor[1]).toBeCloseTo(0.2);
});

// Compare the cached indexed paths with the same triangles expanded in draw
// order. Reuse all three corners, and include both face orientations.
function faceMesh(
  indexed,
  positions,
  material = { color: [0.2, 0.5, 1, 1], side: "double" },
) {
  const sequence = [0, 1, 2, 0, 1, 2, 2, 1, 0];
  function attribute(data, size) {
    return new Float32Array(
      indexed
        ? data
        : sequence.flatMap((i) => data.slice(i * size, (i + 1) * size)),
    );
  }
  const geometry = new TestGeometry(
    attribute(positions, 3),
    indexed ? new Uint16Array(sequence) : undefined,
  );
  geometry.uvs = attribute([0, 0, 1, 0, 0, 1], 2);
  geometry.normals = attribute([0, 0, 0, 0, 0, 1, 0, 1, 1], 3);
  geometry.colors = attribute([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1], 4);
  return triangle(material, geometry);
}

const visibleFace = [-1, -1, 0, 1, -1, 0, 0, 1, 0];
const nearFace = [-1, -1, -2, 1, -1, 0, 0, 1, 0];
const farFace = [-1, -1, 2, 1, -1, 0, 0, 1, 0];
function attributes(mesh, view) {
  return projectScene(sceneOf(mesh), view).elements.map(
    ({ vertices, depth, uvs, normals, colors }) => ({
      vertices,
      depth,
      uvs,
      normals,
      colors,
    }),
  );
}

it("projects the same attributes and face orientation for indexed and direct triangles", () => {
  const view = views()[0];
  for (const positions of [visibleFace, nearFace, farFace]) {
    for (const side of ["double", "front", "back"]) {
      for (const mirror of [-1, 1]) {
        const material = { side, color: [1, 1, 1, 1] };
        const shared = faceMesh(true, positions, material);
        const expanded = faceMesh(false, positions, material);
        for (const mesh of [shared, expanded])
          mesh.transform.worldMatrix.elements[0] = mirror;
        const projected = attributes(shared, view);
        expect(projected).toEqual(attributes(expanded, view));
        expect(projected).toHaveLength(
          side === "double" ? 3 : side === "front" ? 2 : 1,
        );
        const count = positions === visibleFace ? 3 : 4;
        for (const face of projected) {
          expect(face.vertices).toHaveLength(count);
          expect(face.uvs).toHaveLength(count);
          expect(face.normals).toHaveLength(count);
          expect(face.colors).toHaveLength(count);
          expect(Math.abs(face.depth)).toBeLessThanOrEqual(1);
        }
      }
    }
  }
});

it("rejects primitives completely outside any side before and after depth clipping", () => {
  const view = views()[0];
  for (const indexed of [false, true]) {
    for (const [x, y] of [
      [-5, 0],
      [5, 0],
      [0, -5],
      [0, 5],
    ]) {
      for (const positions of [visibleFace, nearFace]) {
        const mesh = faceMesh(indexed, positions);
        const line = new TestGeometry(
          new Float32Array(positions.slice(0, 6)),
          indexed ? new Uint16Array([0, 1]) : undefined,
        );
        line.mode = "lines";
        const segment = triangle(undefined, line);
        for (const obj of [mesh, segment]) {
          obj.transform.worldMatrix.elements[12] = x;
          obj.transform.worldMatrix.elements[13] = y;
        }
        expect(projectScene(sceneOf(mesh, segment), view).elements).toEqual([]);
      }
    }
    for (const z of [-3, 3]) {
      const mesh = faceMesh(indexed, visibleFace);
      mesh.transform.worldMatrix.elements[14] = z;
      expect(attributes(mesh, view)).toEqual([]);
    }
  }
});

it("carries indexed attributes through points, unclipped and partially clipped lines", () => {
  const view = views()[0];
  const g = new TestGeometry(
    new Float32Array([0, 0, 0, 1, 1, 0.5, 0, 0, -2, 1, 1, -3]),
    new Uint16Array([1, 0, 0, 2, 2, 3]),
  );
  g.uvs = new Float32Array([0, 0, 1, 1, 1, 0, 0, 1]);
  g.normals = new Float32Array([0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1]);
  g.colors = new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1]);
  const obj = triangle(undefined, g);
  g.mode = "lines";
  const lines = attributes(obj, view);
  expect(lines).toHaveLength(2);
  expect(lines[0].uvs[0].x).toBe(1);
  expect(lines[0].colors[1].x).toBe(1);
  expect(lines[0].normals[0].z).toBe(1);
  expect(lines[1].vertices[1].z).toBe(-1);
  expect(lines[1].normals[1].x).toBeCloseTo(Math.SQRT1_2);
  g.mode = "points";
  const points = attributes(obj, view);
  expect(points).toHaveLength(3);
  expect(points[0].normals[0].z).toBe(1);
});

it("observes explicit order ahead of primitive depth", () => {
  const first = faceMesh(true, visibleFace);
  const second = faceMesh(false, visibleFace);
  first.renderOrder = 1;
  second.renderOrder = -1;
  const result = projectScene(sceneOf(first, second), views()[0]);
  expect(result.elements.map((e) => e.item.renderOrder)).toEqual([
    -1, -1, -1, 1, 1, 1,
  ]);
});

it("keeps stable depth order across merged runs and growing indexed projection buffers", async () => {
  const surface = new FakeSurface();
  const renderer = new SvgRenderer(surface);
  await renderer.initialize();
  const view = views();
  for (const count of [51, 1057]) {
    const positions = [],
      indices = [];
    const input = [];
    for (let i = 0; i < count; i++) {
      const depth = (i % 7) / 8;
      const x = (i % 100) / 100;
      positions.push(x, -1, depth, x + 0.01, -1, depth, x, 1, depth);
      indices.push(3 * i, 3 * i + 1, 3 * i + 2, 3 * i, 3 * i + 1, 3 * i + 2);
      input.push({ x, depth }, { x, depth });
    }
    const root = sceneOf(
      triangle(
        undefined,
        new TestGeometry(new Float32Array(positions), new Uint32Array(indices)),
      ),
    );
    const expected = input.sort((a, b) => b.depth - a.depth);
    const projected = projectScene(root, view[0]).elements;
    expect(projected.map((e) => e.depth)).toEqual(expected.map((e) => e.depth));
    renderer.render(root, view);
    const children = surface.children[1].children;
    expect(children).toHaveLength(expected.length);
    expect(
      children.map((p) => Number(p.attrs.get("points").split(",")[0])),
    ).toEqual(expected.map(({ x }) => 50 + 25 * x));
    renderer.sortElements = false;
    renderer.render(root, view);
    expect(children[0].attrs.get("points")).toMatch(/^50,75 /);
    renderer.sortElements = true;
  }
});

it("renders the same faces, wireframe clipping and lighting with shared and expanded vertices", async () => {
  const surface = new FakeSurface();
  const renderer = new SvgRenderer(surface);
  await renderer.initialize();
  const view = views();
  const color = [0.002, 0.3, 0.5, 1];
  for (const material of [
    { color, vertexColors: true },
    { color, kind: "lit" },
    {
      kind: "standard",
      unlit: false,
      baseColor: color,
      emissive: [0.2, 0.1, 0.3],
      vertexColors: true,
    },
    {
      kind: "standard",
      unlit: false,
      baseColor: color,
      emissive: [0.2, 0.1, 0.3],
    },
  ]) {
    for (const wire of [false, true]) {
      if (wire) renderer.setWireframeStyle(material);
      for (const positions of [visibleFace, nearFace]) {
        for (const lighting of ["ambient", "directional", "point"]) {
          renderer.sortElements = lighting !== "point";
          const draw = (indexed) => {
            const root = sceneOf(faceMesh(indexed, positions, material));
            root.ambientLight = [0.2, 0.3, 0.4];
            if (lighting === "directional") {
              root.add(
                Object.assign(sceneOf(), {
                  isDirectionalLight: true,
                  color: [1, 1, 1],
                  intensity: 1,
                  getWorldDirection: (target) => target.set(0, 0, -1),
                }),
              );
            } else if (lighting === "point") {
              root.add(
                Object.assign(sceneOf(), {
                  isPunctualLight: true,
                  lightType: "point",
                  color: [1, 1, 1],
                  intensity: 1,
                  range: 4,
                  getWorldPosition: (target) => target.set(0, 0, 2),
                }),
              );
            }
            renderer.statistics = createRenderStatistics();
            renderer.render(root, view);
            expect(renderer.statistics.drawCalls).toBe(3);
            expect(renderer.statistics.triangles).toBe(
              positions === visibleFace ? 3 : 6,
            );
            return surface.children[1].children.map((p) => p.outerHTML);
          };
          const expanded = draw(false);
          expect(draw(true)).toEqual(expanded);
          expect(expanded[0]).toMatch(wire ? /^<path/ : /^<polygon/);
        }
      }
    }
  }
});

it("drops collapsed and out-of-volume draws, including sprite rectangles", async () => {
  const surface = new FakeSurface();
  const renderer = new SvgRenderer(surface);
  await renderer.initialize();
  const view = views();
  const sprite = new Sprite({ kind: "sprite", tint: [1, 0, 0, 1] });
  const indexed = faceMesh(true, visibleFace);
  const direct = faceMesh(false, visibleFace);
  const scene = sceneOf(indexed, direct, sprite);
  renderer.statistics = createRenderStatistics();
  renderer.sortElements = false;
  for (const z of [-3, 3]) {
    for (const obj of [indexed, direct, sprite])
      obj.transform.worldMatrix.elements[14] = z;
    renderer.render(scene, view);
    expect(surface.children[1].children).toHaveLength(0);
  }
  for (const obj of [indexed, direct, sprite])
    obj.transform.worldMatrix.elements[14] = 0;
  view[0].camera.projectionMatrix.elements[15] = 0;
  renderer.render(scene, view);
  expect(surface.children[1].children).toHaveLength(0);
  expect(projectScene(scene, view[0]).elements).toHaveLength(0);
  expect(renderer.statistics.drawCalls).toBe(0);
  view[0].camera.projectionMatrix.elements[15] = 1;
  renderer.render(scene, view);
  expect(renderer.statistics.drawCalls).toBe(7);
  expect(renderer.statistics.triangles).toBe(8);
});

it("counts points and lines that survive clipping when sorting by object", async () => {
  const surface = new FakeSurface();
  const renderer = new SvgRenderer(surface);
  await renderer.initialize();
  const lineGeometry = new TestGeometry(
    new Float32Array([
      -4, 0, 0, -5, 0, 0, 0, 4, 0, 0, 5, 0, 0, -4, 0, 0, -5, 0, 0, 0, 0, 1, 1,
      0,
    ]),
  );
  lineGeometry.mode = "lines";
  const pointGeometry = new TestGeometry(new Float32Array([0, 0, 0]));
  pointGeometry.mode = "points";
  const root = sceneOf(
    triangle(undefined, lineGeometry),
    triangle(undefined, pointGeometry),
  );
  renderer.statistics = createRenderStatistics();
  renderer.sortElements = false;
  renderer.render(root, views());
  expect(renderer.statistics.drawCalls).toBe(2);
  expect(surface.children[1].children.map((node) => node.tag)).toEqual([
    "path",
    "polygon",
  ]);
});
