import { expect, it } from "vitest";
import {
  BufferAttribute,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  ShaderInstanceBindings,
  beginShaderDrawUpdates,
  buildRenderList,
  resolveShaderAttributeReference,
  setShaderDrawHooks,
  type ShaderInstanceSource,
  Texture,
} from "../src/index.js";

function matrix(count = 2, repeat = 1) {
  const array = new Float32Array(count * 16);
  for (let i = 0; i < count; i++)
    for (const c of [0, 5, 10, 15]) array[i * 16 + c] = 1;
  return new InterleavedStream(array, 16, "instance", repeat);
}
it("tracks completed matrices across views, explicit counts and repeated instance records", () => {
  const data = matrix(2, 2),
    colors = new BufferAttribute(
      new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]),
      3,
      true,
      "instance",
    );
  const source: ShaderInstanceSource = { matrices: data, colors, count: 4 },
    b = new NodeMaterialBuilder(),
    instances = new ShaderInstanceBindings(b, source);
  b.output.color = b.vec4(instances.color().add(instances.normal()), 1);
  b.output.positionOffset = instances
    .position()
    .subtract(instances.previousPosition());
  const mat = b.build(),
    geo = planeGeometry(),
    mesh = new Mesh(geo, mat),
    scene = new Scene(),
    r = new NullRenderer(),
    view = createFullscreenViewport(new PerspectiveCamera());
  scene.add(mesh);
  setShaderDrawHooks(mat, instances.hooks);
  const draw = (complete = true) => {
    const item = buildRenderList(scene, [])[0];
    if (item.kind !== "node") throw Error("Expected node draw");
    const frame = beginShaderDrawUpdates(r, scene)!;
    const after = frame.beforeDraw(item, view, 0);
    if (complete) after?.();
    return { item, frame };
  };
  try {
    data.array[12] = 2;
    data.array[28] = 8;
    data.markDirty();
    const { item } = draw(),
      tex = mat.getTexture("fourInstanceData0") as Texture;
    const bytes = tex.source.data!,
      v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const read = (instance: number, component: number) =>
      v.getFloat32((instance * 36 + component) * 4, true);
    expect(read(1, 12)).toBe(2);
    expect(read(2, 12)).toBe(8);
    expect(read(3, 28)).toBe(8);
    expect(read(1, 32)).toBeCloseTo(40 / 255);
    const field = () =>
      resolveShaderAttributeReference(item, "fourInstanceRecord0");
    expect(field()?.count).toBe(4);
    data.array[12] = 3;
    data.markDirty();
    source.count = 1;
    draw(false);
    expect(read(0, 12)).toBe(3);
    expect(read(0, 28)).toBe(2);
    expect(field()?.count).toBe(1);
    data.array[12] = 4;
    data.markDirty();
    const second = draw();
    expect(read(0, 28)).toBe(2);
    second.frame.beforeDraw(second.item, view, 1)?.();
    expect(read(0, 28)).toBe(2);
    source.count = 0;
    draw();
    expect(field()?.count).toBe(0);
    source.count = 4;
    draw();
    expect(read(0, 28)).toBe(4);
    colors.array[3] = 242;
    colors.markDirty();
    draw();
    expect(read(1, 32)).toBeCloseTo(242 / 255);
    const stable = tex.version;
    draw();
    expect(tex.version).toBe(stable);
    instances.dispose();
    instances.dispose();
    expect(tex.disposed).toBe(true);
    expect(() => draw()).toThrow(/Disposed/);
  } finally {
    setShaderDrawHooks(mat, null);
    instances.dispose();
    mat.dispose();
    geo.dispose();
    r.dispose();
  }
});
it("handles empty object selectors, replacement sources, source validation and missing colors", () => {
  const b = new NodeMaterialBuilder(),
    geo = planeGeometry(),
    data = matrix(1);
  let source: ShaderInstanceSource | undefined = { matrices: data };
  const inst = new ShaderInstanceBindings(b, () => source),
    scene = new Scene(),
    r = new NullRenderer(),
    view = createFullscreenViewport(new PerspectiveCamera());
  b.output.color = b.vec4(inst.color(), 1);
  const mat = b.build(),
    mesh = new Mesh(geo, mat);
  scene.add(mesh);
  setShaderDrawHooks(mat, inst.hooks);
  const draw = () => {
    const item = buildRenderList(scene, [])[0];
    if (item.kind !== "node") throw Error("Expected node draw");
    beginShaderDrawUpdates(r, scene)!.beforeDraw(item, view, 0)?.();
    return item;
  };
  try {
    expect(
      () =>
        new ShaderInstanceBindings(new ShaderGraphBuilder("screen"), source!),
    ).toThrow(/surface/);
    draw();
    const white = mat.getTexture("fourInstanceData0") as Texture;
    expect(
      new DataView(white.source.data!.buffer).getFloat32(32 * 4, true),
    ).toBe(1);
    source = undefined;
    expect(
      resolveShaderAttributeReference(draw(), "fourInstanceRecord0")?.count,
    ).toBe(0);
    for (const invalid of [
      { matrices: new InterleavedStream(new Float32Array(16), 16) },
      { matrices: new InterleavedStream(new Float32Array(12), 12, "instance") },
      { matrices: new InterleavedStream(new Uint8Array(16), 16, "instance") },
      { matrices: data, count: 2 },
      { matrices: data, count: -1 },
      { matrices: data, count: 0.5 },
      { matrices: data, colors: new BufferAttribute(new Float32Array(3), 3) },
      {
        matrices: data,
        colors: new BufferAttribute(new Float32Array(2), 2, false, "instance"),
      },
      {
        matrices: data,
        colors: new BufferAttribute(new Float32Array(0), 3, false, "instance"),
      },
    ]) {
      source = invalid;
      expect(() => draw()).toThrow(/Instance data/);
    }
    const replacement = matrix();
    source = { matrices: replacement };
    draw();
    expect(white.disposed).toBe(true);
    replacement.array[12] = Infinity;
    replacement.markDirty();
    expect(() => draw()).toThrow(/finite/);
    replacement.array[12] = 0;
    replacement.markDirty();
    expect(() => draw()).not.toThrow();
    const unused = new NodeMaterialBuilder();
    unused.output.color = unused.constant([0, 0, 0, 1]);
    const plain = unused.build();
    try {
      mesh.material = plain;
      setShaderDrawHooks(plain, inst.hooks);
      expect(() => draw()).not.toThrow();
    } finally {
      setShaderDrawHooks(plain, null);
      plain.dispose();
    }
  } finally {
    setShaderDrawHooks(mat, null);
    inst.dispose();
    mat.dispose();
    geo.dispose();
    r.dispose();
  }
});
