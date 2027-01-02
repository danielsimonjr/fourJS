import { afterEach, describe, expect, it, vi } from "vitest";
import {
  abs,
  add,
  nativeTslNode,
  ceil,
  cos,
  div,
  equal,
  exp,
  float,
  floor,
  fract,
  greaterThan,
  greaterThanEqual,
  lessThan,
  lessThanEqual,
  log,
  max,
  min,
  mix,
  mod,
  mul,
  negate,
  notEqual,
  pow,
  select,
  sign,
  sin,
  sqrt,
  sub,
  tan,
  uv,
  vec2,
  vec3,
  type TslNode,
} from "../src/compat/tsl.js";
import {
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  NearestFilter,
  type Texture,
} from "../src/compat/texture.js";
import {
  materialXConstant,
  materialXExpression,
} from "../src/compat/addons/loaders/materialx/MaterialXConstant.js";
import { MaterialXDocument } from "../src/compat/addons/loaders/materialx/MaterialXDocument.js";
import {
  compileNodeFromRegistry,
  createMaterialXCompileRegistry,
} from "../src/compat/addons/loaders/materialx/compile/MaterialXCompileRegistry.js";
import { createStrictInterfaceValidator } from "../src/compat/addons/loaders/materialx/MaterialXInterfaceValidation.js";
import { MaterialXLog } from "../src/compat/addons/loaders/materialx/MaterialXLog.js";
import { MtlXLibrary } from "../src/compat/addons/loaders/materialx/MaterialXNodeLibrary.js";
import { resolveNodeDef } from "../src/compat/addons/loaders/materialx/MaterialXNodeDefs.js";
import {
  toBooleanNode,
  toVec3Channels,
} from "../src/compat/addons/loaders/materialx/MaterialXUtils.js";
import { parseMaterialXNodeTree } from "../src/compat/addons/loaders/materialx/parse/MaterialXParser.js";

const fold = (node: TslNode | undefined) => {
  if (!node) throw new Error("expected a node");
  return materialXConstant(node);
};

describe("MaterialX node references", () => {
  it("evaluates both orders of a nonuniform texture placement", () => {
    const inputs = {
      texcoord: vec2(5, 9),
      pivot: vec2(1, 1),
      scale: vec2(2, 4),
      offset: vec2(1, 2),
    };
    expect(
      fold(MtlXLibrary.place2d({ ...inputs, operationorder: float(0) })),
    ).toEqual([2, 1]);
    expect(
      fold(MtlXLibrary.place2d({ ...inputs, operationorder: float(1) })),
    ).toEqual([2.5, 2.5]);
  });

  it("selects a complete overload when two signatures share an output type", () => {
    const validator = createStrictInterfaceValidator();
    expect(
      validator.validateNode({
        category: "dotproduct",
        type: "float",
        inputs: [
          { name: "in1", type: "vector3" },
          { name: "in2", type: "vector3" },
        ],
      }),
    ).toBe(true);
  });

  it("rejects inputs from different overloads when the output type is omitted", () => {
    const validator = createStrictInterfaceValidator();
    expect(
      validator.validateNode({
        category: "dotproduct",
        inputs: [
          { name: "in1", type: "vector2" },
          { name: "in2", type: "vector3" },
        ],
      }),
    ).toBe(false);
  });

  it("treats a negative scalar and a negative expression as true", () => {
    expect(fold(toBooleanNode(-1))).toEqual([1]);
    expect(fold(toBooleanNode(float(-1)))).toEqual([1]);
  });

  it("compiles anonymous constants independently", () => {
    const doc = new MaterialXDocument();
    const tree = doc.parse(`<materialx>
      <constant type="float"><input name="value" type="float" value="1" /></constant>
      <constant type="float"><input name="value" type="float" value="2" /></constant>
    </materialx>`);
    expect(tree.nodes.map((node) => fold(doc.parseNode(node)))).toEqual([
      [1],
      [2],
    ]);
  });

  it("recompiles dependent output after replacing a named node", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <constant name="value" type="float"><input name="value" type="float" value="1" /></constant>
      <nodegraph name="graph">
        <add name="sum" type="float">
          <input name="in1" type="float" nodename="value" />
          <input name="in2" type="float" value="2" />
        </add>
        <output name="out" type="float" nodename="sum" />
      </nodegraph>
    </materialx>`);
    expect(fold(doc.getGraphOutput("graph"))).toEqual([3]);
    const replacement = doc.getMaterialXNode("value")!;
    doc.addMaterialXNode("value", {
      ...replacement,
      inputs: [{ ...replacement.inputs[0], value: "4" }],
    });
    expect(fold(doc.getGraphOutput("graph"))).toEqual([6]);
  });

  it("selects a named split output and applies authored channel order", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx><nodegraph name="graph">
      <constant name="color" type="color3">
        <input name="value" type="color3" value="1, 2, 3" />
      </constant>
      <separate3 name="split" type="multioutput">
        <input name="in" type="color3" nodename="color" />
      </separate3>
      <output name="green" type="float" nodename="split" output="outg" />
      <output name="reverse" type="color3" nodename="color" channels="bgr" />
    </nodegraph></materialx>`);
    expect(fold(doc.getGraphOutput("graph", "green"))).toEqual([2]);
    expect(fold(doc.getGraphOutput("graph", "reverse"))).toEqual([3, 2, 1]);
  });

  it("resolves archive resources using the document file prefix", () => {
    const archiveResolver = vi.fn((uri: string) =>
      uri === "textures/albedo.png"
        ? {
            url: "packed/albedo.png",
            readBytes: () => Promise.resolve(new Uint8Array()),
          }
        : undefined,
    );
    const doc = new MaterialXDocument({ archiveResolver });
    doc.parse('<materialx fileprefix="textures/" />');
    expect(doc.resolveTextureURI("albedo.png")).toBe("packed/albedo.png");
    expect(archiveResolver).toHaveBeenCalledExactlyOnceWith(
      "textures/albedo.png",
    );
  });
});

