import { expect, it } from "vitest";
import { buildRenderList } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const guides = recorded(
  new URL("../../geometry/tests/core-guide-colors.test.mjs", import.meta.url),
);
const palettes = recorded(
  new URL("../../geometry/tests/axis-colors.test.mjs", import.meta.url),
);
const spokes = recorded(
  new URL("../../geometry/tests/polar-spokes.test.mjs", import.meta.url),
);
const boxes = recorded(
  new URL("./r187-guide-copies.test.mjs", import.meta.url),
);
const planes = recorded(new URL("./plane-guide.test.mjs", import.meta.url));

it("uses editable RGB guide buffers and native RGBA draws for r187 axes and Cartesian grids", () => {
  for (const [helper, ref] of [
    [new F.AxesHelper(3), guides("axes")],
    [new F.GridHelper(6, 3), guides("grid 3")],
    [new F.GridHelper(6, 4), guides("grid 4")],
  ]) {
    try {
      expect(helper).toBeInstanceOf(F.LineSegments);
      expect(helper.material.vertexColors).toBe(true);
      const { position, color } = helper.geometry.attributes;
      expect(position.array).toEqual(ref.positions);
      expect(color.itemSize).toBe(3);
      expect(color.array).toEqual(ref.colors);
      const { geometry } = helper.native;
      expect(geometry.mode).toBe("lines");
      expect(geometry.colors.filter((_, i) => i % 4 !== 3)).toEqual(ref.colors);
      expect(geometry.indices).toHaveLength(position.count);
    } finally {
      helper.dispose();
    }
  }
});

it("keeps axis recolors live and independent of transformed copies", () => {
  const axes = new F.AxesHelper(3);
  const color = axes.geometry.attributes.color;
  const draw = axes.native.geometry;
  const version = color.version;
  axes.position.x = 2;
  axes.rotation.y = 0.5;
  axes.scale.z = 3;
  axes.add(new F.Group());
  expect(
    axes.setColors(
      new F.Color(0.4, 0.8, 0.1),
      new F.Color(0, 0.3, 0.9),
      new F.Color(1, 0.7, 0.6),
    ),
  ).toBe(axes);
  expect(axes.geometry.attributes.color).toBe(color);
  expect(color.version).toBeGreaterThan(version);
  expect(color.array).toEqual(palettes("palette 0"));
  axes.syncResources();
  expect(draw.disposed).toBe(true);
  const copy = axes.clone();
  try {
    expect(copy.children).toHaveLength(1);
    expect(copy.children[0]).not.toBe(axes.children[0]);
    expect(copy.type).toBe("AxesHelper");
    expect(copy.material).not.toBe(axes.material);
    expect(copy.geometry).not.toBe(axes.geometry);
    expect(copy.geometry.attributes.color.array).toEqual(color.array);
    copy.setColors(0xff0000, "#00ff00", "blue");
    copy.syncResources();
    expect([...copy.native.geometry.colors]).toEqual([
      1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1,
    ]);
    expect(color.array).toEqual(palettes("palette 0"));
    const parent = new F.Group().add(copy, axes);
    parent.scale.y = 4;
    parent.updateMatrixWorld();
    expect(copy.matrixWorld.toArray()).toEqual(axes.matrixWorld.toArray());
    copy.dispose();
    expect(copy.geometry.native.disposed).toBe(true);
    expect(copy.native.geometry.disposed).toBe(true);
    expect(copy.material.native.disposed).toBe(true);
    expect(axes.material.native.disposed).toBe(false);
    expect(axes.geometry.native.disposed).toBe(false);
  } finally {
    axes.dispose();
  }
});

it("matches positive-Z polar spokes, outer-first rings and alternating r187 colors", () => {
  for (const n of [0, 3, 7, 16]) {
    const grid = new F.PolarGridHelper(
      3.5,
      n,
      0,
      8,
      new F.Color(0.7, 0.8, 0.9),
      new F.Color(0.2, 0.3, 0.4),
    );
    const { position, color } = spokes(String(n) + " spokes");
    expect(grid.geometry.attributes.color.array).toEqual(color);
    expect(grid.geometry.attributes.position.array).toHaveLength(
      position.length,
    );
    for (let i = 0; i < position.length; i++)
      expect(grid.geometry.attributes.position.array[i]).toBeCloseTo(
        position[i],
        6,
      );
    grid.dispose();
  }
  for (const rings of [2, 3]) {
    const polar = new F.PolarGridHelper(6, 4, rings, 8);
    expect(polar.geometry.attributes.color.array).toEqual(
      guides("polar " + String(rings)),
    );
    for (let i = 0; i < rings; i++) {
      const vertex = 8 + 16 * i;
      expect(polar.geometry.attributes.position.getZ(vertex)).toBe(
        (6 * (rings - i)) / rings,
      );
      expect(polar.geometry.attributes.position.getX(vertex)).toBe(0);
    }
    polar.dispose();
  }
  expect(() => new F.GridHelper(2, Number.MAX_SAFE_INTEGER)).toThrow(
    RangeError,
  );
  expect(() => new F.PolarGridHelper(1, 0, 1e6, 1e6)).toThrow(RangeError);
});

