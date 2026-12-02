import { expect, it } from "vitest";
import {
  ArrayElementNode,
  ConvertNode,
  FlipNode,
  float,
  JoinNode,
  SetNode,
  SplitNode,
  vec2,
  vec4,
} from "three/tsl";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  ShaderStorageBuffer,
  ShaderStructType,
  shaderArrayElementNode,
  shaderConvertNode,
  shaderFlipNode,
  shaderFloat,
  shaderJoinNode,
  shaderMemberNode,
  shaderSetNode,
  shaderSplitNode,
  shaderStorageElementNode,
  shaderVec2,
  shaderVec3,
  shaderVec4,
} from "../src/index.js";
function screenBuilder() {
  return new ShaderGraphBuilder("screen");
}

it("mirrors the r187 structural class constructor contracts", () => {
  const node = float(0.5);
  expect(new ConvertNode(node, "vec3|color").convertTo).toBe("vec3|color");
  expect(new SplitNode(node).components).toBe("x");
  expect(new SplitNode(node, "yzw").components).toBe("yzw");
  expect(new SplitNode(vec4(), "yzw").getVectorLength()).toBe(4);
  expect(new FlipNode(node, "xz").components).toBe("xz");
  const joined = new JoinNode([float(0.25), vec2(0.4, 0.75)]);
  expect(joined.nodes).toHaveLength(2);
  const set = new SetNode(vec4(), "xy", vec2());
  expect(set.components).toBe("xy");
  const index = float(1);
  const element = new ArrayElementNode(node, index);
  expect(element.node).toBe(node);
  expect(element.indexNode).toBe(index);
  expect(element.isArrayElementNode).toBe(true);
});