describe("MaterialX constant folding", () => {
  const two = () => float(2);
  it.each<[string, () => TslNode, number[]]>([
    ["abs", () => abs(float(-3)), [3]],
    ["ceil", () => ceil(float(1.2)), [2]],
    ["floor", () => floor(float(-1.2)), [-2]],
    ["fract", () => fract(float(-1.25)), [0.75]],
    ["sqrt", () => sqrt(float(9)), [3]],
    ["sin", () => sin(float(0)), [0]],
    ["cos", () => cos(float(0)), [1]],
    ["tan", () => tan(float(0)), [0]],
    ["exp", () => exp(float(0)), [1]],
    ["log", () => log(float(1)), [0]],
    ["negate", () => negate(float(2)), [-2]],
    ["add", () => add(vec3(1, 2, 3), two()), [3, 4, 5]],
    ["subtract", () => sub(two(), vec3(1, 2, 3)), [1, 0, -1]],
    ["multiply", () => mul(vec2(3, 4), two()), [6, 8]],
    ["divide", () => div(vec2(3, 4), two()), [1.5, 2]],
    ["min", () => min(two(), float(5)), [2]],
    ["max", () => max(two(), float(5)), [5]],
    ["pow", () => pow(two(), float(3)), [8]],
    ["mod", () => mod(float(-1), float(3)), [2]],
    ["less", () => lessThan(float(1), two()), [1]],
    ["greater", () => greaterThan(float(1), two()), [0]],
    ["less or equal", () => lessThanEqual(two(), two()), [1]],
    ["greater or equal", () => greaterThanEqual(float(1), two()), [0]],
    ["equal", () => equal(two(), two()), [1]],
    ["not equal", () => notEqual(two(), two()), [0]],
    ["compose", () => vec2(add(float(1), float(1)), float(7)), [2, 7]],
    ["swizzle", () => vec3(1, 2, 3).y, [2]],
    ["mix", () => mix(vec2(0, 10), vec2(10, 20), float(0.5)), [5, 15]],
    [
      "mix of a scalar and a vector",
      () => mix(float(0), vec3(2, 4, 6), float(0.5)),
      [1, 2, 3],
    ],
    [
      "mix of a vector and a scalar",
      () => mix(vec3(2, 4, 6), float(0), float(0.5)),
      [1, 2, 3],
    ],
    ["true choice", () => select(float(1), float(4), float(5)), [4]],
    ["false choice", () => select(float(0), float(4), float(5)), [5]],
  ])("folds %s", (_name, make, expected) => {
    expect(materialXConstant(make())).toEqual(expected);
  });

  it.each<[string, () => TslNode]>([
    ["an attribute", () => uv()],
    ["a composed attribute", () => vec3(uv(), float(1))],
    ["a swizzled attribute", () => uv().x],
    ["a unary operand", () => abs(uv())],
    ["an unsupported unary operator", () => sign(float(1))],
    ["a left operand", () => add(uv(), float(1))],
    ["a right operand", () => add(float(1), uv())],
    ["a mix end", () => mix(uv(), vec2(1, 1), float(0.5))],
    ["a mix weight", () => mix(vec2(0, 0), vec2(1, 1), uv().x)],
    ["a condition", () => select(uv().x, float(1), float(2))],
    ["a non-finite result", () => div(float(1), float(0))],
  ])("does not fold %s", (_name, make) => {
    expect(materialXConstant(make())).toBeUndefined();
  });
});

