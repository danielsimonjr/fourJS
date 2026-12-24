/**
 * §60's node pipeline, module tier (RFC 0001): the GLSL ES 3.00 emitter, the
 * program class's uploads and mirrors, the structural program cache with its
 * per-graph failure latch, and the registration slot.
 *
 * Driven by a minimal fake `WebglContext` — only the entry points a program
 * compile-and-upload path touches — because the emitter and cache never draw;
 * the renderer-integration half (the draw arm, the §70 graph-effect path,
 * byte-identity) lives in `webgl-renderer.test.ts` and
 * `tests/integration/node-materials.test.ts`.
 */

import {
  atlasFootprints,
  denseScreenSample,
} from "../../../tests/integration/helpers/texture-offset-graphs.js";
import { resetDevWarnings } from "@fourjs/core";
import { Matrix4 } from "@fourjs/math";
import {
  MAX_LIGHT_SLOTS,
  createSceneLights,
  type ShaderGraph,
} from "@fourjs/render";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  registerGlShadowAtlas,
  clearRegisteredShadowAtlas,
  GlNodeProgram,
  GlNodeProgramCache,
  NODE_SURFACE_TEXTURE_UNIT_BASE,
  clearRegisteredNodeMaterialPipeline,
  emitShaderGraphGlsl,
  registerNodeMaterialPipeline,
  resolveNodeMaterialPipelineFactory,
  type NodeItemMaterial,
  type WebglContext,
} from "../src/index.js";
import { GL_NODE_PROGRAM_SLACK } from "../src/gl-node-program.js";

// ---------------------------------------------------------------------------
// A fake WebglContext reduced to the compile/upload surface this module uses.
// ---------------------------------------------------------------------------

interface RecordedCall {
  readonly name: string;
  readonly args: readonly unknown[];
}

interface FakeGl extends WebglContext {
  readonly calls: RecordedCall[];
  readonly uniformLocations: Map<string, object>;
  countOf(name: string): number;
  callsOf(name: string): RecordedCall[];
  reset(): void;
}

function createFakeGl(options: { compileStatus?: boolean } = {}): FakeGl {
  const { compileStatus = true } = options;
  const calls: RecordedCall[] = [];
  const uniformLocations = new Map<string, object>();
  let serial = 0;
  const record = (name: string, ...args: unknown[]): void => {
    calls.push({
      name,
      args: args.map((arg) =>
        ArrayBuffer.isView(arg)
          ? Array.from(arg as unknown as ArrayLike<number>)
          : arg,
      ),
    });
  };
  const handle = (kind: string): object => {
    serial += 1;
    return { kind, serial };
  };
  const noop = (name: string) => {
    return (...args: unknown[]): void => {
      record(name, ...args);
    };
  };
  const gl = {
    calls,
    uniformLocations,
    countOf: (name: string) =>
      calls.filter((call) => call.name === name).length,
    callsOf: (name: string) => calls.filter((call) => call.name === name),
    reset: () => {
      calls.length = 0;
    },
    createShader: (type: number) => {
      record("createShader", type);
      return handle("shader");
    },
    shaderSource: noop("shaderSource"),
    compileShader: noop("compileShader"),
    getShaderParameter: (shader: object, pname: number) => {
      record("getShaderParameter", shader, pname);
      return compileStatus;
    },
    getShaderInfoLog: () => "log",
    deleteShader: noop("deleteShader"),
    createProgram: () => {
      record("createProgram");
      return handle("program");
    },
    attachShader: noop("attachShader"),
    linkProgram: noop("linkProgram"),
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram: noop("deleteProgram"),
    getUniformLocation: (program: object, name: string) => {
      record("getUniformLocation", program, name);
      let location = uniformLocations.get(name);
      if (location === undefined) {
        location = { uniform: name };
        uniformLocations.set(name, location);
      }
      return location;
    },
    useProgram: noop("useProgram"),
    uniformMatrix4fv: noop("uniformMatrix4fv"),
    uniformMatrix3fv: noop("uniformMatrix3fv"),
    uniform4fv: noop("uniform4fv"),
    uniform3fv: noop("uniform3fv"),
    uniform1f: noop("uniform1f"),
    uniform1i: noop("uniform1i"),
  };
  return gl as unknown as FakeGl;
}

// ---------------------------------------------------------------------------
// Graph fixtures.
// ---------------------------------------------------------------------------

/** The screen copy: `fragColor = texture(s_source, v_uv)`. */
function screenCopyGraph(): ShaderGraph {
  return {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "texture", name: "source", uv: 0 },
    ],
    color: 1,
  };
}

/** A surface gradient over uv with one uniform of every transportable type. */
function surfaceKitchenSink(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      /* 0 */ { kind: "attribute", name: "uv" },
      /* 1 */ { kind: "swizzle", source: 0, pattern: "x" },
      /* 2 */ { kind: "uniform", type: "float", name: "gain" },
      /* 3 */ { kind: "uniform", type: "vec2", name: "offset" },
      /* 4 */ { kind: "uniform", type: "vec3", name: "axis" },
      /* 5 */ { kind: "uniform", type: "vec4", name: "tint" },
      /* 6 */ { kind: "uniform", type: "mat3", name: "spin" },
      /* 7 */ { kind: "uniform", type: "mat4", name: "warp" },
      /* 8 */ { kind: "binary", op: "multiply", left: 6, right: 4 },
      /* 9 */ { kind: "binary", op: "multiply", left: 7, right: 5 },
      /* 10 */ { kind: "binary", op: "add", left: 3, right: 0 },
      /* 11 */ { kind: "compose", type: "vec4", parts: [10, 1, 2] },
      /* 12 */ { kind: "binary", op: "add", left: 11, right: 9 },
      /* 13 */ { kind: "compose", type: "vec4", parts: [8, 2] },
      /* 14 */ { kind: "binary", op: "add", left: 12, right: 13 },
    ],
    color: 14,
  };
}

/** A displaced surface: `position + normal * sin(time)`, flat colour. */
function displacedGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      /* 0 */ { kind: "attribute", name: "normal" },
      /* 1 */ { kind: "time" },
      /* 2 */ { kind: "unary", op: "sin", source: 1 },
      /* 3 */ { kind: "binary", op: "multiply", left: 0, right: 2 },
      /* 4 */ { kind: "constant", type: "vec4", value: [1, 0.5, 0, 1] },
    ],
    color: 4,
    positionOffset: 3,
  };
}

beforeEach(() => {
  resetDevWarnings();
  clearRegisteredNodeMaterialPipeline();
});

// ---------------------------------------------------------------------------
// The emitter.
// ---------------------------------------------------------------------------