it("refreshes both kinds of box across parent edits, including a copied live target", () => {
  const mesh = new F.Mesh(new F.BoxGeometry());
  const branch = new F.Group().add(mesh);
  const scene = new F.Scene().add(branch);
  const bound = new F.Box3();
  const outline = new F.BoxHelper(undefined, 0x123456);
  expect(outline.native.geometry.indices).toHaveLength(0);
  expect(outline.setFromObject(mesh)).toBe(outline);
  const copy = outline.clone();
  const helper = new F.Box3Helper(bound);
  scene.add(helper, copy);
  try {
    expect(copy.object).toBe(mesh);
    expect(copy.matrixAutoUpdate).toBe(false);
    expect(copy.material.color.getHex()).toBe(0x123456);
    expect(copy.geometry.index.count).toBe(24);
    expect(copy.geometry.attributes.position.count).toBe(8);
    for (const x of [0, 5]) {
      branch.position.x = x;
      copy.update();
      bound.setFromObject(mesh);
      scene.updateMatrixWorld(true);
      helper.syncResources();
      const ref = boxes("box at " + String(x));
      expect(new F.Box3().setFromObject(copy).toJSON()).toEqual(ref.outline);
      expect(new F.Box3().setFromObject(helper).toJSON()).toEqual(ref.bounds);
      expect(copy.geometry.boundingSphere.center.x).toBe(x);
    }
    mesh.geometry.dispose();
    mesh.geometry = new F.BoxGeometry(2, 4, 6);
    branch.rotation.z = Math.PI / 2;
    branch.scale.y = 3;
    copy.update();
    expect(copy.geometry.attributes.position.getX(0)).toBe(11);
    expect(copy.geometry.attributes.position.getX(1)).toBe(-1);
    expect(copy.geometry.attributes.position.getZ(4)).toBe(-3);
    copy.setFromObject(new F.Group());
    expect(copy.native.geometry.indices).toHaveLength(0);
    const next = helper.clone();
    expect(next.box).toBe(bound);
    bound.makeEmpty();
    next.updateMatrixWorld();
    next.syncResources();
    expect(next.native.geometry.indices).toHaveLength(0);
    next.dispose();
  } finally {
    for (const owner of [outline, copy, helper, mesh.geometry, mesh.material])
      owner.dispose();
  }
});

it("includes fresh line positions before a first render and keeps the authored origin of a parented local box", () => {
  const line = new F.LineSegments(
    new F.BufferGeometry().setFromPoints([
      new F.Vector3(4, 0, -2),
      new F.Vector3(8, 2, 6),
    ]),
  );
  const box = new F.BoxHelper(line);
  const local = new F.Box3Helper(new F.Box3().setFromObject(box));
  const parent = new F.Group().add(local);
  parent.position.x = 100;
  parent.updateMatrixWorld();
  expect(local.position.toArray()).toEqual([6, 1, 2]);
  expect(local.scale.toArray()).toEqual([2, 1, 4]);
  expect(local.getWorldPosition(new F.Vector3()).x).toBe(106);
  for (const owner of [line, line.geometry, line.material, local, box])
    owner.dispose();
});

