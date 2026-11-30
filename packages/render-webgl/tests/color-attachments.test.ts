import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { WebglColorAttachmentPass, WebglRenderer } from "../src/index.js";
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