describe("emitShaderGraphGlsl — §33-deterministic GLSL ES 3.00", () => {
  it("emits a vertex-stage eye and directly writes a supplied clip position", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "light", member: "cameraPosition" },
        { kind: "constant", type: "float", value: [1] },
        { kind: "compose", type: "vec4", parts: [0, 1] },
      ],
      color: 2,
      clipPosition: 2,
    };
    const program = emitShaderGraphGlsl(graph);
    expect(program.vertex).toContain("uniform vec3 l_camera;");
    expect(program.vertex).toContain("gl_Position = n2;");
    expect(program.vertex).not.toContain(
      "gl_Position = viewProjection * model",
    );
  });
  it("emits the screen copy exactly, byte for byte", () => {
    const emitted = emitShaderGraphGlsl(screenCopyGraph());
    expect(emitted.domain).toBe("screen");
    expect(emitted.usesTime).toBe(false);
    expect(emitted.uniforms).toEqual([]);
    expect(emitted.textures).toEqual(["source"]);
    expect(emitted.vertex).toBe(`#version 300 es
out vec2 v_uv;

void main() {
  v_uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}
`);
    expect(emitted.fragment).toBe(`#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D s_source;

out vec4 fragColor;

void main() {
  vec2 n0 = v_uv;
  vec4 n1 = texture(s_source, n0);
  fragColor = n1;
}
`);
  });

  it("emits a one-pixel point size for surface programs shared across mesh topologies", () => {
    expect(emitShaderGraphGlsl(displacedGraph(), true).vertex).toContain(
      "gl_PointSize = 1.0;",
    );
  });

  it("emits a displaced surface graph exactly, byte for byte", () => {
    const emitted = emitShaderGraphGlsl(displacedGraph());
    expect(emitted.usesTime).toBe(true);
    expect(emitted.vertex).toBe(`#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;

uniform mat4 viewProjection;
uniform mat4 model;
uniform float time;

void main() {
  vec3 n0 = normal;
  float n1 = time;
  float n2 = sin(n1);
  vec3 n3 = (n0 * n2);
  gl_Position = viewProjection * model * vec4(position + n3, 1.0);
}
`);
    expect(emitted.fragment).toBe(`#version 300 es
precision highp float;

uniform float opacity;

out vec4 fragColor;

void main() {
  vec4 n4 = vec4(1.0, 0.5, 0.0, 1.0);
  vec4 c = n4;
  fragColor = vec4(c.rgb, c.a * opacity);
}
`);
  });

  it("pads vec2 and mat3 uniforms in the declaration and reads them back narrow", () => {
    const emitted = emitShaderGraphGlsl(surfaceKitchenSink());
    expect(emitted.fragment).toContain("uniform vec4 u_offset;");
    expect(emitted.fragment).toContain("uniform mat4 u_spin;");
    expect(emitted.fragment).toContain("u_offset.xy");
    expect(emitted.fragment).toContain("mat3(u_spin)");
    expect(emitted.fragment).toContain("uniform float u_gain;");
    expect(emitted.fragment).toContain("uniform vec3 u_axis;");
    expect(emitted.fragment).toContain("uniform vec4 u_tint;");
    expect(emitted.fragment).toContain("uniform mat4 u_warp;");
    // Varyings for the uv the colour subgraph reads.
    expect(emitted.vertex).toContain("out vec2 v_uv;");
    expect(emitted.vertex).toContain("  v_uv = uv;");
    expect(emitted.fragment).toContain("in vec2 v_uv;");
  });

  it("emits every operator spelling the closed unions define", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        /* 0 */ { kind: "constant", type: "vec2", value: [1, 2] },
        /* 1 */ { kind: "constant", type: "float", value: [1e-7] },
        /* 2 */ { kind: "binary", op: "subtract", left: 0, right: 0 },
        /* 3 */ { kind: "binary", op: "divide", left: 2, right: 0 },
        /* 4 */ { kind: "binary", op: "min", left: 3, right: 0 },
        /* 5 */ { kind: "binary", op: "max", left: 4, right: 0 },
        /* 6 */ { kind: "binary", op: "dot", left: 5, right: 0 },
        /* 7 */ { kind: "binary", op: "step", left: 1, right: 6 },
        /* 8 */ { kind: "unary", op: "cos", source: 7 },
        /* 9 */ { kind: "unary", op: "abs", source: 8 },
        /* 10 */ { kind: "unary", op: "floor", source: 9 },
        /* 11 */ { kind: "unary", op: "fract", source: 10 },
        /* 12 */ { kind: "unary", op: "negate", source: 11 },
        /* 13 */ { kind: "unary", op: "saturate", source: 12 },
        /* 14 */ { kind: "unary", op: "normalize", source: 0 },
        /* 15 */ { kind: "unary", op: "length", source: 14 },
        /* 16 */ { kind: "mix", a: 13, b: 15, t: 1 },
        /* 17 */ { kind: "compose", type: "vec4", parts: [16, 13, 15, 1] },
        /* 18 */ { kind: "attribute", name: "position" },
        /* 19 */ { kind: "attribute", name: "color" },
        /* 20 */ { kind: "swizzle", source: 18, pattern: "xy" },
        /* 21 */ { kind: "compose", type: "vec4", parts: [20, 20] },
        /* 22 */ { kind: "binary", op: "add", left: 17, right: 21 },
        /* 23 */ { kind: "binary", op: "add", left: 22, right: 19 },
      ],
      color: 23,
    };
    const emitted = emitShaderGraphGlsl(graph);
    const fragment = emitted.fragment;
    expect(fragment).toContain("vec2 n0 = vec2(1.0, 2.0);");
    expect(fragment).toContain("float n1 = 1e-7;");
    expect(fragment).toContain("(n2 / n0)");
    expect(fragment).toContain("min(n3, n0)");
    expect(fragment).toContain("max(n4, n0)");
    expect(fragment).toContain("dot(n5, n0)");
    expect(fragment).toContain("step(n1, n6)");
    expect(fragment).toContain("cos(n7)");
    expect(fragment).toContain("abs(n8)");
    expect(fragment).toContain("floor(n9)");
    expect(fragment).toContain("fract(n10)");
    expect(fragment).toContain("(-n11)");
    expect(fragment).toContain("clamp(n12, 0.0, 1.0)");
    expect(fragment).toContain("normalize(n0)");
    expect(fragment).toContain("length(n14)");
    expect(fragment).toContain("mix(n13, n15, n1)");
    expect(fragment).toContain("vec4(n16, n13, n15, n1)");
    // Attribute varyings: position and colour travel as v_position/v_color.
    expect(fragment).toContain("vec3 n18 = v_position;");
    expect(fragment).toContain("vec4 n19 = v_color;");
    expect(fragment).toContain("n18.xy");
    expect(emitted.vertex).toContain("out vec3 v_position;");
    expect(emitted.vertex).toContain("out vec4 v_color;");
    expect(emitted.vertex).toContain(
      "layout(location = 3) in vec4 vertexColor;",
    );
    expect(emitted.vertex).toContain("  v_color = vertexColor;");
    // No displacement: the untouched clip transform.
    expect(emitted.vertex).toContain(
      "gl_Position = viewProjection * model * vec4(position, 1.0);",
    );
  });

  it("eliminates dead nodes — the one permitted transform", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "uniform", type: "float", name: "dead" },
        { kind: "constant", type: "vec4", value: [0, 0, 0, 1] },
      ],
      color: 1,
    };
    const emitted = emitShaderGraphGlsl(graph);
    expect(emitted.fragment).not.toContain("u_dead");
    expect(emitted.fragment).not.toContain("n0");
    expect(emitted.uniforms).toEqual([]);
  });

  it("declares screen-domain uniforms and time without a uv varying when unused", () => {
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "time" },
        { kind: "uniform", type: "float", name: "gain" },
        { kind: "binary", op: "multiply", left: 0, right: 1 },
        { kind: "compose", type: "vec4", parts: [2, 2, 2, 2] },
      ],
      color: 3,
    };
    const emitted = emitShaderGraphGlsl(graph);
    expect(emitted.usesTime).toBe(true);
    expect(emitted.fragment).toContain("uniform float time;");
    expect(emitted.fragment).not.toContain("in vec2 v_uv;");
    expect(emitted.fragment).toContain("fragColor = n3;");
  });

  it("is a pure function of the graph — same graph, same bytes", () => {
    const first = emitShaderGraphGlsl(surfaceKitchenSink());
    const second = emitShaderGraphGlsl(surfaceKitchenSink());
    expect(second).toEqual(first);
  });
});

// ---------------------------------------------------------------------------
// The program class.
// ---------------------------------------------------------------------------

/** A `NodeMaterial` double: what the program's `setMaterial` reads. */
function nodeMaterialDouble(
  uniforms: Record<string, readonly number[]>,
  opacity = 1,
): NodeItemMaterial {
  return {
    opacity,
    getUniform: (name: string) => new Float32Array(uniforms[name]),
  } as unknown as NodeItemMaterial;
}

