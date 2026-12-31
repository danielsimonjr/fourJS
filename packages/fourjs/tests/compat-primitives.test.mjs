import { expect, it } from "vitest";
import { buildRenderList, buildViewRenderList } from "@fourjs/render";
import { createFullscreenViewport } from "@fourjs/scene";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

function geometry(...xy) {
  return new F.BufferGeometry().setFromPoints(
    xy.map(([x, y, z]) => new F.Vector3(x, y, z ?? 0)),
  );
}

it("draws distinct topology views over one stream and updates ranges and index order", () => {
  const source = geometry([0, 0], [1, 0], [1, 1], [0, 1]);
  const line = new F.Line(source);
  const segments = new F.LineSegments(source);
  const loop = new F.LineLoop(source);
  const indices = (node) => {
    node.syncResources();
    expect(node.native.geometry.mode).toBe("lines");
    return [...node.native.geometry.indices];
  };
  expect(indices(line)).toEqual([0, 1, 1, 2, 2, 3]);
  expect(indices(segments)).toEqual([0, 1, 2, 3]);
  expect(indices(loop)).toEqual([0, 1, 1, 2, 2, 3, 3, 0]);
  const first = line.native.geometry;
  line.syncResources();
  expect(line.native.geometry).toBe(first);
  source.setDrawRange(1, 3);
  expect(indices(line)).toEqual([1, 2, 2, 3]);
  expect(first.disposed).toBe(true);
  expect(indices(loop)).toEqual([1, 2, 2, 3, 3, 1]);
  expect(indices(segments)).toEqual([1, 2]);
  source.setIndex([0, 2, 1, 3]);
  expect(indices(loop)).toEqual([2, 1, 1, 3, 3, 2]);
  source.setDrawRange(8, 3);
  expect(indices(segments)).toEqual([]);
  source.setDrawRange(-1, 4);
  expect(() => line.syncResources()).toThrow(/range/);
  for (const draw of [line, loop, segments]) draw.dispose();
  expect(source.native.disposed).toBe(false);
  expect(line.material.native.disposed).toBe(false);
});

it("honors r187 pair distances and computes strip distances without closing the path", () => {
  const expected = recorded(
    new URL("../../geometry/tests/r187-draw-streams.test.mjs", import.meta.url)
      .href,
  );
  const source = geometry(
    [1, 2, 3],
    [4, 6, 3],
    [-8, 3, 5],
    [-8, 4, 6],
    [2, 3, 0],
    [2, 3, 0],
  );
  const pairs = new F.LineSegments(source);
  expect(pairs.computeLineDistances()).toBe(pairs);
  expect(source.attributes.lineDistance.array).toEqual(
    expected("line distances"),
  );
  const loop = new F.LineLoop(geometry([0, 0], [0, 3], [4, 3]));
  loop.computeLineDistances();
  expect([...loop.geometry.attributes.lineDistance.array]).toEqual([0, 3, 7]);
  const indexed = new F.Line(geometry([0, 0], [1, 2]).setIndex([1, 0]));
  indexed.computeLineDistances();
  expect(indexed.geometry.attributes.lineDistance).toBeUndefined();
  expect(new F.Line().computeLineDistances().isLine).toBe(true);
});

