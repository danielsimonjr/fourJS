import { expect, it } from "vitest";
import { Uniform, UniformsGroup, UniformsUtils, Vector3 } from "three";
import { NodeMaterialBuilder, MaterialUniformGroup } from "../src/index.js";
function material() {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    b.uniform("tint", "vec3").multiply(b.uniform("gain", "float")),
    1,
  );
  return b.build();
}
it("retains shared edits and independent cloned values like r187 uniforms", () => {
  const a = material(),
    b = material(),
    g = new MaterialUniformGroup().add("gain", "float", 1),
    threeValue = new Uniform(new Vector3(1, 0.5, 0)),
    r = new UniformsGroup().add(threeValue),
    copy = r.clone();
  try {
    const detach = g.bind(a);
    g.bind(b);
    g.add("tint", "vec3", [1, 0.5, 0]);
    const cloned = g.clone();
    const c = material();
    cloned.bind(c);
    g.set("tint", [0.25, 0.125, 0.75]);
    threeValue.value.set(0.25, 0.125, 0.75);
    expect(a.getUniform("tint")).toBe(b.getUniform("tint"));
    expect([...a.getUniform("tint")]).toEqual(threeValue.value.toArray());
    expect([...c.getUniform("tint")]).toEqual(
      (copy.uniforms[0] as Uniform<Vector3>).value.toArray(),
    );
    a.setUniform("gain", 0.5);
    expect(b.getUniform("gain")[0]).toBe(0.5);
    detach();
    g.bind(a);
    detach();
    g.set("gain", 0.25);
    expect(a.getUniform("gain")[0]).toBe(0.25);
    const other = new MaterialUniformGroup().add("gain", "float", 0.125);
    other.bind(a);
    g.unbind(a);
    expect(a.getUniform("gain")[0]).toBe(0.125);
    other.dispose();
    cloned.dispose();
    c.dispose();
    expect(g.remove("tint")).toBe(true);
    expect(g.remove("tint")).toBe(false);
    g.bind(b)();
    g.unbind(b);
  } finally {
    a.dispose();
    b.dispose();
    g.dispose();
    r.dispose();
    copy.dispose();
  }
});
it("refuses incompatible additions and attachments before changing existing material values", () => {
  const a = material(),
    b = material(),
    g = new MaterialUniformGroup().add("gain", "float", 0.5);
  g.bind(a);
  try {
    expect(() => g.add("tint", "vec2", [1, 1])).toThrow();
    expect(() => g.add("gain", "float", 2)).toThrow();
    expect(() => g.add("new", "bad" as "float", 1)).toThrow();
    expect(() => g.set("unknown", 1)).toThrow();
    expect(() => g.set("gain", [])).toThrow();
    expect(() => g.set("gain", Infinity)).toThrow();
    const invalid = new MaterialUniformGroup()
      .add("gain", "float", 0.8)
      .add("tint", "vec2", [1, 2]);
    expect(() => invalid.bind(b)).toThrow();
    expect(b.getUniform("gain")[0]).toBe(0);
    invalid.dispose();
    expect(() =>
      b.bindUniformStorage("unknown", new Float32Array(1)),
    ).toThrow();
    expect(() => b.bindUniformStorage("gain", new Float32Array(2))).toThrow();
    b.dispose();
    expect(() => g.bind(b)).toThrow();
  } finally {
    g.dispose();
    a.dispose();
    b.dispose();
  }
  expect(() => g.clone()).toThrow();
});

it("copies compatible values without borrowing storage and validates before writing", () => {
  const target = material();
  const values = new MaterialUniformGroup().add("gain", "float", 0.25);
  try {
    values.copyTo(target);
    values.set("gain", 0.5);
    expect(target.getUniform("gain")[0]).toBe(0.25);
    values.add("missing", "float", 1);
    expect(() => values.copyTo(target)).toThrow();
    expect(target.getUniform("gain")[0]).toBe(0.25);
    values.remove("missing");
    values.copyTo(target);
    expect(target.getUniform("gain")[0]).toBe(0.5);
    target.dispose();
    expect(() => values.copyTo(target)).toThrow();
  } finally {
    values.dispose();
    target.dispose();
  }
  expect(() => values.copyTo(target)).toThrow();
});

it("merges typed snapshots with r187 UniformsUtils precedence and independent vector storage", () => {
  const defaults = new MaterialUniformGroup()
    .add("gain", "float", 0.5)
    .add("tint", "float", 1);
  const override = new MaterialUniformGroup().add("tint", "vec3", [1, 0.25, 0]);
  const source = material(),
    target = material(),
    cloned = material();
  override.bind(source);
  const tint = new Vector3(1, 0.25, 0);
  const table = { tint: { value: tint } };
  const reference = UniformsUtils.merge([
    { gain: { value: 0.5 }, tint: { value: 1 } },
    table,
  ]);
  const snapshot = UniformsUtils.clone(table);
  const merged = MaterialUniformGroup.merge([defaults, override]),
    clone = override.clone();
  try {
    merged.bind(target);
    clone.bind(cloned);
    source.setUniform("tint", [0, 1, 0]);
    tint.set(0, 1, 0);
    defaults.set("gain", 2);
    expect(target.getUniform("gain")[0]).toBe(reference.gain.value);
    expect([...target.getUniform("tint")]).toEqual(
      reference.tint.value.toArray(),
    );
    expect([...cloned.getUniform("tint")]).toEqual(
      snapshot.tint.value.toArray(),
    );
    merged.set("tint", [0, 0, 1]);
    expect([...source.getUniform("tint")]).toEqual(tint.toArray());
    expect([...cloned.getUniform("tint")]).toEqual([1, 0.25, 0]);
    expect([...target.getUniform("tint")]).toEqual([0, 0, 1]);
  } finally {
    for (const group of [defaults, override, merged, clone]) group.dispose();
    for (const m of [source, target, cloned]) m.dispose();
  }
});

it("leaves live borrowers intact on failed merges and empty snapshots", () => {
  const target = material(),
    source = new MaterialUniformGroup().add("gain", "float", 0.5);
  const empty = MaterialUniformGroup.merge([]);
  const disposed = source.clone();
  disposed.dispose();
  source.bind(target);
  try {
    const original = target.getUniform("gain");
    expect(() => MaterialUniformGroup.merge([source, disposed])).toThrow(
      /disposed/,
    );
    // A borrower can also write to its live Float32Array directly.
    original[0] = Infinity;
    expect(() => MaterialUniformGroup.merge([source])).toThrow(/finite/);
    expect(original[0]).toBe(Infinity);
    source.set("gain", 0.5);
    empty.copyTo(target);
    expect(target.getUniform("gain")).toBe(original);
    expect(original[0]).toBe(0.5);
    source.set("gain", 0.25);
    expect(original[0]).toBe(0.25);
  } finally {
    source.dispose();
    empty.dispose();
    target.dispose();
  }
});