describe("GlNodeProgram", () => {
  it("binds a packed light shadow without requiring optimized-out punctual uniforms", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "position" },
        { kind: "attribute", name: "normal" },
        { kind: "uniform", type: "float", name: "slot" },
        { kind: "lightShadow", slot: 2, position: 0, normal: 1 },
        { kind: "compose", type: "vec4", parts: [3, 3, 3, 3] },
      ],
      color: 4,
    };
    const shader = emitShaderGraphGlsl(graph);
    expect(shader.lightShadow).toBe(true);
    expect(shader.fragment).toContain("nodeLightShadow(n2, n0, n1)");
    registerGlShadowAtlas();
    try {
      for (const optimized of [false, true]) {
        const gl = createFakeGl(),
          lookup = gl.getUniformLocation.bind(gl);
        gl.getUniformLocation = (program, name) =>
          optimized &&
          (name.startsWith("l_positions") || name.startsWith("l_params"))
            ? null
            : lookup(program, name);
        const program = GlNodeProgram.create(gl, shader);
        const uniforms = nodeMaterialDouble({ slot: [1] }),
          lights = createSceneLights();
        const location = gl.uniformLocations.get("useShadow");
        gl.reset();
        program.setMaterial(uniforms, lights);
        lights.hasShadow = true;
        program.viewStamp++;
        program.setMaterial(uniforms, lights);
        lights.hasShadow = false;
        program.viewStamp++;
        program.setMaterial(uniforms, lights);
        expect(
          gl
            .callsOf("uniform1i")
            .filter((c) => c.args[0] === location)
            .map((c) => c.args[1]),
        ).toEqual([1, 0]);
        program.dispose();
      }
    } finally {
      clearRegisteredShadowAtlas();
    }
  });

  it("uploads directional ordinals after point lights and leaves absent suns unshadowed", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "position" },
        { kind: "attribute", name: "normal" },
        { kind: "directionalShadow", lightIndex: 2, position: 0, normal: 1 },
        { kind: "compose", type: "vec4", parts: [2, 2, 2, 2] },
      ],
      color: 3,
    };
    const emitted = emitShaderGraphGlsl(graph);
    const lights = createSceneLights();
    lights.hasShadow = true;
    lights.shadowExtended = true;
    lights.punctualCount = 3;
    lights.punctualParams.set([2, 0.25, 1, 2], 4);
    lights.punctualParams.set([1, 0, 0, 2], 8);
    registerGlShadowAtlas();
    try {
      const gl = createFakeGl(),
        program = GlNodeProgram.create(gl, emitted);
      program.setMaterial(nodeMaterialDouble({}), lights);
      const location = gl.uniformLocations.get("nodeSunSettings[0]");
      const upload = gl
        .callsOf("uniform4fv")
        .find((c) => c.args[0] === location);
      expect(Array.from(upload?.args[1] as ArrayLike<number>)).toEqual([
        -1, -1, -1, 0, 2, 0.25, 1, 2, 1, 0, 0, 3, -1, -1, -1, -1,
      ]);
      program.dispose();
    } finally {
      clearRegisteredShadowAtlas();
    }
  });
  it("binds only directional shadow uniforms and reuses them across draws in one view", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "position" },
        { kind: "attribute", name: "normal" },
        { kind: "directionalShadow", position: 0, normal: 1 },
        { kind: "constant", type: "float", value: [1] },
        { kind: "compose", type: "vec4", parts: [2, 2, 2, 3] },
      ],
      color: 4,
    };
    const emitted = emitShaderGraphGlsl(graph);
    const material = nodeMaterialDouble({});
    const lights = createSceneLights();
    lights.hasShadow = true;
    lights.shadowCascadeCount = 2;
    lights.shadowExtended = true;
    for (const atlas of [false, true]) {
      clearRegisteredShadowAtlas();
      if (atlas) registerGlShadowAtlas();
      try {
        const gl = createFakeGl(),
          program = GlNodeProgram.create(gl, emitted);
        gl.reset();
        program.setMaterial(material);
        expect(gl.countOf("uniformMatrix4fv")).toBe(0);
        program.setMaterial(material, lights);
        const count = gl.countOf("uniformMatrix4fv");
        expect(count).toBe(atlas ? 2 : 1);
        program.setMaterial(material, lights);
        expect(gl.countOf("uniformMatrix4fv")).toBe(count);
        program.viewStamp++;
        program.setMaterial(material, lights);
        expect(gl.countOf("uniformMatrix4fv")).toBe(count * 2);
        lights.shadowCascadeCount = 0;
        program.setMaterial(material, lights);
        lights.shadowCascadeCount = 2;
        expect(gl.callsOf("uniform1i").at(-1)?.args).toEqual([
          gl.uniformLocations.get("useShadow"),
          0,
        ]);
        program.dispose();
      } finally {
        clearRegisteredShadowAtlas();
      }
    }
  });
  it("compiles the emitted pair and resolves every binding", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(surfaceKitchenSink()),
    );
    expect(gl.countOf("createShader")).toBe(2);
    expect(gl.countOf("linkProgram")).toBe(1);
    expect(program.disposed).toBe(false);
    expect(program.unitBase).toBe(NODE_SURFACE_TEXTURE_UNIT_BASE);
    expect(program.textures).toEqual([]);
    const resolved = gl
      .callsOf("getUniformLocation")
      .map((call) => call.args[1]);
    expect(resolved).toEqual([
      "viewProjection",
      "model",
      "opacity",
      "u_gain",
      "u_offset",
      "u_axis",
      "u_tint",
      "u_spin",
      "u_warp",
    ]);
  });

  it("uploads sampler units once, on first use, from the domain's base", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(screenCopyGraph()),
    );
    expect(program.unitBase).toBe(0);
    expect(program.textures).toEqual(["source"]);
    gl.reset();
    program.use();
    program.use();
    expect(gl.countOf("useProgram")).toBe(2);
    expect(gl.callsOf("uniform1i")).toHaveLength(1);
    expect(gl.callsOf("uniform1i")[0].args[1]).toBe(0);
  });

  it("mirrors opacity and time at GL's initial values and uploads on change", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(displacedGraph()),
    );
    gl.reset();
    // Time: 0 is GL's initial value — no call; then one per change.
    program.setTime(0);
    expect(gl.countOf("uniform1f")).toBe(0);
    program.setTime(1.5);
    program.setTime(1.5);
    expect(gl.countOf("uniform1f")).toBe(1);
    // Opacity through setMaterial: first draw uploads 1 (mirror starts at 0),
    // a second draw at the same opacity uploads nothing.
    const material = nodeMaterialDouble({});
    program.setMaterial(material);
    program.setMaterial(material);
    expect(gl.countOf("uniform1f")).toBe(2);
  });

  it("setTime is a no-op for a graph with no time node", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(screenCopyGraph()),
    );
    gl.reset();
    program.setTime(2);
    expect(gl.countOf("uniform1f")).toBe(0);
  });

  it("view and model uploads are no-ops on a screen program", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(screenCopyGraph()),
    );
    gl.reset();
    program.setViewProjection(new Matrix4());
    program.setModel(new Matrix4());
    program.setMaterial(nodeMaterialDouble({}));
    expect(gl.calls).toEqual([]);
  });

  it("uploads every uniform type through the padding rule", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(surfaceKitchenSink()),
    );
    gl.reset();
    program.setViewProjection(new Matrix4());
    program.setModel(new Matrix4());
    program.setMaterial(
      nodeMaterialDouble(
        {
          gain: [2],
          offset: [3, 4],
          axis: [5, 6, 7],
          tint: [8, 9, 10, 11],
          spin: [1, 2, 3, 4, 5, 6, 7, 8, 9],
          warp: Array.from({ length: 16 }, (_, index) => index),
        },
        0.5,
      ),
    );
    // gain: uniform1f (after the opacity upload — mirror moved to 0.5).
    const floatUploads = gl.callsOf("uniform1f");
    expect(floatUploads.map((call) => call.args[1])).toEqual([0.5, 2]);
    // offset: padded to vec4.
    const vec4Uploads = gl.callsOf("uniform4fv");
    expect(vec4Uploads[0].args[1]).toEqual([3, 4, 0, 0]);
    expect(vec4Uploads[1].args[1]).toEqual([8, 9, 10, 11]);
    // axis: vec3.
    expect(gl.callsOf("uniform3fv")[0].args[1]).toEqual([5, 6, 7]);
    // spin: mat3 padded column-wise into a mat4 with an identity w column;
    // warp: mat4 verbatim. (Two view/model uploads precede them.)
    const matrixUploads = gl.callsOf("uniformMatrix4fv");
    expect(matrixUploads).toHaveLength(4);
    expect(matrixUploads[2].args[2]).toEqual([
      1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 0, 0, 0, 1,
    ]);
    expect(matrixUploads[3].args[2]).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    ]);
  });

  it("setUniform ignores a name the program does not declare (§61)", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(screenCopyGraph()),
    );
    gl.reset();
    program.setUniform("missing", [1]);
    expect(gl.calls).toEqual([]);
  });

  it("disposes idempotently", () => {
    const gl = createFakeGl();
    const program = GlNodeProgram.create(
      gl,
      emitShaderGraphGlsl(screenCopyGraph()),
    );
    program.dispose();
    program.dispose();
    expect(program.disposed).toBe(true);
    expect(gl.countOf("deleteProgram")).toBe(1);
  });

  it("cleans up the linked program when a binding cannot resolve (§89)", () => {
    const gl = createFakeGl();
    // A context whose getUniformLocation answers null for everything.
    (gl as { getUniformLocation: unknown }).getUniformLocation = () => null;
    expect(() =>
      GlNodeProgram.create(gl, emitShaderGraphGlsl(screenCopyGraph())),
    ).toThrowError(/no active uniform/);
    expect(gl.countOf("deleteProgram")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// The structural cache.
// ---------------------------------------------------------------------------

describe("GlNodeProgramCache", () => {
  it("shares one program across graph identity and graph structure", () => {
    const gl = createFakeGl();
    const cache = new GlNodeProgramCache(gl);
    const graph = screenCopyGraph();
    const first = cache.acquire(graph);
    expect(first).not.toBeNull();
    expect(cache.programCount).toBe(1);
    // Identity fast path: no re-emit, no compile.
    expect(cache.acquire(graph)).toBe(first);
    // Structural path: a *different object* with the same structure shares
    // the compiled program — one program for N materials, as compile count.
    expect(cache.acquire(screenCopyGraph())).toBe(first);
    expect(cache.programCount).toBe(1);
    expect(gl.countOf("linkProgram")).toBe(1);
    // A structurally different graph compiles a second program.
    expect(cache.acquire(displacedGraph())).not.toBe(first);
    expect(cache.programCount).toBe(2);
  });

  it("keys otherwise identical GLSL by optional color and instance binding layout", () => {
    const cache = new GlNodeProgramCache(createFakeGl());
    const get = (rate: "vertex" | "instance", optional: boolean) =>
      cache.acquire({
        domain: "surface",
        nodes: [
          {
            kind: "customAttribute",
            name: "color1",
            type: "vec4",
            rate,
            ...(optional && { vertexColor: true as const }),
          },
        ],
        color: 0,
      });
    try {
      expect(get("vertex", true)).not.toBe(get("vertex", false));
      expect(get("instance", false)).not.toBe(get("vertex", false));
      expect(cache.programCount).toBe(3);
    } finally {
      cache.dispose();
    }
  });
  it("latches a malformed graph as null with one §85 warning (§61)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const cache = new GlNodeProgramCache(createFakeGl());
      const broken: ShaderGraph = { domain: "surface", nodes: [], color: 0 };
      expect(cache.acquire(broken)).toBeNull();
      expect(cache.acquire(broken)).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(cache.programCount).toBe(0);
    } finally {
      warn.mockRestore();
    }
  });

  it("latches a driver compile refusal per graph, warned once (§89)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const gl = createFakeGl({ compileStatus: false });
      const cache = new GlNodeProgramCache(gl);
      const graph = screenCopyGraph();
      expect(cache.acquire(graph)).toBeNull();
      const compiles = gl.countOf("compileShader");
      expect(cache.acquire(graph)).toBeNull();
      // The latch: the driver was not asked again.
      expect(gl.countOf("compileShader")).toBe(compiles);
      expect(warn).toHaveBeenCalledTimes(1);
      // A different failing graph warns once more — per graph, not per cache.
      expect(cache.acquire(displacedGraph())).toBeNull();
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it("releases programs whose graphs were collected, and only those", () => {
    const collected = new WeakSet<object>();
    class ControlledWeakRef {
      readonly #target: object;
      constructor(target: object) {
        this.#target = target;
      }
      deref(): object | undefined {
        return collected.has(this.#target) ? undefined : this.#target;
      }
    }
    vi.stubGlobal("WeakRef", ControlledWeakRef);
    try {
      const gl = createFakeGl();
      const cache = new GlNodeProgramCache(gl);
      const distinct = (index: number): ShaderGraph => ({
        domain: "surface",
        nodes: [{ kind: "constant", type: "vec4", value: [index, 0, 0, 1] }],
        color: 0,
      });
      const kept = distinct(-1);
      const keptProgram = cache.acquire(kept);
      const shared = distinct(-2);
      const sharedTwin = distinct(-2);
      const sharedProgram = cache.acquire(shared);
      expect(cache.acquire(sharedTwin)).toBe(sharedProgram);
      // Content keeps arriving and being dropped: far more graphs than slack.
      const total = GL_NODE_PROGRAM_SLACK * 4;
      for (let index = 0; index < total; index += 1) {
        const graph = distinct(index);
        expect(cache.acquire(graph)).not.toBeNull();
        collected.add(graph);
        // One of two graphs sharing a program goes; the program must stay.
        if (index === 0) collected.add(shared);
      }
      expect(cache.programCount).toBeLessThanOrEqual(GL_NODE_PROGRAM_SLACK + 3);
      expect(gl.countOf("deleteProgram")).toBeGreaterThanOrEqual(
        total - GL_NODE_PROGRAM_SLACK - 1,
      );
      // Live graphs keep the very programs they compiled.
      const links = gl.countOf("linkProgram");
      expect(cache.acquire(kept)).toBe(keptProgram);
      expect(cache.acquire(sharedTwin)).toBe(sharedProgram);
      expect(cache.acquire(distinct(-2))).toBe(sharedProgram);
      expect(gl.countOf("linkProgram")).toBe(links);
      // A released source compiles again on demand.
      expect(cache.acquire(distinct(0))).not.toBeNull();
      expect(gl.countOf("linkProgram")).toBe(links + 1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("disposes every compiled program, idempotently", () => {
    const gl = createFakeGl();
    const cache = new GlNodeProgramCache(gl);
    cache.acquire(screenCopyGraph());
    cache.acquire(displacedGraph());
    cache.dispose();
    cache.dispose();
    expect(gl.countOf("deleteProgram")).toBe(2);
    expect(cache.programCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// The registration slot.
// ---------------------------------------------------------------------------

describe("registerNodeMaterialPipeline", () => {
  it("fills the slot with a factory whose create() compiles nothing", () => {
    expect(resolveNodeMaterialPipelineFactory()).toBeNull();
    registerNodeMaterialPipeline();
    const factory = resolveNodeMaterialPipelineFactory();
    expect(factory).not.toBeNull();
    const gl = createFakeGl();
    const cache = factory!.create(gl);
    expect(gl.calls).toEqual([]);
    expect(cache.programCount).toBe(0);
    // The created cache is the real one.
    expect(cache.acquire(screenCopyGraph())).not.toBeNull();
    expect(cache.programCount).toBe(1);
  });

  it("clears back to null for the unregistered-path tests", () => {
    registerNodeMaterialPipeline();
    clearRegisteredNodeMaterialPipeline();
    expect(resolveNodeMaterialPipelineFactory()).toBeNull();
  });
});

describe("node std140 transport and provenance", () => {
  function blockContext() {
    const gl = createFakeGl();
    const uploads: number[][] = [];
    gl.getUniformBlockIndex = vi.fn(() => 0);
    gl.uniformBlockBinding = vi.fn();
    gl.bindBufferBase = vi.fn();
    gl.createBuffer = vi.fn(() => ({}));
    gl.bindBuffer = vi.fn();
    gl.bufferData = vi.fn((_target, data) => {
      uploads.push(Array.from(data as Float32Array));
    });
    const deleteBuffer = vi.fn();
    gl.deleteBuffer = deleteBuffer;
    return { gl, uploads, deleteBuffer };
  }

  it("carries requested precision through literal, individual and block declarations", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "uniform", type: "float", name: "gain", precision: "medium" },
        {
          kind: "constant",
          type: "vec3",
          value: [0.1, 0.2, 0.3],
          precision: "low",
        },
        { kind: "compose", type: "vec4", parts: [1, 0] },
      ],
      color: 2,
    };
    const ordinary = emitShaderGraphGlsl(graph).fragment;
    expect(ordinary).toContain("uniform mediump float u_gain;");
    expect(ordinary).toContain("lowp vec3 n1 =");
    const block = emitShaderGraphGlsl({ ...graph, uniformTransport: "std140" });
    expect(block.vertex).toContain("mediump vec4 u_gain;");
    expect(block.fragment).toContain("mediump vec4 u_gain;");
  });

  it("emits one identical std140 declaration per stage and pads all six types", () => {
    const graph = {
      ...surfaceKitchenSink(),
      uniformTransport: "std140" as const,
    };
    const emitted = emitShaderGraphGlsl(graph);
    expect(emitted.uniformBlock).toBe(true);
    expect(emitted.fragment).toContain(
      "layout(std140) uniform FourNodeUniforms",
    );
    expect(emitted.fragment).toContain("vec4 u_gain;");
    expect(emitted.fragment).toContain("mat4 u_spin;");
    expect(emitted.fragment).toContain("= u_gain.x;");
    expect(emitted.fragment).toContain("= u_axis.xyz;");
    expect(emitted.vertex.match(/layout\(std140\)[\s\S]*?};/)?.[0]).toBe(
      emitted.fragment.match(/layout\(std140\)[\s\S]*?};/)?.[0],
    );
    const { gl, uploads, deleteBuffer } = blockContext();
    const program = GlNodeProgram.create(gl, emitted);
    program.use();
    gl.reset();
    const data = {
      gain: [2],
      offset: [3, 4],
      axis: [5, 6, 7],
      tint: [8, 9, 10, 11],
      spin: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      warp: Array.from({ length: 16 }, (_, i) => i + 1),
    };
    program.setMaterial(nodeMaterialDouble(data));
    expect(uploads).toHaveLength(2); // allocation, then one draw upload
    expect(uploads[1]).toEqual([
      2,
      0,
      0,
      0,
      3,
      4,
      0,
      0,
      5,
      6,
      7,
      0,
      8,
      9,
      10,
      11,
      1,
      2,
      3,
      0,
      4,
      5,
      6,
      0,
      7,
      8,
      9,
      0,
      0,
      0,
      0,
      1,
      ...data.warp,
    ]);
    expect(gl.countOf("uniform4fv")).toBe(0);
    program.setUniform("absent", [3]);
    expect(uploads).toHaveLength(2);
    program.setUniform("gain", [12]);
    expect(uploads).toHaveLength(3);
    expect(uploads[2][0]).toBe(12);
    program.dispose();
    program.dispose();
    expect(deleteBuffer).toHaveBeenCalledTimes(1);
  });

  it("refuses unsupported/missing blocks and releases failed allocations", () => {
    const emitted = emitShaderGraphGlsl({
      ...surfaceKitchenSink(),
      uniformTransport: "std140",
    });
    expect(() => GlNodeProgram.create(createFakeGl(), emitted)).toThrow(
      "entry points",
    );
    const { gl, deleteBuffer } = blockContext();
    gl.getUniformBlockIndex = () => 0xffffffff;
    expect(() => GlNodeProgram.create(gl, emitted)).toThrow("missing");
    gl.getUniformBlockIndex = () => 0;
    gl.createBuffer = () => null;
    expect(() => GlNodeProgram.create(gl, emitted)).toThrow("allocate");
    gl.createBuffer = () => ({});
    gl.bufferData = () => {
      throw new Error("driver failed");
    };
    expect(() => GlNodeProgram.create(gl, emitted)).toThrow("driver failed");
    expect(deleteBuffer).toHaveBeenCalledTimes(1);
  });

  it("supports screen blocks and omits an empty block", () => {
    const screen = {
      ...surfaceKitchenSink(),
      domain: "screen" as const,
      uniformTransport: "std140" as const,
    };
    expect(emitShaderGraphGlsl(screen).uniformBlock).toBe(true);
    expect(
      emitShaderGraphGlsl({ ...screenCopyGraph(), uniformTransport: "std140" })
        .uniformBlock,
    ).toBeUndefined();
  });

  it("maps emitted node statements and attaches maps to compiler errors", () => {
    const emitted = emitShaderGraphGlsl(displacedGraph());
    for (const stage of ["vertex", "fragment"] as const) {
      for (const location of emitted.sourceMap[stage]) {
        expect(emitted[stage].split("\n")[location.line - 1]).toContain(
          `n${String(location.nodeId)} =`,
        );
        expect(location.stage).toBe(stage);
      }
    }
    let caught: unknown;
    try {
      GlNodeProgram.create(createFakeGl({ compileStatus: false }), emitted);
    } catch (error: unknown) {
      caught = error;
    }
    expect(caught).toHaveProperty("context.sourceMap", emitted.sourceMap);
  });
});

// ---------------------------------------------------------------------------
// RFC 0001 addendum (accepted 2026-11-04): defines, lights, storage refusal.
// ---------------------------------------------------------------------------

describe("emitShaderGraphGlsl — addendum nodes", () => {
  const base: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "vec4", value: [0, 0, 1, 1] },
      { kind: "select", define: "A", then: 0, otherwise: 1 },
      { kind: "select", define: "B", then: 0, otherwise: 1 },
    ],
    color: 2,
  };

  it("emits only the live branch and shares a program across equal source", () => {
    const on = { ...base, defines: { A: true, B: true } };
    const onToo = { ...base, defines: { A: true, B: false } };
    const off = { ...base, defines: { A: false } };
    const emitted = emitShaderGraphGlsl(on);
    expect(emitted.fragment).toContain("vec4 n0 = vec4(1.0, 0.0, 0.0, 1.0);");
    expect(emitted.fragment).not.toContain("vec4(0.0, 0.0, 1.0, 1.0)");
    expect(emitted.fragment).toContain("vec4 n2 = n0;");
    expect(emitShaderGraphGlsl(off).fragment).toContain("vec4 n2 = n1;");
    const cache = new GlNodeProgramCache(createFakeGl());
    const a = cache.acquire(on);
    expect(cache.acquire(onToo)).toBe(a);
    expect(cache.acquire(off)).not.toBe(a);
    expect(cache.programCount).toBe(2);
  });

  it("declares and clamps the light family", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "light", member: "ambient" },
        { kind: "light", member: "directionalDirection" },
        { kind: "light", member: "directionalColor" },
        { kind: "light", member: "cameraPosition" },
        { kind: "light", member: "punctualCount" },
        { kind: "constant", type: "float", value: [1.9] },
        { kind: "light", member: "punctualPosition", index: 5 },
        { kind: "light", member: "punctualColor", index: 5 },
        { kind: "light", member: "punctualDirection", index: 5 },
        { kind: "light", member: "punctualParams", index: 5 },
        { kind: "binary", op: "add", left: 0, right: 1 },
        { kind: "binary", op: "add", left: 10, right: 2 },
        { kind: "binary", op: "add", left: 11, right: 3 },
        { kind: "binary", op: "add", left: 12, right: 6 },
        { kind: "binary", op: "add", left: 13, right: 7 },
        { kind: "binary", op: "add", left: 14, right: 8 },
        { kind: "compose", type: "vec4", parts: [15, 4] },
        { kind: "binary", op: "add", left: 16, right: 9 },
        { kind: "light", member: "punctualDecay", index: 5 },
        { kind: "binary", op: "add", left: 17, right: 18 },
      ],
      color: 19,
    };
    const emitted = emitShaderGraphGlsl(graph);
    expect(emitted.lights).toHaveLength(10);
    expect(emitted.fragment).toContain("uniform vec4 l_falloff[2]");
    expect(emitted.fragment).toContain("float n18 = nodeDecay(clamp(int(n5)");
    expect(emitted.fragment).toContain("uniform vec3 l_ambient;");
    expect(emitted.fragment).toContain("uniform float l_count;");
    expect(emitted.fragment).toContain(
      `uniform vec3 l_positions[${String(MAX_LIGHT_SLOTS)}];`,
    );
    expect(emitted.fragment).toContain(
      `uniform vec4 l_params[${String(MAX_LIGHT_SLOTS)}];`,
    );
    expect(emitted.fragment).toContain(
      `l_colors[clamp(int(n5), 0, ${String(MAX_LIGHT_SLOTS - 1)})]`,
    );
    expect(emitShaderGraphGlsl(base).lights).toEqual([]);
  });

  it("refuses storage nodes (WebGL 2 has no storage buffers)", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "constant", type: "float", value: [0] },
        { kind: "storage", name: "pal", type: "vec4", count: 4, index: 0 },
      ],
      color: 1,
    };
    expect(() => emitShaderGraphGlsl(graph)).toThrow(/storage buffers/);
  });
});

