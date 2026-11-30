import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Plane, Vector3 } from "@fourjs/math";
import {
  Bone,
  MorphWeights,
  PoseBuffer,
  Scene,
  Skeleton,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  Mesh,
  ClippingGroup,
  buildRenderList,
  buildInterpolatedRenderList,
  setMaterialClippingPlanes,
} from "../src/index.js";

const plane = () => new Plane(new Vector3(1, 0, 0), 0);
function prepare(g: BufferGeometry) {
  const material = new UnlitMaterial(),
    scene = new Scene(),
    mesh = new Mesh(g, material);
  scene.add(mesh);
  const build = () => {
    resolveWorldTransforms(scene);
    return buildRenderList(scene, [])[0];
  };
  return { material, scene, mesh, build };
}
it("interpolates the vertex streams at a world-space plane and reuses the output as vertices move", () => {
  const g = new BufferGeometry({
    mode: "lines",
    positions: Float32Array.of(-1, 0, 0, 1, 0, 0),
    uvs: Float32Array.of(0, 0, 1, 0),
    colors: Float32Array.of(0, 0, 0, 1, 1, 1, 1, 1),
  });
  const { material, mesh, build } = prepare(g),
    p = plane(),
    planes = [p];
  mesh.position.x = 0.25;
  const clip = setMaterialClippingPlanes(material, planes);
  expect(() => setMaterialClippingPlanes(material, planes)).toThrow();
  const output = build().geometry,
    version = output.version;
  expect(Array.from(output.positions)).toEqual([-0.25, 0, 0, 1, 0, 0]);
  expect(output.uvs![0]).toBe(0.375);
  expect(output.colors![0]).toBe(0.375);
  expect(build().geometry.version).toBe(version);
  p.constant = -0.5;
  expect(build().geometry).toBe(output);
  expect(output.positions[0]).toBe(0.25);
  p.normal.set(0, 0, 0);
  expect(build).toThrow(/nonzero/);
  planes.length = 0;
  expect(build().geometry).toBe(g);
  clip.dispose();
  expect(output.disposed).toBe(true);
  expect(build().geometry).toBe(g);
  expect(() =>
    setMaterialClippingPlanes(material, [], "other" as "union"),
  ).toThrow();
});
it("keeps on-plane points and does not emit overlapping triangles for intersection clipping", () => {
  const g = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(-1, 0, 0, 0, 0, 0, 1, 0, 0),
  });
  const { material, scene, build } = prepare(g);
  const c = setMaterialClippingPlanes(material, [plane()]);
  expect(Array.from(build().geometry.positions)).toEqual([0, 0, 0, 1, 0, 0]);
  scene.overrideMaterial = new UnlitMaterial();
  expect(build().geometry).toBe(g);
  const opposite = setMaterialClippingPlanes(scene.overrideMaterial, [
    new Plane(new Vector3(-1, 0, 0), 0),
  ]);
  expect(Array.from(build().geometry.positions)).toEqual([-1, 0, 0, 0, 0, 0]);
  opposite.dispose();
  c.dispose();
  const quad = prepare(planeGeometry({ width: 2, height: 2 }));
  const region = setMaterialClippingPlanes(
    quad.material,
    [plane(), new Plane(new Vector3(0, 1, 0), 0)],
    "intersection",
  );
  const pts = quad.build().geometry.positions;
  let area = 0;
  for (let i = 0; i < pts.length; i += 9)
    area +=
      ((pts[i + 3] - pts[i]) * (pts[i + 7] - pts[i + 1]) -
        (pts[i + 6] - pts[i]) * (pts[i + 4] - pts[i + 1])) *
      0.5;
  expect(area).toBeCloseTo(3);
  region.dispose();
});
it("evaluates active morph and skin deformations before intersecting primitives", () => {
  const g = planeGeometry({ width: 2, height: 2 });
  g.positions1 = g.positions.map((v, i) => (i % 3 === 0 ? v + 4 : v));
  const { material, build, mesh, scene } = prepare(g);
  const clip = setMaterialClippingPlanes(material, [plane()]);
  const weights = mesh.addComponent(new MorphWeights(1)).weights;
  weights[0] = 1;
  expect(
    Math.min(...build().geometry.positions.filter((_, i) => i % 3 === 0)),
  ).toBe(3);
  g.joints = new Uint16Array(g.vertexCount * 4);
  g.weights = new Float32Array(g.vertexCount * 4).map((_, i) =>
    i % 4 === 0 ? 1 : 0,
  );
  const bone = new Bone();
  mesh.skeleton = new Skeleton([bone]);
  scene.add(bone);
  bone.position.x = -4;
  const item = build();
  expect(item.kind).toBe("unlit");
  expect(
    Math.min(...item.geometry.positions.filter((_, i) => i % 3 === 0)),
  ).toBe(0);
  weights[0] = 0;
  expect(build().geometry.vertexCount).toBe(0);
  clip.dispose();
});

