import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { expect, it, vi } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { Texture, RenderTarget, type ShaderGraph } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglScalarVolumePass,
  WebglColorAttachmentPass,
  WebglRenderer,
} from "../src/index.js";
import { GL, type WebglContext } from "../src/gl-program.js";
import { webglTargetResources } from "../src/target-resources.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
it("restores framebuffer and draw state across success, validation failures and shader errors", async () => {
  const rec = createRecordingGl(),
    gl = rec.gl as WebglContext,
    renderer = new WebglRenderer(),
    stage = new WebglColorAttachmentPass({ glsl: "", wgsl: "" });
  const a = new RenderTarget({ width: 2, height: 2 }),
    b = new RenderTarget({ width: 2, height: 2 });
  expect(() => stage.render(renderer, [a, b])).toThrow(/live/);
  await renderer.initialize({
    canvas: {
      width: 2,
      height: 2,
      getContext: () => gl,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  try {
    expect(() => stage.render(renderer, [a, b])).toThrow(/draw buffers/);
    const drawBuffers = vi.fn();
    gl.drawBuffers = drawBuffers;
    const query = gl.getParameter.bind(gl);
    gl.getParameter = (p) =>
      p === 0x0ba2
        ? [2, 4, 11, 14]
        : p === 0x0c23
          ? [false, true, false, true]
          : p === GL.BLEND
            ? true
            : p === GL.STENCIL_TEST
              ? false
              : query(p);
    rec.reset();
    stage.render(renderer, [a, b]);
    stage.render(renderer, [b, a]);
    expect(drawBuffers).toHaveBeenCalledWith([
      GL.COLOR_ATTACHMENT0,
      GL.COLOR_ATTACHMENT0 + 1,
    ]);
    expect(rec.callsOf("drawArrays")).toHaveLength(2);
    expect(rec.callsOf("createProgram")).toHaveLength(1);
    expect(rec.callsOf("viewport").at(-1)?.args).toEqual([2, 4, 11, 14]);
    expect(rec.callsOf("colorMask").at(-1)?.args).toEqual([
      false,
      true,
      false,
      true,
    ]);
    vi.spyOn(gl, "drawArrays").mockImplementationOnce(() => {
      throw new Error("draw failed");
    });
    expect(() => stage.render(renderer, [a, b])).toThrow("draw failed");
    vi.spyOn(gl, "checkFramebufferStatus").mockReturnValueOnce(0);
    expect(() => stage.render(renderer, [a, b])).toThrow("Incomplete");
    vi.spyOn(gl, "createFramebuffer").mockReturnValueOnce(null);
    expect(() => stage.render(renderer, [a, b])).toThrow(/allocate draw/);
    const meshStage = new WebglColorAttachmentPass({
      glsl: "",
      wgsl: "",
      meshVertex: { glsl: "", wgsl: "" },
    });
    const indexed = planeGeometry(),
      triangle = new BufferGeometry({
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      });
    try {
      expect(() => meshStage.render(renderer, [a])).toThrow(/require geometry/);
      expect(() => stage.render(renderer, [a], indexed)).toThrow(
        /require geometry/,
      );
      rec.reset();
      meshStage.render(renderer, [a, b], indexed);
      meshStage.render(renderer, [a, b], triangle);
      expect(rec.callsOf("drawElements")).toHaveLength(1);
      expect(rec.callsOf("drawArrays")).toHaveLength(1);
      triangle.dispose();
      meshStage.render(renderer, [a, b], triangle);
    } finally {
      indexed.dispose();
      triangle.dispose();
      meshStage.dispose();
    }
    vi.spyOn(
      renderer[webglTargetResources]()[1]!,
      "acquire",
    ).mockReturnValueOnce(null);
    expect(() => stage.render(renderer, [a, b])).toThrow(/allocate a color/);
  } finally {
    stage.dispose();
    renderer.dispose();
    a.dispose();
    b.dispose();
  }
});

it("restores the active texture unit on an unavailable volume and after drawing with borrowed textures", async () => {
  const rec = createRecordingGl(),
    gl = rec.gl as WebglContext,
    renderer = new WebglRenderer(),
    pass = new WebglScalarVolumePass();
  const target = new RenderTarget({ width: 4, height: 4 }),
    data = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "3d",
      format: "r8unorm",
    }),
    colorMap = new Texture({ width: 2, height: 1 });
  const volume = { data, colorMap, mode: "mip" as const },
    camera = new PerspectiveCamera();
  await renderer.initialize({
    canvas: {
      width: 4,
      height: 4,
      getContext: () => gl,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  gl.drawBuffers = vi.fn();
  gl.texImage3D = vi.fn();
  gl.pixelStorei = vi.fn();
  const original = gl.getParameter.bind(gl);
  gl.getParameter = (key) =>
    key === 0x84e0
      ? GL.TEXTURE0 + 3
      : key === 0x0ba2
        ? [0, 0, 4, 4]
        : key === 0x0c23
          ? [true, true, true, true]
          : original(key);
  const textures = renderer[webglTargetResources]()[2]!;
  try {
    pass.render(renderer, target, volume, camera);
    expect(rec.callsOf("drawArrays").at(-1)?.args).toEqual([
      GL.TRIANGLES,
      0,
      3,
    ]);
    const acquire = vi.spyOn(textures, "acquireResource");
    acquire.mockReturnValueOnce(null);
    expect(() => pass.render(renderer, target, volume, camera)).toThrow(
      /Scalar texture/,
    );
    acquire
      .mockReturnValueOnce(textures.acquireResource(data))
      .mockReturnValueOnce(null);
    expect(() => pass.render(renderer, target, volume, camera)).toThrow(
      /Color map/,
    );
    expect(rec.callsOf("activeTexture").at(-1)?.args).toEqual([
      GL.TEXTURE0 + 3,
    ]);
    const colorOnly = new RenderTarget({ width: 4, height: 4, depth: false });
    try {
      expect(() =>
        pass.render(
          renderer,
          colorOnly,
          { ...volume, depthComposite: true },
          camera,
        ),
      ).toThrow(/depth/i);
      pass.render(
        renderer,
        target,
        { ...volume, depthComposite: true },
        camera,
      );
      expect(
        rec.callsOf("depthFunc").some((call) => call.args[0] === GL.LEQUAL),
      ).toBe(true);
    } finally {
      colorOnly.dispose();
    }
    pass.dispose();
    expect(data.disposed || colorMap.disposed).toBe(false);
  } finally {
    pass.dispose();
    renderer.dispose();
    target.dispose();
    data.dispose();
    colorMap.dispose();
  }
});

it("binds named graph outputs through the optional node pipeline and refuses attachment feedback", async () => {
  registerNodeMaterialPipeline();
  const rec = createRecordingGl(),
    gl = rec.gl as WebglContext,
    renderer = new WebglRenderer();
  const draws = vi.fn();
  gl.drawBuffers = draws;
  await renderer.initialize({
    canvas: {
      width: 4,
      height: 1,
      getContext: () => gl,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  const source = new RenderTarget({ width: 4, height: 1 }),
    target = new RenderTarget({ width: 4, height: 1 }),
    tag = new RenderTarget({ width: 4, height: 1 });
  const graph: ShaderGraph = {
    domain: "screen",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
    ],
    color: 0,
    attachments: { tag: 1 },
  };
  const pass = {
    kind: "effect",
    source: source.colorTexture,
    target,
    attachments: { tag },
    effect: { kind: "graph", graph },
  } as const;
  try {
    renderer.renderEffect(pass);
    expect(draws).toHaveBeenCalledWith([
      GL.COLOR_ATTACHMENT0,
      GL.COLOR_ATTACHMENT0 + 1,
    ]);
    draws.mockClear();
    renderer.renderEffect({ ...pass, attachments: { tag: source } });
    expect(draws).not.toHaveBeenCalled();
  } finally {
    source.dispose();
    target.dispose();
    tag.dispose();
    renderer.dispose();
  }
});