it("emits capture coordinates only for live material captures and requests no authored UV stream", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "position" },
      { kind: "attribute", name: "normal" },
      { kind: "light", member: "cameraPosition" },
      { kind: "matcapUv", position: 0, normal: 1, eye: 2 },
      { kind: "texture", name: "matcap", uv: 3 },
      { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
    ],
    color: 4,
  };
  const live = emitShaderGraphGlsl(graph);
  expect(live.fragment).toContain("matcapUv(n0, n1, n2, false)");
  const world = {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.kind === "matcapUv" ? { ...n, worldNormal: true as const } : n,
    ),
  };
  expect(emitShaderGraphGlsl(world).fragment).toContain(
    "matcapUv(n0, n1, n2, true)",
  );
  expect(live.fragment).toContain("uniform mat4 model;");
  expect(live.vertex).not.toContain("in vec2 uv;");
  expect(live.lights).toContain("cameraPosition");
  expect(emitShaderGraphGlsl({ ...graph, color: 5 }).fragment).not.toContain(
    "matcapUv",
  );
});

it("declares surface transforms in the fragment stage when reading the clip matrix", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "modelViewProjection" },
      { kind: "constant", type: "vec4", value: [0, 0, 0, 1] },
      { kind: "binary", op: "multiply", left: 0, right: 1 },
    ],
    color: 2,
  };
  const { fragment } = emitShaderGraphGlsl(graph);
  expect(fragment).toContain("uniform mat4 viewProjection;");
  expect(fragment).toContain("uniform mat4 model;");
  expect(fragment).toContain("(viewProjection * model)");
});