describe("MaterialX node compilation", () => {
  const registry = createMaterialXCompileRegistry();
  const fallback = (type?: string) =>
    fold(compileNodeFromRegistry(registry, { category: "nope", type }));
  const literal = (value: string | undefined, type?: string) =>
    fold(
      compileNodeFromRegistry(registry, {
        category: "constant",
        inputs: [{ name: "value", value, type }, { value: "ignored" }],
      }),
    );

  it("returns a zero of the declared type for an unknown category", () => {
    expect(fallback("boolean")).toEqual([0]);
    expect(fallback("vector2")).toEqual([0, 0]);
    expect(fallback("color3")).toEqual([0, 0, 0]);
    expect(fallback("vector4")).toEqual([0, 0, 0, 1]);
    expect(fallback()).toEqual([0]);
  });

  it("expands literals to the declared or implied width", () => {
    expect(literal("true", "boolean")).toEqual([1]);
    expect(literal("1", "boolean")).toEqual([1]);
    expect(literal("0.5", "vector2")).toEqual([0.5, 0.5]);
    expect(literal("1,2")).toEqual([1, 2]);
    expect(literal("0.5", "vector3")).toEqual([0.5, 0.5, 0.5]);
    expect(literal("1,2,3")).toEqual([1, 2, 3]);
    expect(literal("0.5", "color4")).toEqual([0.5, 0.5, 0.5, 1]);
    expect(literal("1,2,3,4")).toEqual([1, 2, 3, 4]);
    expect(literal("bad")).toEqual([0]);
    expect(literal(undefined)).toEqual([0]);
  });

  it("compiles a node that has no inputs", () => {
    const node = compileNodeFromRegistry(registry, { category: "constant" });
    expect(fold(node)).toEqual([0]);
  });

  it("requires a constant integer index inside the vector", () => {
    const value = vec2(3, 4);
    expect(() => MtlXLibrary.extract({ in: value, index: float(0.5) })).toThrow(
      "constant integer index",
    );
    expect(() => MtlXLibrary.extract({ in: value, index: uv() })).toThrow(
      "constant integer index",
    );
    expect(() => MtlXLibrary.extract({ in: value, index: float(9) })).toThrow(
      "out of range",
    );
    expect(fold(MtlXLibrary.extract({ in: value }))).toEqual([3]);
  });

  it("requires a file and a resolver for an image", () => {
    const file = { name: "file", value: "a.png" };
    expect(() => MtlXLibrary.image({})).toThrow("requires a file");
    expect(() => MtlXLibrary.image({}, { inputs: [file] })).toThrow(
      "resource resolver",
    );
    const resolve = vi.fn(() => float(1));
    MtlXLibrary.image(
      {},
      {
        type: "color3",
        inputs: [file],
        attributes: { fileprefix: "maps/", colorspace: "srgb_texture" },
      },
      resolve,
    );
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        file: "maps/a.png",
        colorspace: "srgb_texture",
      }),
    );
  });

  it("uses default placement inputs", () => {
    const placed = MtlXLibrary.place2d({ texcoord: vec2(2, 3) });
    expect(fold(placed)).toEqual([2, 3]);
  });

  it("ramps from zero to one by default", () => {
    const ramp = MtlXLibrary.ramplr({ texcoord: vec2(0.25, 0) });
    const { graph, output } = materialXExpression(ramp);
    const node = graph.nodes[output];
    if (node?.kind !== "mix") throw new Error("expected a mix");
    expect(graph.nodes[node.a]).toMatchObject({ value: [0] });
    expect(graph.nodes[node.b]).toMatchObject({ value: [1] });
  });

  it("widens a short list to three channels", () => {
    expect(materialXConstant(toVec3Channels([5]))).toEqual([5, 5, 5]);
    expect(materialXConstant(toVec3Channels([5, 6]))).toEqual([5, 6, 0]);
  });

  it("falls back to the first overload for an unknown type", () => {
    expect(resolveNodeDef("add", "nothing")).toEqual(resolveNodeDef("add"));
  });

  it("defaults unnamed ports of a parsed tree", () => {
    const tree = parseMaterialXNodeTree(
      '<materialx><constant><input value="1"/><output/></constant></materialx>',
    );
    expect(tree.nodes[0].inputs[0]).toMatchObject({ name: "", type: "float" });
    expect(tree.nodes[0].outputs[0]).toMatchObject({ name: "", type: "float" });
  });
});

