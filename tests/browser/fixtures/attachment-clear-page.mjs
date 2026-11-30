import * as T from "three";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, clearWebglTarget } from "@fourjs/render-webgl";
import { WebgpuRenderer, clearWebgpuTarget } from "@fourjs/render-webgpu";
import { webglTargetResources } from "../../../packages/render-webgl/dist/target-resources.js";
import { webgpuTargetResources } from "../../../packages/render-webgpu/dist/target-resources.js";

// Probe at window depth .5, stencil ref 3, preserving both attachments.
function glProbe(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`,
    ],
    [
      gl.FRAGMENT_SHADER,
      `#version 300 es
precision highp float;out vec4 c;void main(){c=vec4(0.,1.,0.,1.);}`,
    ],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  return {
    draw() {
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(false);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 3, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.viewport(0, 0, 2, 2);
      gl.useProgram(program);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteProgram(program);
    },
  };
}
function gpuProbe(renderer, target) {
  const [device, targets] = renderer[webgpuTargetResources](),
    record = targets.acquire(target);
  const code = `@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.,.5,1.);}
@fragment fn fs()->@location(0) vec4f{return vec4f(0.,1.,0.,1.);}`;
  const module = device.createShaderModule({ code });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: {
      module,
      entryPoint: "fs",
      targets: [{ format: record.colorFormat }],
    },
    primitive: { topology: "triangle-list" },
    multisample: { count: target.samples },
    depthStencil: {
      format: record.depthFormat,
      depthCompare: "less",
      depthWriteEnabled: false,
      stencilFront: { compare: "equal" },
      stencilBack: { compare: "equal" },
    },
  });
  return () => {
    const encoder = device.createCommandEncoder(),
      pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: record.multisampleView ?? record.colorView,
            ...(record.multisampleView
              ? { resolveTarget: record.colorView }
              : {}),
            loadOp: "load",
            storeOp: "store",
          },
        ],
        depthStencilAttachment: {
          view: record.depthView,
          depthLoadOp: "load",
          depthStoreOp: "store",
          stencilLoadOp: "load",
          stencilStoreOp: "store",
        },
      });
    pass.setPipeline(pipeline);
    pass.setStencilReference(3);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
}
window.probeAttachmentClear = async (gpu) => {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const r = new T.WebGLRenderer({ stencil: true }),
    gl = r.getContext(),
    refProbe = glProbe(gl);
  const refTarget = new T.WebGLRenderTarget(2, 2, { stencilBuffer: true });
  r.setRenderTarget(refTarget);
  const result = [];
  const events = [
    [{ color: [1, 0, 0, 1], depth: 0.25, stencil: 3 }, true],
    [{ depth: 0.75 }, true],
    [{ color: [0, 0, 1, 1] }, false],
    [{ stencil: 1 }, true],
    [{ stencil: 3 }, true],
    [{ depth: 0.25, color: [1, 0, 0, 1] }, true],
  ];
  for (const samples of [1, 4]) {
    const t = new RenderTarget({ width: 2, height: 2, stencil: true, samples });
    const nativeGl = gpu ? null : canvas.getContext("webgl2"),
      nativeProbe = gpu ? null : glProbe(nativeGl),
      probeGpu = gpu ? gpuProbe(renderer, t) : null;
    try {
      for (const [v, draw] of events) {
        if (v.color) gl.clearColor(...v.color);
        if (v.depth !== undefined) gl.clearDepth(v.depth);
        if (v.stencil !== undefined) gl.clearStencil(v.stencil);
        gl.depthMask(true);
        r.clear(!!v.color, v.depth !== undefined, v.stencil !== undefined);
        if (draw) refProbe.draw();
        const expected = new Uint8Array(16);
        r.readRenderTargetPixels(refTarget, 0, 0, 2, 2, expected);
        if (gpu) {
          clearWebgpuTarget(renderer, t, v);
          if (draw) probeGpu();
        } else {
          clearWebglTarget(renderer, t, v);
          if (draw) {
            const [, targets] = renderer[webglTargetResources](),
              record = targets.acquire(t);
            nativeGl.bindFramebuffer(
              nativeGl.FRAMEBUFFER,
              record.multisample?.framebuffer ?? record.framebuffer,
            );
            nativeProbe.draw();
            record.multisample?.resolve();
            nativeGl.bindFramebuffer(nativeGl.FRAMEBUFFER, null);
          }
        }
        const got = new Uint8Array(await renderer.readPixels(t));
        if (String(got) !== String(expected))
          throw Error(
            JSON.stringify({
              samples,
              v,
              draw,
              got: [...got],
              expected: [...expected],
            }),
          );
        result.push([...got.slice(0, 4)]);
      }
    } finally {
      nativeProbe?.dispose();
      t.dispose();
    }
  }
  refProbe.dispose();
  refTarget.dispose();
  r.dispose();
  renderer.dispose();
  return result;
};
document.body.dataset.attachmentClear = "ready";