it("types and validates the structural graph helpers", () => {
  const b = screenBuilder();
  const table = [shaderVec4(b, 1, 0, 0, 1), shaderVec4(b, 0, 1, 0, 1)];
  expect(b.typeOf(shaderArrayElementNode(b, table, b.constant(1)))).toBe(
    "vec4",
  );

  const source = shaderVec4(b, 0.3, 0.6, 0.9, 0.5);
  expect(b.typeOf(shaderConvertNode(b, source, "vec3|color"))).toBe("vec3");

  expect(b.typeOf(shaderSplitNode(b, source, "yzw"))).toBe("vec3");
  expect(b.typeOf(shaderSplitNode(b, shaderVec3(b, 0.2, 0.4, 0.6)))).toBe(
    "float",
  );
  expect(b.typeOf(shaderSplitNode(b, shaderFloat(b, 0.5), "x"))).toBe("float");

  expect(b.typeOf(shaderFlipNode(b, shaderVec3(b, 0.2, 0.4, 0.6), "xz"))).toBe(
    "vec3",
  );
  // `"zx"` is not a set: r187 only flips z, the next matching xyzw letter.
  expect(b.typeOf(shaderFlipNode(b, shaderVec3(b, 0.2, 0.4, 0.6), "zx"))).toBe(
    "vec3",
  );
  expect(b.typeOf(shaderFlipNode(b, shaderFloat(b, 0.25), "x"))).toBe("float");
  expect(b.typeOf(shaderFlipNode(b, shaderVec2(b, 0.25, 0.75), "y"))).toBe(
    "vec2",
  );
  expect(
    b.typeOf(shaderFlipNode(b, shaderVec4(b, 0.25, 0.5, 0.75, 1), "w")),
  ).toBe("vec4");
  expect(() => shaderFlipNode(b, shaderFloat(b, 1), "")).toThrow(/xyzw/);
  expect(() => shaderFlipNode(b, shaderFloat(b, 1), "q")).toThrow(/xyzw/);
  expect(() => shaderFlipNode(b, b.mat2(1), "x")).toThrow(/scalar or vector/);

  expect(b.typeOf(shaderJoinNode(b, [0.25, shaderVec2(b, 0.4, 0.75)]))).toBe(
    "vec3",
  );
  expect(
    b.typeOf(shaderJoinNode(b, [shaderVec2(b, 1, 2), shaderVec2(b, 3, 4)])),
  ).toBe("vec4");
  expect(
    b.typeOf(shaderJoinNode(b, [shaderVec3(b, 1, 2, 3), shaderFloat(b, 4)])),
  ).toBe("vec4");
  expect(b.typeOf(shaderJoinNode(b, [shaderFloat(b, 0.5)]))).toBe("float");
  expect(b.typeOf(shaderJoinNode(b, [0.25, 0.5], "vec2"))).toBe("vec2");
  expect(() => shaderJoinNode(b, [])).toThrow(/at least one/);
  expect(() => shaderJoinNode(b, [b.mat2(1)])).toThrow(/scalars or vectors/);
  expect(() => shaderJoinNode(b, [0.25, 0.5], "vec3")).toThrow(/total 2 lanes/);
  expect(() => shaderJoinNode(b, [0.25, 0.5], "float")).toThrow(
    /total 2 lanes/,
  );

  const surface = new NodeMaterialBuilder();
  const type = new ShaderStructType({ extent: "vec2", weight: "float" });
  const record = type.create(surface, {
    extent: surface.vec2(0.2, 0.5),
    weight: surface.constant(0.8),
  });
  expect(surface.typeOf(shaderMemberNode(record, "extent"))).toBe("vec2");
  expect(surface.typeOf(shaderMemberNode(record, "weight"))).toBe("float");
  expect(() => shaderMemberNode(record, "depth")).toThrow(
    /Unknown shader struct field/,
  );

  expect(
    b.typeOf(
      shaderSetNode(
        b,
        shaderVec4(b, 0.1, 0.2, 0.3, 0.4),
        "xy",
        shaderVec2(b, 0.7, 0.9),
      ),
    ),
  ).toBe("vec4");
  expect(
    b.typeOf(
      shaderSetNode(
        b,
        shaderVec4(b, 0.1, 0.2, 0.3, 0.4),
        "zw",
        shaderVec2(b, 0.7, 0.9),
      ),
    ),
  ).toBe("vec4");
  expect(
    b.typeOf(shaderSetNode(b, shaderFloat(b, 0.1), "x", shaderFloat(b, 0.7))),
  ).toBe("float");
  expect(
    b.typeOf(
      shaderSetNode(
        b,
        shaderVec3(b, 0.1, 0.2, 0.3),
        "yz",
        shaderVec2(b, 0.7, 0.9),
      ),
    ),
  ).toBe("vec3");
  expect(
    b.typeOf(
      shaderSetNode(b, shaderVec3(b, 0.1, 0.2, 0.3), "y", shaderFloat(b, 0.7)),
    ),
  ).toBe("vec3");
  expect(
    b.typeOf(
      shaderSetNode(b, shaderVec2(b, 0.1, 0.2), "y", shaderFloat(b, 0.7)),
    ),
  ).toBe("vec2");
  expect(() =>
    shaderSetNode(b, shaderVec4(b, 1, 2, 3, 4), "xw", shaderVec2(b, 1, 2)),
  ).toThrow(/contiguous/);
  expect(() => shaderSetNode(b, shaderVec4(b, 1, 2, 3, 4), "", 1)).toThrow(
    /name xyzw/,
  );
  expect(() =>
    shaderSetNode(b, shaderVec4(b, 1, 2, 3, 4), "xy", shaderVec3(b, 1, 2, 3)),
  ).toThrow(/one lane per named component/);
  expect(() => shaderSetNode(b, b.mat2(1), "x", shaderFloat(b, 1))).toThrow(
    /scalar or vector/,
  );

  const words = new ShaderStorageBuffer("float", 2);
  words.data.set([0.2, 0.5]);
  const storage = shaderStorageElementNode(surface, "words", "float", 2, 1);
  expect(surface.typeOf(storage)).toBe("float");
  surface.output.color = surface.vec4(storage, 0, 0, 1);
  expect(() => surface.graph()).not.toThrow();
  expect(() =>
    shaderStorageElementNode(surface, "words", "mat3", 2, 1),
  ).toThrow(/numeric scalar or vector/);


  const composed = screenBuilder();
  composed.output.color = composed.vec4(
    shaderArrayElementNode(
      composed,
      [shaderVec4(composed, 1, 0, 0, 1), shaderVec4(composed, 0, 1, 0, 1)],
      composed.constant(0),
    ).swizzle("x"),
    shaderFlipNode(composed, shaderVec2(composed, 0.25, 0.5), "x").swizzle("x"),
    shaderJoinNode(composed, [0.25, 0.5], "vec2").swizzle("y"),
    shaderSetNode(
      composed,
      shaderVec4(composed, 0.1, 0.2, 0.3, 0.4),
      "w",
      shaderFloat(composed, 0.9),
    ).swizzle("w"),
  );
  expect(() => composed.graph()).not.toThrow();
});