it.each(["unlit", "standard"] as const)(
  "clips independent tangent poses once for %s surfaces, retaining handedness",
  (kind) => {
    const positions = Float32Array.of(-1, 0, 0, 1, 0, 0);
    const geometry = new BufferGeometry({
      mode: "lines",
      positions,
      tangents: Float32Array.of(1, 0, 0, -1, 1, 0, 0, -1),
      tangents1: Float32Array.of(0, 1, 0, 0, 1, 0),
      extraMorphTargets: [
        { positions, tangents: Float32Array.of(0, 0, 1, 0, 0, 1) },
      ],
    });
    const material =
      kind === "unlit" ? new UnlitMaterial() : new StandardMaterial();
    const scene = new Scene();
    const mesh = new Mesh(geometry, material);
    mesh.addComponent(new MorphWeights([0.5, 0.25]));
    scene.add(mesh);
    const clip = setMaterialClippingPlanes(material, [plane()]);
    const item = buildRenderList(scene, [])[0];
    expect(item.kind).toBe(kind);
    expect(Array.from(item.geometry.positions)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(Array.from(item.geometry.tangents!)).toEqual([
      0.25, 0.5, 0.25, -1, 0.25, 0.5, 0.25, -1,
    ]);
    clip.dispose();
  },
);

it("inherits world planes through nested groups, combines intersection planes, and keeps caster policies independent", () => {
  const points = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0),
  });
  const { scene, mesh, material } = prepare(points);
  const outer = new ClippingGroup(),
    inner = new ClippingGroup(),
    sibling = new Mesh(points, material);
  sibling.renderOrder = 1;
  scene.add(outer, sibling);
  outer.add(inner);
  inner.add(mesh);
  outer.clippingPlanes = [plane()];
  inner.clippingPlanes = [new Plane(new Vector3(0, 1, 0), 0)];
  outer.clipIntersection = inner.clipIntersection = true;
  inner.clipShadows = true;
  const items = () => {
    resolveWorldTransforms(scene);
    return buildRenderList(scene, []);
  };
  const draw = () => items()[0];
  expect(draw().geometry.vertexCount).toBe(3);
  expect(draw().shadowDraw?.geometry.vertexCount).toBe(2);
  expect(items()[1].geometry).toBe(points);
  outer.clipIntersection = false;
  expect(draw().geometry.vertexCount).toBe(1);
  inner.clippingEnabled = false;
  expect(draw().geometry.vertexCount).toBe(2);
  expect(draw().shadowDraw?.geometry).toBe(points);
  outer.clipShadows = true;
  expect(draw().shadowDraw).toBeUndefined();
  outer.position.set(2, 0, 0);
  expect(draw().geometry.vertexCount).toBe(4);
  outer.planeSpace = "local";
  expect(draw().geometry.vertexCount).toBe(2);
  const poses = new PoseBuffer();
  poses.track(outer);
  poses.capture();
  outer.position.set(8, 0, 0);
  poses.capture();
  expect(
    buildInterpolatedRenderList(scene, poses, 0.5, [])[0].geometry.vertexCount,
  ).toBe(2);
  const output = draw().geometry;
  inner.dispose();
  outer.dispose();
  expect(output.disposed).toBe(true);
  expect(draw().geometry).toBe(points);
});

it("retains morph deformation on full casters behind a clipped color draw", () => {
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.positions1 = geometry.positions.map((v, i) =>
    i % 3 === 0 ? v + 2 : v,
  );
  const { scene, mesh } = prepare(geometry);
  const group = new ClippingGroup();
  group.clippingPlanes = [new Plane(new Vector3(1, 0, 0), -2)];
  scene.add(group);
  group.add(mesh);
  mesh.addComponent(new MorphWeights(1)).weights[0] = 1;
  resolveWorldTransforms(scene);
  const item = buildRenderList(scene, [])[0];
  const xs = (g: BufferGeometry) =>
    Array.from(g.positions).filter((_, i) => i % 3 === 0);
  expect(Math.min(...xs(item.geometry))).toBe(2);
  expect(Math.min(...xs(item.shadowDraw!.geometry))).toBe(1);
  group.dispose();
});

it("clips each group independently and retains unclipped shadow intervals", () => {
  const g = new BufferGeometry({
    mode: "lines",
    positions: Float32Array.of(-2, 0, 0, 2, 0, 0, -1, 1, 0, 1, 1, 0),
  });
  const m = new UnlitMaterial(),
    mesh = new Mesh(g, [m]),
    group = new ClippingGroup();
  g.addGroup(0, 2, 4);
  g.addGroup(0, 2);
  g.addGroup(2, 2);
  group.clippingPlanes = [plane()];
  group.add(mesh);
  const items = buildRenderList(group, []);
  expect(items.map((i) => [...i.geometry.positions])).toEqual([
    [0, 0, 0, 2, 0, 0],
    [0, 1, 0, 1, 1, 0],
  ]);
  expect(items.map((i) => i.drawCount)).toEqual([undefined, undefined]);
  expect(items.map((i) => i.shadowDraw?.drawStart)).toEqual([0, 2]);
  g.groups[1].start = 2;
  expect(buildRenderList(group, [])[0].geometry.positions[1]).toBe(1);
  group.dispose();
  g.dispose();
  m.dispose();
});