it.each(["sint", "uint"] as const)(
  "declares and loads the native %s sampler",
  (integer) => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "uv" },
        { kind: "texture", name: "lookup", integer, uv: 0 },
      ],
      color: 1,
    };
    const code = emitShaderGraphGlsl(graph).fragment;
    expect(code).toContain(`highp ${integer === "sint" ? "i" : "u"}sampler2D`);
    expect(code).toContain("texelFetch");
  },
);

it("binds primary and secondary UVs alongside a named vertex input", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "attribute", name: "uv1" },
      {
        kind: "customAttribute",
        name: "weightsUV",
        type: "vec2",
        rate: "vertex",
      },
      { kind: "binary", op: "add", left: 1, right: 2 },
      { kind: "compose", type: "vec4", parts: [0, 3] },
    ],
    color: 4,
  };
  const { vertex } = emitShaderGraphGlsl(graph);
  expect(vertex).toContain("location = 2) in vec4 packedUv");
  expect(vertex).not.toContain("location = 2) in vec2 uv;");
  expect(vertex).toContain("location = 4) in vec2 a_named_weightsUV");
});

it("emits raster facing only in the fragment shader of a double-sided surface", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "faceDirection" },
      { kind: "compose", type: "vec4", parts: [0, 0, 0, 0] },
    ],
    color: 1,
  };
  const { vertex, fragment } = emitShaderGraphGlsl(graph);
  expect(fragment).toContain("gl_FrontFacing ? 1.0 : -1.0");
  expect(vertex).not.toContain("gl_FrontFacing");
});

