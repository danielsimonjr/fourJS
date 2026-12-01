import { Fn, float, int, uint, vec2, vec4, ivec2, uvec2 } from "three/tsl";

const updates = [
  "increment",
  "decrement",
  "incrementBefore",
  "decrementBefore",
];

// Capture the initial value, update result, and final first and last lanes.
export function variableCases(sample) {
  const rows = [];
  for (const op of updates) {
    for (const [type, value] of [
      ["float", -3.75],
      ["vec2", 2.25],
      ["int", -7.25],
      ["uint", 9.75],
      ["ivec2", -9.75],
      ["uvec2", 7.75],
    ]) {
      const integral = type.startsWith("u") || type.startsWith("i");
      const start = integral ? Math.trunc(value) : value;
      const delta = op.startsWith("increment") ? 1 : -1;
      const changed = start + delta;
      const result = op.endsWith("Before") ? changed : Math.trunc(start);
      const last = type.endsWith("vec2") ? start + 4 + delta : changed;
      const expected = [start, result, changed, last].reduce(
        (word, lane, i) => word | ((lane * 4 + 120) << (8 * i)),
        0,
      );
      rows.push([op + " " + type, sample(op, type), expected, value]);
    }
  }
  return rows;
}

export function threeVariableSample(source, op, type) {
  return Fn(() => {
    const input = type.endsWith("vec2")
      ? { vec2, ivec2, uvec2 }[type](source, source.add(4))
      : { float, int, uint }[type](source);
    const local = input.toVar();
    const before = (type.endsWith("vec2") ? local.x : local).toConst();
    const result = local[op]().toConst();
    const returned =
      type.endsWith("vec2") && op.endsWith("Before") ? result.x : result;
    return vec4(
      float(before),
      float(returned),
      float(type.endsWith("vec2") ? local.x : local),
      float(type.endsWith("vec2") ? local.y : local),
    )
      .mul(4)
      .add(120);
  })();
}

export function nativeVariableSample(b, source, op, type) {
  let initial = type.endsWith("vec2") ? b.vec2(source, source.add(4)) : source;
  if (type.startsWith("i") || type.startsWith("u"))
    initial = b.packed("to" + type[0].toUpperCase() + type.slice(1), initial);
  const local = b.variable(initial);
  const before = local.value;
  const result = local[op]();
  const lane = (node, c) => {
    if (b.typeOf(node).endsWith("vec2")) node = node.swizzle(c);
    const t = b.typeOf(node);
    return t === "float" ? node : b.packed(t + "ToFloat", node);
  };
  return b
    .vec4(
      lane(before, "x"),
      lane(result, "x"),
      lane(local.value, "x"),
      lane(local.value, "y"),
    )
    .multiply(4)
    .add(120);
}