it("uses the recorded plane segment and face order after live edits and scene matrix propagation", () => {
  const plane = new F.Plane();
  const guide = new F.PlaneHelper(plane, 1, 0xf08040);
  const scene = new F.Scene().add(guide);
  const [face] = guide.children;
  expect(guide).toBeInstanceOf(F.Line);
  expect(guide).not.toBeInstanceOf(F.LineSegments);
  expect(guide.geometry.attributes.position.count).toBe(8);
  expect(face.geometry.attributes.position.count).toBe(6);
  expect(face.material.side).toBe(F.FrontSide);
  expect(face.material.depthWrite).toBe(false);
  expect(face.material.opacity).toBe(0.2);
  expect(face.material.transparent).toBe(true);
  expect(face.material.color.getHex()).toBe(guide.material.color.getHex());
  try {
    for (const [x, y, z, d, size] of [
      [0, 0, 1, 2, 4],
      [2, 3, -5, -6, 7],
      [0, -1, 0, 0, 0],
    ]) {
      plane.normal.set(x, y, z).normalize();
      plane.constant = d;
      guide.size = size;
      scene.updateMatrixWorld();
      const ref = planes(
        "plane " + [x, y, z, d].join(",") + " size " + String(size),
      );
      for (const [draw, vertices] of [
        [guide, ref.outline],
        [face, ref.face],
      ]) {
        const { indices, positions } = draw.native.geometry;
        expect(indices?.length ?? positions.length / 3).toBe(vertices.length);
        for (const [i, vertex] of vertices.entries()) {
          const point = new F.Vector3()
            .fromArray(positions, 3 * (indices?.[i] ?? i))
            .applyMatrix4(draw.matrixWorld);
          for (const [index, value] of point.toArray().entries())
            expect(value).toBeCloseTo(vertex[index], 8);
        }
      }
    }
    plane.normal.set(0, 4, 0);
    plane.constant = -8;
    guide.size = 6;
    scene.updateMatrixWorld();
    expect(guide.position.y).toBe(2);
    expect(
      buildRenderList(scene.native, [])
        .map((d) => d.geometry.mode)
        .sort(),
    ).toEqual(["lines", "triangles"]);
    guide.add(new F.Group());
    const copy = guide.clone();
    const shallow = guide.clone(false);
    expect(copy.plane).toBe(plane);
    expect(copy.size).toBe(6);
    expect(copy.children).toHaveLength(2);
    expect(shallow.children).toHaveLength(1);
    expect(copy.children[0].material).not.toBe(face.material);
    copy.dispose();
    shallow.dispose();
    expect(face.geometry.native.disposed).toBe(false);
    plane.normal.set(0, 0, 0);
    expect(() => guide.updateMatrixWorld()).toThrow(RangeError);
    expect(guide.position.y).toBe(2);
  } finally {
    guide.dispose();
    expect(face.geometry.native.disposed).toBe(true);
    expect(face.material.native.disposed).toBe(true);
  }
});

it("matches recorded skeleton positions and both joint colors while keeping the rig independent", () => {
  const fixture = recorded(
    new URL("./skeleton-guide-colors.test.mjs", import.meta.url),
  );
  const root = new F.Group(),
    arm = new F.Bone(),
    hand = new F.Bone(),
    tip = new F.Bone();
  root.add(arm);
  arm.add(hand);
  hand.add(tip);
  hand.position.set(1, 2, 3);
  tip.position.set(-1, 0, 4);
  const helper = new F.SkeletonHelper(root);
  expect(helper.bones).toEqual([arm, hand, tip]);
  expect(helper.isSkeletonHelper).toBe(true);
  const reference = fixture("defaults");
  expect([...helper.geometry.attributes.position.array]).toEqual([
    ...reference.positions,
  ]);
  expect([...helper.geometry.attributes.color.array]).toEqual([
    ...reference.colors,
  ]);
  const copy = helper.clone();
  helper.setColors(new F.Color(0.2, 0.4, 0.6), new F.Color(0.3, 0.5, 0.7));
  hand.position.set(0, 3, -1);
  root.position.set(-2, 3, 4);
  const scene = new F.Scene();
  scene.position.x = 7;
  scene.add(helper);
  scene.updateMatrixWorld();
  const updated = fixture("recolored");
  expect([...helper.geometry.attributes.position.array]).toEqual([
    ...updated.positions,
  ]);
  expect([...helper.geometry.attributes.color.array]).toEqual([
    ...updated.colors,
  ]);
  expect([...copy.geometry.attributes.color.array]).toEqual([
    ...reference.colors,
  ]);
  expect(helper.matrixWorld.elements[12]).toBe(-2);
  expect(helper.native.geometry.positions).toEqual(
    helper.geometry.attributes.position.array,
  );
  expect(helper.native.geometry.colors[0]).toBeCloseTo(0.2);
  expect(copy.root).toBe(root);
  expect(copy.material).not.toBe(helper.material);
  const attr = helper.geometry.attributes.position,
    version = attr.version;
  helper.updateMatrixWorld();
  expect(attr.version).toBe(version);
  const invalid = new F.Color();
  invalid.r = Number.MAX_VALUE;
  expect(() => helper.setColors(invalid, 0)).toThrow(/finite/);
  helper.dispose();
  copy.dispose();
  expect(arm.parent).toBe(root);
});

it("resizes skeleton links as joints are added and removed without bridging unrelated groups", () => {
  const root = new F.Bone();
  const helper = new F.SkeletonHelper(root);
  expect(helper.geometry.attributes.position.count).toBe(0);
  const joint = new F.Bone(),
    child = new F.Bone(),
    separator = new F.Group();
  root.add(joint);
  joint.position.set(3, 0, 0);
  joint.add(separator);
  separator.add(child);
  helper.update();
  expect(helper.bones).toHaveLength(3);
  expect([...helper.geometry.attributes.position.array]).toEqual([
    3, 0, 0, 0, 0, 0,
  ]);
  root.remove(joint);
  helper.update();
  expect(helper.geometry.attributes.position.count).toBe(0);
  expect(helper.geometry.boundingSphere.radius).toBe(0);
  helper.dispose();
  root.scale.x = 0;
  expect(() => new F.SkeletonHelper(root)).toThrow(/invertible/);
});