it("emits vertex interpolation separately from lower-left fragment coordinates", () => {
  const result = emitShaderGraphGlsl({
    domain: "surface",
    nodes: [
      { kind: "light", member: "cameraPosition" },
      { kind: "interpolate", source: 0 },
      { kind: "fragmentPixel" },
      { kind: "swizzle", source: 2, pattern: "x" },
      { kind: "compose", type: "vec4", parts: [1, 3] },
    ],
    color: 4,
  });
  expect(result.vertex).toContain("uniform vec3 l_camera;");
  expect(result.vertex).toContain("v_value0 = n0;");
  expect(result.fragment).toContain("in vec3 v_value0;");
  expect(result.fragment).toContain("gl_FragCoord.xy");
});

it("emits hard, smooth and hashed surface coverage using object coordinates", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 1, 1, 0.5] },
      { kind: "constant", type: "float", value: [0.8] },
    ],
    color: 0,
  };
  const emit = (alphaDiscard: ShaderGraph["alphaDiscard"]) =>
    emitShaderGraphGlsl({ ...graph, alphaDiscard }).fragment;
  const opaque = { ...graph, alphaDiscard: { opaque: true } };
  expect(emitShaderGraphGlsl(opaque).ignoresOpacity).toBe(true);
  const cache = new GlNodeProgramCache(createFakeGl());
  expect(cache.acquire(opaque)).not.toBeNull();
  cache.dispose();
  const separate = emit({ cutoff: 0.4, source: 1 });
  expect(separate).toContain("alpha = n1 * opacity");
  expect(separate).toContain("c.rgb, c.a * opacity");
  expect(emit({ cutoff: 0.4 })).toContain("alpha < 0.4");
  expect(emit({ cutoff: 0.4, smooth: true })).toContain("smoothstep(0.4");
  expect(emit({ hash: true, opaque: true })).toContain("hashThreshold(");
  expect(emit({ hash: true, opaque: true })).toContain("v_position");
});

it("binds the tangent VAO where the fourth normal morph target occupies the usual slot", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "worldBitangent" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "compose", type: "vec4", parts: [0, 1] },
    ],
    color: 2,
  };
  const gl = createFakeGl();
  const bindVertexArray = vi.fn();
  gl.bindVertexArray = bindVertexArray;
  gl.drawArrays = vi.fn();
  const cache = new GlNodeProgramCache(gl),
    program = cache.acquire(graph)!;
  const item = { drawCount: 3, geometry: {} };
  for (const v of [
    { vertexArray: {}, tangentVertexArray: {} },
    { vertexArray: {} },
  ]) {
    program.drawSurface(
      { ...v, indexType: null, mode: 4, count: 3 } as never,
      item as never,
    );
    expect(bindVertexArray).toHaveBeenLastCalledWith(
      v.tangentVertexArray ?? v.vertexArray,
    );
  }
  cache.dispose();
});

it("reserves one tangent input for raw handedness and derived world axes", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "worldBitangent" },
      { kind: "attribute", name: "tangent" },
      { kind: "swizzle", source: 1, pattern: "w" },
      { kind: "compose", type: "vec4", parts: [0, 2] },
    ],
    color: 3,
  };
  const result = emitShaderGraphGlsl(graph);
  expect(
    result.vertex.match(/layout\(location=15\) in vec4 tangent/g),
  ).toHaveLength(1);
  expect(result.vertex).toContain("v_tangent = tangent;");
});

it("rejects a named vertex input colliding with a tangent frame at slot 15", () => {
  const nodes: ShaderGraph["nodes"][number][] = [
    { kind: "attribute", name: "worldTangent" },
  ];
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const source =
      nodes.push({
        kind: "customAttribute",
        name: "custom" + i,
        type: "vec3",
        rate: "vertex",
      }) - 1;
    sum =
      nodes.push({ kind: "binary", op: "add", left: sum, right: source }) - 1;
  }
  const alpha = nodes.push({ kind: "constant", type: "float", value: [1] }) - 1;
  const color =
    nodes.push({ kind: "compose", type: "vec4", parts: [sum, alpha] }) - 1;
  expect(() =>
    emitShaderGraphGlsl({ domain: "surface", nodes, color }),
  ).toThrow(/locations/);
});

it("branches to discard before evaluating subsequent surface color nodes", () => {
  const shader = emitShaderGraphGlsl({
    domain: "surface",
    nodes: [
      { kind: "constant", type: "float", value: [0] },
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
    ],
    coverage: 0,
    color: 1,
  }).fragment;
  expect(shader).toMatch(/if \(n0 <= 0\.0\).*?discard;[^\n]*\n[^\n]*n1/);
});

it("emits texel loads with explicit lod for 2D, array and 3D samplers", () => {
  for (const dimension of ["2d", "array", "3d"] as const) {
    const code = emitShaderGraphGlsl({
      domain: "surface",
      nodes: [
        {
          kind: "constant",
          type: dimension === "2d" ? "vec2" : "vec3",
          value: dimension === "2d" ? [0, 0] : [0, 0, 0],
        },
        { kind: "constant", type: "float", value: [1] },
        {
          kind: "texture",
          name: "image",
          load: true,
          dimension,
          uv: 0,
          level: 1,
        },
      ],
      color: 2,
    }).fragment;
    expect(code).toContain(
      `texelFetch(s_image, ${dimension === "2d" ? "ivec2" : "ivec3"}(n0), int(n1))`,
    );
  }
});

it("declares texture bindings used only by vertex-stage size queries", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "float", value: [0] },
      { kind: "textureSize", name: "map", dimension: "array", level: 0 },
      { kind: "compose", type: "vec3", parts: [1, 0] },
      { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
    ],
    color: 3,
    positionOffset: 2,
  };
  const shader = emitShaderGraphGlsl(graph);
  expect(shader.vertex).toContain("sampler2DArray s_map;");
  expect(shader.vertex).toContain("textureSize(s_map, int(n0)).xy");
});

it("gathers the selected component from a texture footprint", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "texture", name: "image", uv: 0, gather: 3 },
    ],
    color: 1,
  };
  const shader = emitShaderGraphGlsl(graph);
  expect(shader.fragment).toContain("gatherChannel(s_image, n0, 3)");
  expect(shader.fragment.match(/textureLod\(image, centers/g)).toHaveLength(4);
});