it("splits and recolors distances without modifying the input or a sibling line", () => {
  const source = geometry([0, 0], [4, 0]);
  source.setAttribute(
    "color",
    new F.Float32BufferAttribute([1, 0, 0, 0, 0, 1], 3),
  );
  const material = new F.LineDashedMaterial({
    dashSize: 1,
    gapSize: 1,
    vertexColors: true,
  });
  const line = new F.Line(source, material).computeLineDistances();
  line.syncResources();
  const dashed = line.native.geometry;
  expect([...dashed.positions]).toEqual([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
  expect([...dashed.colors.slice(4, 8)]).toEqual([0.75, 0, 0.25, 1]);
  const clone = line.clone();
  expect(clone.geometry).toBe(source);
  expect(clone.material).toBe(material);
  clone.material = material.clone();
  clone.material.setValues({ scale: 2 });
  clone.syncResources();
  expect(clone.native.geometry.vertexCount).toBe(8);
  expect(dashed.disposed).toBe(false);
  clone.material.gapSize = 0;
  clone.syncResources();
  expect(clone.native.geometry.vertexCount).toBe(2);
  expect(line.native.geometry).toBe(dashed);
  material.dashSize = material.gapSize = 1e-12;
  expect(() => line.syncResources()).toThrow(/limit/);
  expect(dashed.disposed).toBe(false);
  clone.dispose();
  line.dispose();
  expect(source.native.disposed).toBe(false);
});

it.each([false, true])(
  "matches single-entry loop picks in the r187 range fixture (indexed %s)",
  (indexed) => {
    const reference = recorded(
      new URL(
        "../../input/tests/line-loop-range-reference.test.mjs",
        import.meta.url,
      ).href,
    );
    const g = geometry([3, 0, -2], [0.25, 0, -3], [-0.125, 0, -4]);
    if (indexed) g.setIndex([1, 2, 0]);
    g.setDrawRange(1, 1);
    const loop = new F.LineLoop(g),
      line = new F.Line(g);
    const ray = new F.Raycaster();
    for (const threshold of [0, 0.25, 1]) {
      ray.params.Line.threshold = threshold;
      expect(
        ray
          .intersectObject(loop)
          .map((hit) => [hit.index, hit.distance, hit.point.toArray()]),
      ).toEqual(reference(`indexed=${indexed} threshold=${threshold}`));
      expect(ray.intersectObject(line)).toHaveLength(0);
    }
  },
);

it("picks authored line gaps and indexed points under nonuniform parent transforms", () => {
  const parent = new F.Group();
  parent.position.set(-1, 2, -5);
  parent.scale.set(4, 2, 1);
  const line = new F.Line(
    geometry([0, 0], [1, 0]),
    new F.LineDashedMaterial({ dashSize: 0.1, gapSize: 2 }),
  ).computeLineDistances();
  const points = new F.Points(
    geometry([3, 0], [0.5, 0], [2, 4]).setIndex([1, 2]),
  );
  parent.add(line, points);
  const ray = new F.Raycaster(
    new F.Vector3(1, 2.1, 0),
    new F.Vector3(0, 0, -2),
  );
  ray.params.Line.threshold = ray.params.Points.threshold = 0.11;
  const [segment, point] = ray.intersectObject(parent);
  expect(segment.object).toBe(line);
  expect(segment.point.toArray()).toEqual([1, 2, -5]);
  expect(point.index).toBe(1);
  expect(point.object).toBe(points);
  expect(point.point.toArray()).toEqual([1, 2.1, -5]);
  expect(point.distanceToRay).toBeCloseTo(0.1);
  ray.far = 4;
  expect(ray.intersectObject(parent)).toHaveLength(0);
  ray.far = Infinity;
  points.geometry.setDrawRange(1, 1);
  ray.params.Line.threshold = 0.09;
  expect(ray.intersectObject(parent)).toHaveLength(0);
  ray.ray.direction.set(0, 0, 0);
  expect(ray.intersectObject(parent)).toEqual([]);
  expect(ray.intersectObject(new F.Points())).toEqual([]);
});

it("draws sized native sprites from live point attributes and frees only derived resources", () => {
  const source = geometry([0, 0], [1, 0]);
  source.setAttribute(
    "color",
    new F.Uint8BufferAttribute([255, 0, 0, 0, 255, 0], 3, true),
  );
  source.setDrawRange(1, 1);
  const cloud = new F.Points(
    source,
    new F.PointsMaterial({
      size: 4,
      sizeAttenuation: false,
      vertexColors: true,
    }),
  );
  const clone = cloud.clone();
  const scene = new F.Scene().add(cloud);
  const eye = new F.OrthographicCamera();
  eye.position.z = 3;
  eye.updateMatrixWorld();
  const view = createFullscreenViewport(eye.native);
  const draw = () => {
    cloud.syncResources();
    return buildViewRenderList(buildRenderList(scene.native, []), view, [], {
      pixels: { width: 32, height: 32 },
    })[0];
  };
  const first = draw();
  expect([first.drawStart, first.drawCount]).toEqual([6, 6]);
  expect(first.geometry.positions[0]).toBeCloseTo(-0.125);
  expect([...first.geometry.colors.slice(16, 20)]).toEqual([0, 1, 0, 1]);
  expect(draw().geometry).toBe(first.geometry);
  source.setFromPoints([new F.Vector2(2, 0), new F.Vector3(-1, 0, 0)]);
  const second = draw();
  expect(second.geometry.positions[0]).toBeCloseTo(1.875);
  expect(first.geometry.disposed).toBe(true);
  cloud.material.size = 2;
  expect(draw().geometry.positions[0]).toBeCloseTo(1.9375);
  cloud.geometry = geometry([0, 0], [0, 0], [0, 0]).setIndex([2]);
  expect(draw().geometry.indices).toHaveLength(6);
  expect(cloud.native.source.colors).toBeUndefined();
  clone.syncResources();
  expect(clone.native.source.colors[0]).toBe(1);
  expect(clone.native.source).not.toBe(cloud.native.source);
  clone.dispose();
  expect(source.native.disposed).toBe(false);
  expect(cloud.material.native.disposed).toBe(false);
  cloud.dispose();
  expect(cloud.native.source.disposed).toBe(true);
});

it("preserves separate material state, appearance and defaults when copying", () => {
  const plain = new F.LineBasicMaterial({
    color: 0xabcdef,
    linewidth: 4,
    linecap: "square",
    linejoin: "miter",
    userData: { key: 2 },
  });
  const basic = new F.LineBasicMaterial().copy(plain.clone());
  expect([basic.linewidth, basic.linecap, basic.linejoin]).toEqual([
    4,
    "square",
    "miter",
  ]);
  expect(basic.userData).not.toBe(plain.userData);
  basic.color.setHex(0);
  expect(plain.color.getHex()).toBe(0xabcdef);
  const pattern = new F.LineDashedMaterial({
    dashSize: 0.25,
    gapSize: 0.1,
    scale: 2,
  });
  expect(new F.LineDashedMaterial().copy(pattern).toJSON()).toMatchObject({
    dashSize: 0.25,
    gapSize: 0.1,
    scale: 2,
  });
  const points = new F.PointsMaterial({
    size: 3,
    sizeAttenuation: false,
    color: 0xff00ff,
    alphaTest: 0.25,
  });
  const copy = new F.PointsMaterial().copy(points.clone());
  copy.size = 2;
  expect(copy.toJSON()).toMatchObject({
    size: 2,
    sizeAttenuation: false,
    color: 0xff00ff,
    alphaTest: 0.25,
  });
  expect(points.size).toBe(3);
  expect(() => new F.PointsMaterial({ size: -2 })).toThrow(/size/);
  expect(() => new F.LineDashedMaterial({ scale: Infinity })).toThrow(/scale/);
  expect(() => new F.LineBasicMaterial({ side: 42 })).toThrow(/side/);
});

it("round-trips shared unaligned geometry, materials and topology through ObjectLoader", () => {
  const shape = geometry([0, 0], [4, 0]);
  const lines = new F.Line(
    shape,
    new F.LineDashedMaterial({ dashSize: 1, gapSize: 1 }),
  ).computeLineDistances();
  const loop = new F.LineLoop(shape);
  const segments = new F.LineSegments(shape, loop.material);
  const points = new F.Points(
    shape,
    new F.PointsMaterial({ size: 8, sizeAttenuation: false, color: 0xff0000 }),
  );
  const scene = new F.Scene().add(lines, loop, segments, points);
  const json = JSON.parse(JSON.stringify(scene));
  expect(json.geometries).toHaveLength(1);
  expect(json.materials).toHaveLength(3);
  const loader = new F.ObjectLoader();
  const [a, b, c, d] = loader.parse(json).children;
  expect(
    a.isLine &&
      a.material.isLineDashedMaterial &&
      b.isLineLoop &&
      c.isLineSegments &&
      d.isPoints,
  ).toBe(true);
  expect(b.geometry).toBe(a.geometry);
  expect(b.material).toBe(c.material);
  expect(d.geometry).toBe(a.geometry);
  expect(d.material.size).toBe(8);
  expect(d.material.sizeAttenuation).toBe(false);
  expect(d.material.color.getHex()).toBe(0xff0000);
  a.syncResources();
  expect([...a.native.geometry.positions]).toEqual([
    0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0,
  ]);
  json.object.children[3].material = json.materials[0].uuid;
  expect(() => loader.parse(json)).toThrow(/match/);
  json.materials[0].linecap = "bad";
  expect(() => loader.parse(json)).toThrow(/cap/);
  delete json.materials[0].linecap;
  json.materials[0].linejoin = "bad";
  expect(() => loader.parse(json)).toThrow(/join/);
});

it("checks the source bounding sphere against the actual world pose", () => {
  const camera = new F.PerspectiveCamera();
  const frustum = new F.Frustum().setFromProjectionMatrix(
    camera.projectionMatrix,
  );
  const points = new F.Points(geometry([0, 0, -3]));
  expect(points.intersectsFrustum(frustum)).toBe(true);
  points.position.x = 42;
  points.updateMatrixWorld();
  expect(points.intersectsFrustum(frustum)).toBe(false);
});

it("keeps wide indexed strips, refreshed order and triangle validation independent", () => {
  const g = new F.BufferGeometry()
    .setAttribute(
      "position",
      new F.BufferAttribute(new Float32Array(65537 * 3), 3),
    )
    .setIndex([65536, 0]);
  const line = new F.Line(g);
  line.syncResources();
  expect(line.native.geometry.indices).toBeInstanceOf(Uint32Array);
  expect([...line.native.geometry.indices]).toEqual([65536, 0]);
  g.index.setX(1, 3);
  g.index.needsUpdate = true;
  line.syncResources();
  expect([...line.native.geometry.indices]).toEqual([65536, 3]);
  const mat = new F.MeshBasicMaterial();
  expect(() => new F.Mesh(g, mat)).toThrow(/triangles/);
  g.setIndex([65536, 1, 2]);
  const mesh = new F.Mesh(g, mat);
  expect(mesh.native.geometry.mode).toBe("triangles");
  line.syncResources();
  expect([...line.native.geometry.indices]).toEqual([65536, 1, 1, 2]);
  expect(mesh.native.geometry).not.toBe(line.native.geometry);
  g.setIndex([4, 5]);
  expect(() => mesh.syncResources()).toThrow(/triangles/);
  line.dispose();
  g.dispose();
  mat.dispose();
  line.material.dispose();
});

it("restores indexed point data without reading a partial stream as triangles", () => {
  const cloud = new F.Points(
    geometry([0, 0], [3, 1], [0, 0.75]).setIndex([2, 1]),
  );
  const input = cloud.toJSON();
  const copy = new F.ObjectLoader().parse(input);
  copy.syncResources();
  expect([...copy.native.source.indices]).toEqual([2, 1]);
  input.object.type = "Mesh";
  input.materials[0].type = "MeshBasicMaterial";
  expect(() => new F.ObjectLoader().parse(input)).toThrow(/triangles/);
});