describe("MaterialX strict validation", () => {
  it("rejects unknown categories, ports and custom port types", () => {
    const entries = new MaterialXLog();
    const custom = createStrictInterfaceValidator(
      {
        thing: {
          category: "thing",
          inputs: { in: { name: "in", type: "float" } },
          outputs: {},
        },
      },
      entries,
    );
    expect(custom.validatePort("other", "in")).toBe(false);
    expect(custom.validatePort("thing", "missing")).toBe(false);
    expect(custom.validatePort("thing", "in", "color3")).toBe(false);
    expect(custom.validatePort("thing", "in", "float")).toBe(true);
    expect(
      custom.validateNode({
        category: "thing",
        inputs: [{ name: "zzz" }],
      }),
    ).toBe(false);
    expect(entries.entries.at(-1)?.message).toContain('node "thing" (thing)');
  });

  it("names the category when a mistyped node has no name", () => {
    const entries = new MaterialXLog();
    const validator = createStrictInterfaceValidator(undefined, entries);
    expect(validator.validateNode({ category: "add", type: "nothing" })).toBe(
      false,
    );
    expect(entries.entries.at(-1)?.message).toContain("MaterialX node add.");
  });
});

const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

const imageNode = (name: string, type: string, extra = "") =>
  `<image name="${name}" type="${type}"><input name="file" type="filename" value="${name}.png"/>${extra}</image>`;

const surface = (
  nodes: string,
  inputs: string,
  category = "standard_surface",
) =>
  `<materialx>${nodes}<${category} name="s" type="surfaceshader">${inputs}</${category}></materialx>`;

const decoded = () => {
  const bitmap = { width: 1, height: 1, close: vi.fn() };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve(bitmap)),
  );
  return bitmap;
};

const served = () => {
  const request = vi.fn(() => Promise.resolve(new Response(png)));
  vi.stubGlobal("fetch", request);
  return request;
};