it("uploads the physical screen extent for upper-left framebuffer coordinates", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "screenCoordinate" },
      { kind: "screenSize" },
      { kind: "compose", type: "vec4", parts: [0, 1] },
    ],
    color: 2,
  };
  const emitted = emitShaderGraphGlsl(graph);
  expect(emitted.fragment).toContain("destinationSize.y - gl_FragCoord.y");
  const gl = createFakeGl(),
    program = GlNodeProgram.create(gl, emitted);
  program.setScreenUniforms(undefined, 11, 7);
  expect(
    Array.from(gl.callsOf("uniform4fv")[0].args[1] as ArrayLike<number>).slice(
      0,
      2,
    ),
  ).toEqual([11, 7]);
  program.dispose();
});

it("uploads the rasterized viewport rectangle of a graph draw", () => {
  const gl = createFakeGl();
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [{ kind: "viewport" }],
    color: 0,
  };
  const program = GlNodeProgram.create(gl, emitShaderGraphGlsl(graph));
  program.setScreenUniforms(undefined, 11, 7, {
    x: 1.1,
    y: 2.6,
    width: 4.2,
    height: 2,
  });
  // Authored y rounds to 3; top-origin y' = 7 - 3 - 2 = 2. 2*3+2 != 7.
  expect(
    Array.from(gl.callsOf("uniform4fv")[0].args[1] as ArrayLike<number>),
  ).toEqual([1, 2, 4, 2]);
  program.dispose();
});

it("emits WebGL2 bit counts from a runtime input without ES 3.10 builtins", () => {
  for (const op of [
    "countOneBits",
    "countLeadingZeros",
    "countTrailingZeros",
  ] as const) {
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "uniform", name: "words", type: "vec4" },
        { kind: "unary", op: "toIvec4", source: 0 },
        { kind: "unary", op, source: 1 },
        { kind: "unary", op: "ivec4ToFloat", source: 2 },
      ],
      color: 3,
    };
    const { fragment } = emitShaderGraphGlsl(graph);
    expect(fragment).toContain("uvec4 bits2 = uvec4(n1)");
    expect(fragment).toContain("0x01010101u");
    expect(fragment).not.toContain(op + "(");
  }
});

it("clamps a uniform integer-table index before reinterpreting and widening its selected word", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "uniform", name: "slot", type: "float" },
      { kind: "constant", type: "uint", value: [0x80000000] },
      { kind: "constant", type: "uint", value: [0xbf800000] },
      { kind: "arrayElement", elements: [1, 2], index: 0 },
      { kind: "bitcast", source: 3, type: "float" },
      { kind: "uniform", name: "tint", type: "vec4" },
      { kind: "mix", a: 4, b: 5, t: 0 },
    ],
    color: 6,
  };
  const { fragment } = emitShaderGraphGlsl(graph);
  expect(fragment).toContain("uint n1 = 2147483648u;");
  expect(fragment).toContain("uint n2 = 3212836864u;");
  expect(fragment).toContain("uint[2](n1, n2)[int(clamp(n0, 0.0, 1.0))]");
  expect(fragment).toContain("uintBitsToFloat(n3)");
  expect(fragment).toContain("mix(vec4(n4), n5, n0)");
});

it("selects GLSL bit reinterpretation builtins by integer signedness", () => {
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "uniform", name: "values", type: "vec4" },
      { kind: "bitcast", source: 0, type: "ivec4" },
      { kind: "bitcast", source: 1, type: "uvec4" },
      { kind: "bitcast", source: 2, type: "vec4" },
      { kind: "bitcast", source: 3, type: "uvec4" },
      { kind: "bitcast", source: 4, type: "ivec4" },
      { kind: "bitcast", source: 5, type: "vec4" },
      { kind: "bitcast", source: 6, type: "vec4" },
    ],
    color: 7,
  };
  const { fragment } = emitShaderGraphGlsl(graph);
  for (const expression of [
    "floatBitsToInt(n0)",
    "uvec4(n1)",
    "uintBitsToFloat(n2)",
    "floatBitsToUint(n3)",
    "ivec4(n4)",
    "intBitsToFloat(n5)",
    "n7 = n6;",
  ])
    expect(fragment).toContain(expression);
});

it("packs five signed vertex distances into two varyings shielding unused components from discard", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "float", value: [0.25] },
    ],
    color: 0,
    clipDistances: [1, 1, 1, 1, 1],
  };
  const { vertex, fragment } = emitShaderGraphGlsl(graph);
  expect(vertex).toContain("v_clip0 = vec4(n1, n1, n1, n1)");
  expect(vertex).toContain("v_clip1 = vec4(n1, 1.0, 1.0, 1.0)");
  expect(fragment).toContain("any(lessThan(v_clip1, vec4(0.0)))");
});

it("passes unsigned vertex and instance indices flat through a mesh fragment program", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "meshIndex", scope: "vertex" },
      { kind: "meshIndex", scope: "instance" },
      { kind: "unary", op: "uintToFloat", source: 0 },
      { kind: "unary", op: "uintToFloat", source: 1 },
      { kind: "compose", type: "vec4", parts: [2, 3, 2, 3] },
    ],
    color: 4,
  };
  const result = emitShaderGraphGlsl(graph);
  expect(result.vertex).toContain("uint(gl_VertexID)");
  expect(result.vertex).toContain("uint(gl_InstanceID)");
  expect(result.vertex).toContain("flat out uint v_value0;");
  expect(result.fragment).toContain("flat in uint v_value1;");
  expect(result.fragment).not.toContain("gl_VertexID");
});

it("draws an explicit number of procedural instances without a named stream", () => {
  const gl = createFakeGl(),
    submit = vi.fn();
  Object.assign(gl, {
    createVertexArray: () => ({}),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    disableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    drawArraysInstanced: submit,
    deleteVertexArray: vi.fn(),
  });
  const cache = new GlNodeProgramCache(gl);
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [{ kind: "constant", type: "vec4", value: [0, 0, 0, 1] }],
    color: 0,
  };
  const program = cache.acquire(graph)!;
  const item = { drawCount: 3, geometry: { drawRange: { instanceCount: 2 } } },
    record = { indexType: null, mode: 4, count: 3 };
  expect(program.drawSurface(record as never, item as never)).toBe(2);
  expect(submit).toHaveBeenCalledWith(4, 0, 3, 2);
  item.geometry.drawRange.instanceCount = 0;
  expect(program.drawSurface(record as never, item as never)).toBe(0);
  expect(submit).toHaveBeenCalledTimes(1);
  cache.dispose();
});

it("assigns the positional profile sampler once and supports optimized-out samplers", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "position" },
      { kind: "constant", type: "float", value: [0] },
      { kind: "lightProfile", slot: 1, position: 0 },
      { kind: "compose", type: "vec4", parts: [2, 1] },
    ],
    color: 3,
  };

  const emitted = emitShaderGraphGlsl(graph);
  expect(emitted.fragment).toContain("nodeLightProfile(int(n1), n0)");
  for (const optimized of [false, true]) {
    const gl = createFakeGl(),
      lookup = gl.getUniformLocation.bind(gl);
    gl.getUniformLocation = (program, name) =>
      optimized && name === "shadowMap" ? null : lookup(program, name);
    const program = GlNodeProgram.create(gl, emitted);
    const lights = createSceneLights();
    program.use();
    program.setLights(lights, 0, 0, 0);
    program.setLights(lights, 0, 0, 0);
    const sampler = gl.uniformLocations.get("shadowMap");
    expect(
      gl
        .callsOf("uniform1i")
        .filter((call) => call.args[0] === sampler)
        .map((call) => call.args[1]),
    ).toEqual(optimized ? [] : [1]);
    program.dispose();
  }
});