describe("MaterialX document", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("indexes named elements and skips unnamed ones", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <nodedef node="x"/>
      <nodedef name="ND_a"><input name="in" type="float" value="2"/><output name="out" type="float"/></nodedef>
      <nodegraph><constant name="c"/></nodegraph>
      <nodegraph name="g"><constant/><constant name="k" type="float"/></nodegraph>
      <standard_surface/>
      <surfacematerial/>
      <constant/>
      <nodegraph name="empty"/>
    </materialx>`);
    expect([...doc.getDocumentNodeDefs().keys()]).toEqual(["ND_a"]);
    expect(doc.getDocumentNodeDefs().get("ND_a")).toMatchObject({
      type: "float",
      inputs: [{ name: "in", type: "float", defaultValue: "2" }],
    });
    expect(doc.getMaterialXNode("k", "g")?.category).toBe("constant");
    expect(doc.getGraphOutput("empty")).toBeUndefined();
    expect(doc.getGraphOutput("g", "nothing")).toBeUndefined();
  });

  it("reads connected boolean, vector and unset surface inputs", () => {
    const doc = new MaterialXDocument();
    doc.parse(
      surface(
        `<constant name="flag" type="boolean"><input name="value" type="boolean" value="true"/></constant>
         <constant name="tint" type="color3"><input name="value" type="color3" value="1,0,0"/></constant>
         <constant name="rough" type="float"><input name="value" type="float" value="0.25"/></constant>`,
        `<input name="thin_walled" type="boolean" nodename="flag"/>
         <input name="base_color" type="color3" nodename="tint"/>
         <input name="specular_roughness" type="float" nodename="rough"/>
         <input name="unset" type="float"/>`,
      ),
    );
    const material = doc.compileImplementation("s");
    expect(material.color).toMatchObject({ r: 1, g: 0, b: 0 });
    expect(material).toMatchObject({ roughness: 0.25 });
  });

  it("warns about a displacement that a material names", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <standard_surface name="s"/>
      <displacement name="d"><input name="displacement" type="float"/></displacement>
      <surfacematerial name="M"><input name="surfaceshader" nodename="s"/><input name="displacementshader" nodename="d"/></surfacematerial>
      <surfacematerial name="N"><input name="displacementshader" nodename="gone"/></surfacematerial>
    </materialx>`);
    doc.compileImplementation("M");
    doc.compileImplementation("N");
    expect(doc.log.warnings.map((entry) => entry.context)).toContainEqual({
      shader: "d",
      material: "M",
    });
  });

  it("resolves texture names against prefix, base and scheme", () => {
    const empty = new MaterialXDocument({ basePath: "https://a.test/m/" });
    expect(empty.resolveTextureURI("")).toBe("");
    expect(empty.resolveTextureURI("data:x")).toBe("data:x");
    expect(empty.resolveTextureURI("t.png")).toBe("https://a.test/m/t.png");
    const relative = new MaterialXDocument({ basePath: "assets/" });
    relative.parse('<materialx fileprefix="tex/"/>');
    expect(relative.resolveTextureURI("t.png")).toBe("assets/tex/t.png");
  });

  it.each<[string, string, number]>([
    ["the first set", "0", 0],
    ["the second set", "1", 1],
  ])("maps %s of texture coordinates", async (_label, index, channel) => {
    decoded();
    served();
    const doc = new MaterialXDocument();
    doc.parse(
      surface(
        `<texcoord name="t" type="vector2"><input name="index" type="integer" value="${index}"/></texcoord>
         ${imageNode("img", "color3", '<input name="texcoord" type="vector2" nodename="t"/>')}`,
        '<input name="base_color" type="color3" nodename="img"/>',
      ),
    );
    const material = doc.compileImplementation("s");
    expect((material.map as Texture | null)?.channel).toBe(channel);
    expect(doc.log.warnings).toHaveLength(0);
    await doc.waitForResources();
  });

  it("warns about coordinates from another attribute", async () => {
    decoded();
    served();
    const doc = new MaterialXDocument({
      compileRegistry: createMaterialXCompileRegistry({
        texcoord: () => nativeTslNode((builder) => builder.attribute("color")),
      }),
    });
    doc.parse(
      surface(
        `<texcoord name="t" type="vector2"/>
         ${imageNode("img", "color3", '<input name="texcoord" type="vector2" nodename="t"/>')}`,
        '<input name="base_color" type="color3" nodename="img"/>',
      ),
    );
    expect(doc.compileImplementation("s").map).toBeNull();
    expect(doc.log.warnings[0]?.message).toContain("Unsupported");
    await doc.waitForResources();
  });

  it("leaves computed coordinates and other inputs unmapped", async () => {
    decoded();
    served();
    const doc = new MaterialXDocument();
    doc.parse(
      surface(
        `<place2d name="p" type="vector2"/>
         ${imageNode("img", "float", '<input name="texcoord" type="vector2" nodename="p"/>')}
         ${imageNode("other", "color4")}`,
        `<input name="base_color" type="color3" nodename="img"/>
         <input name="specular_roughness" type="float" nodename="other"/>`,
      ),
    );
    expect(doc.compileImplementation("s").map).toBeNull();
    expect(doc.log.warnings).toHaveLength(2);
    await doc.waitForResources();
  });

  it("maps unlit emission and keeps the document color space", async () => {
    const bitmap = decoded();
    const request = served();
    const doc = new MaterialXDocument();
    doc.parse(
      surface(
        imageNode("img", "color3"),
        '<input name="emission_color" type="color3" nodename="img"/>',
        "surface_unlit",
      ).replace("<materialx>", '<materialx colorspace="srgb_texture">'),
    );
    const map = doc.compileImplementation("s").map as Texture | null;
    await doc.waitForResources();
    expect(request).toHaveBeenCalledWith("img.png");
    expect(map?.colorSpace).toBe("srgb");
    expect(map?.image).toBe(bitmap);
  });

  it("builds the sampled graph of an image at each width", async () => {
    decoded();
    served();
    const doc = new MaterialXDocument();
    doc.parse(
      `<materialx>${imageNode("f", "float")}${imageNode("c", "color4")}</materialx>`,
    );
    const built = (name: string) => {
      const node = doc.getMaterialXNode(name);
      if (!node) throw new Error("expected a node");
      const { graph, output } = materialXExpression(doc.parseNode(node));
      return graph.nodes[output];
    };
    expect(built("f")).toMatchObject({ kind: "swizzle", pattern: "x" });
    expect(built("c")).toMatchObject({ kind: "texture" });
    await doc.waitForResources();
  });

  it("reads an archived image without a request", async () => {
    const bitmap = decoded();
    const request = served();
    const doc = new MaterialXDocument({
      archiveResolver: () => ({
        url: "blob:img",
        readBytes: () => Promise.resolve(png),
      }),
    });
    doc.parse(
      surface(
        imageNode("img", "color3"),
        '<input name="base_color" type="color3" nodename="img"/>',
      ),
    );
    const map = doc.compileImplementation("s").map as Texture | null;
    await doc.waitForResources();
    expect(map?.image).toBe(bitmap);
    expect(request).not.toHaveBeenCalled();
  });

  it("applies independent addressing and closest filtering to the bound image", async () => {
    decoded();
    served();
    const doc = new MaterialXDocument();
    doc.parse(
      surface(
        imageNode(
          "img",
          "color3",
          `
          <input name="uaddressmode" type="string" value="mirror" />
          <input name="vaddressmode" type="string" value="clamp" />
          <input name="filtertype" type="string" value="closest" />`,
        ),
        '<input name="base_color" type="color3" nodename="img"/>',
      ),
    );
    const map = doc.compileImplementation("s").map;
    await doc.waitForResources();
    expect(map).toMatchObject({
      wrapS: MirroredRepeatWrapping,
      wrapT: ClampToEdgeWrapping,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    });
  });

  it.each<[string, number, string]>([
    ["a failed request", 404, "HTTP 404"],
    ["a missing decoder", 200, "createImageBitmap"],
  ])("warns about %s", async (_label, status, text) => {
    vi.stubGlobal("createImageBitmap", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(png, { status }))),
    );
    const doc = new MaterialXDocument();
    doc.parse(
      surface(
        imageNode("img", "color3"),
        '<input name="base_color" type="color3" nodename="img"/>',
      ),
    );
    doc.compileImplementation("s");
    await doc.waitForResources();
    const warning = doc.log.warnings.find((entry) =>
      entry.message.startsWith("Could not load"),
    );
    expect(String(warning?.context?.["error"])).toContain(text);
  });
});