it("emits reachable procedural noise in displacement and screen passes", () => {
  const displaced = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec3", value: [1, 2, 3] },
      {
        kind: "materialXNoise",
        field: "perlin",
        channels: 3,
        position: 0,
        parameters: [],
      },
      { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
    ],
    positionOffset: 1,
    color: 2,
  } as const;
  const screen = {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      {
        kind: "materialXNoise",
        field: "cell",
        channels: 3,
        position: 0,
        parameters: [],
      },
      { kind: "constant", type: "float", value: [1] },
      { kind: "compose", type: "vec4", parts: [1, 2] },
      {
        kind: "materialXNoise",
        field: "perlin",
        channels: 3,
        position: 0,
        parameters: [],
      },
    ],
    color: 3,
  } as const;
  expect(emitShaderGraphGlsl(displaced).vertex).toContain(
    "mxPerlin(n0, false, 3).xyz",
  );
  expect(emitShaderGraphGlsl(displaced).fragment).not.toContain("mxPerlin(");
  expect(emitShaderGraphGlsl(screen).fragment).toContain(
    "mxCell3(vec3(n0,0.0), true)",
  );
  expect(emitShaderGraphGlsl(screen).fragment).not.toContain("mxPerlin(");
});

it("queries clipping only on demand and disables plane state even when the draw fails", () => {
  const enabled = new Set<number>();
  const getExtension = vi.fn((name: string) =>
    name === "WEBGL_clip_cull_distance" ? {} : null,
  );
  const gl = Object.assign(createFakeGl(), {
    getExtension,
    getParameter: () => 2,
    enable: (value: number) => enabled.add(value),
    disable: (value: number) => enabled.delete(value),
    bindVertexArray: () => {
      expect([...enabled]).toEqual([0x3000, 0x3001]);
      throw new Error("driver failure");
    },
  });
  const cache = new GlNodeProgramCache(gl);
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "float", value: [0.5] },
    ],
    color: 0,
  };
  try {
    cache.acquire(graph);
    expect(getExtension).not.toHaveBeenCalledWith("WEBGL_clip_cull_distance");
    const program = cache.acquire({ ...graph, clipDistances: [1, 1] })!;
    expect(() =>
      program.drawSurface({} as never, { geometry: {} } as never),
    ).toThrow("driver failure");
    expect(enabled.size).toBe(0);
    cache.acquire({ ...graph, clipDistances: [1, 1, 1] });
    expect(
      getExtension.mock.calls.filter(
        ([name]) => name === "WEBGL_clip_cull_distance",
      ),
    ).toHaveLength(1);
    const sources = gl
      .callsOf("shaderSource")
      .map((call) => String(call.args[1]));
    expect(sources.filter((s) => s.includes("gl_ClipDistance"))).toHaveLength(
      1,
    );
    expect(sources.filter((s) => s.includes("v_clip0"))).toHaveLength(2);
  } finally {
    cache.dispose();
  }
});

it("places the texel offset before bias, after gradients and within the gather footprint", () => {
  const offset = [1, -1] as const;
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "texture", name: "image", uv: 0, bias: 1, offset },
      { kind: "texture", name: "image", uv: 0, grad: [0, 0], offset },
      { kind: "texture", name: "image", uv: 0, gather: 2, offset },
      { kind: "binary", op: "add", left: 2, right: 3 },
      { kind: "binary", op: "add", left: 4, right: 5 },
    ],
    color: 6,
  };
  const { fragment } = emitShaderGraphGlsl(graph);
  expect(fragment).toContain("textureOffset(s_image, n0, ivec2(1, -1), n1)");
  expect(fragment).toContain(
    "textureGradOffset(s_image, n0, n0, n0, ivec2(1, -1))",
  );
  expect(fragment).toContain(
    "gatherChannel(s_image, n0 + vec2(ivec2(1, -1)) / vec2(textureSize(s_image, 0)), 2)",
  );
});

it("emits signed volume offsets in texel loads and filtered samples", () => {
  const offset = [0, -1, 1] as const;
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec3", value: [0.5, 1, 0] },
      { kind: "constant", type: "float", value: [0] },
      {
        kind: "texture",
        name: "image",
        uv: 0,
        dimension: "3d",
        load: true,
        level: 1,
        offset,
      },
      {
        kind: "texture",
        name: "image",
        uv: 0,
        dimension: "3d",
        level: 1,
        offset,
      },
      { kind: "binary", op: "add", left: 2, right: 3 },
    ],
    color: 4,
  };
  const code = emitShaderGraphGlsl(graph).fragment;
  expect(code).toContain(
    "texelFetchOffset(s_image, ivec3(n0), int(n1), ivec3(0, -1, 1))",
  );
  expect(code).toContain("textureLodOffset(s_image, n0, n1, ivec3(0, -1, 1))");
});

it("uploads independent pixel ratios and padded UV transforms for a gated screen sample", () => {
  const emitted = emitShaderGraphGlsl(denseScreenSample());
  expect(emitted.fragment).toContain("uniform float screenPixelRatio;");
  expect(emitted.fragment).toContain("float n0 = screenPixelRatio;");
  expect(emitted.fragment).toContain("if (n2 <= 0.0) discard;");
  expect(emitted.fragment).toContain("mat2(u_rotate.xy, u_rotate.zw)");
  expect(emitted.fragment).toContain("texture(s_source, n5)");
  const gl = createFakeGl();
  const program = GlNodeProgram.create(gl, emitted);
  try {
    program.setScreenUniforms(
      { rotate: [0, 1, -1, 0] },
      640,
      480,
      undefined,
      2.5,
    );
    program.setScreenUniforms(undefined, 320, 240);
    expect(gl.callsOf("uniform1f").map((c) => c.args)).toEqual([
      [gl.uniformLocations.get("screenPixelRatio"), 2.5],
      [gl.uniformLocations.get("screenPixelRatio"), 1],
    ]);
    expect(gl.callsOf("uniform4fv")[0].args).toEqual([
      gl.uniformLocations.get("u_rotate"),
      [0, 1, -1, 0],
    ]);
  } finally {
    program.dispose();
  }
});

it("retains one atlas binding across two signed offsets and an authored clip transform", () => {
  const graph = atlasFootprints();
  const { vertex, fragment } = emitShaderGraphGlsl(graph);
  expect(vertex).toContain("mat4 n3 = model;");
  expect(vertex).toContain("mat4 n4 = viewProjection;");
  expect(vertex).toContain("gl_Position = n6;");
  expect(vertex).toContain("centroid out vec2");
  expect(fragment).toContain("centroid in vec2");
  expect(fragment).toContain("gl_FragCoord.z");
  expect(fragment).toContain("gl_PointCoord.x, 1.0 - gl_PointCoord.y");
  expect(fragment).toContain("textureOffset(s_atlas, n12, ivec2(-8, 7))");
  expect(fragment).toContain("textureOffset(s_atlas, n11, ivec2(7, -8))");
  expect(fragment).toContain("n9 != 0.0 ? n13 : n14");
  const gl = createFakeGl(),
    cache = new GlNodeProgramCache(gl);
  try {
    const program = cache.acquire(graph)!;
    program.use();
    program.setModel(new Matrix4());
    program.setViewProjection(new Matrix4());
    expect(gl.callsOf("uniform1i")).toHaveLength(1);
    expect(gl.callsOf("uniformMatrix4fv").map((c) => c.args[0])).toEqual([
      gl.uniformLocations.get("model"),
      gl.uniformLocations.get("viewProjection"),
    ]);
    expect(cache.acquire(atlasFootprints())).toBe(program);
    const changed = atlasFootprints();
    const nodes = changed.nodes.slice();
    nodes[14] = { kind: "texture", name: "atlas", uv: 11, offset: [1, 0] };
    expect(cache.acquire({ ...changed, nodes })).not.toBe(program);
    expect(cache.programCount).toBe(2);
  } finally {
    cache.dispose();
  }
});

it.each([false, true])(
  "keeps the texture draw on fragment clipping without a usable GL plane limit (extension %s)",
  (available) => {
    const getParameter = vi.fn(() => null);
    const gl = Object.assign(createFakeGl(), {
      getExtension: (name: string) =>
        available && name === "WEBGL_clip_cull_distance" ? {} : null,
      getParameter,
    });
    const cache = new GlNodeProgramCache(gl);
    try {
      const graph = { ...atlasFootprints(), clipDistances: [1] };
      expect(cache.acquire(graph)).not.toBeNull();
      expect(
        getParameter.mock.calls.filter((args) => Number(args.at(0)) === 0x0d32),
      ).toHaveLength(available ? 1 : 0);
      const sources = gl.callsOf("shaderSource").map((c) => String(c.args[1]));
      expect(sources).toHaveLength(2);
      for (const source of sources) {
        expect(source).toContain("v_clip0");
        expect(source).not.toContain("gl_ClipDistance");
      }
      expect(sources[1]).toContain("textureOffset(s_atlas");
    } finally {
      cache.dispose();
    }
  },
);
