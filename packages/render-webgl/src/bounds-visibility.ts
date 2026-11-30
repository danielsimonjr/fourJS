import { FourError } from "@fourjs/core";
import type { Box3, Matrix4 } from "@fourjs/math";
import { projectVisibilityBounds, type RenderTarget } from "@fourjs/render";
import {
  GL,
  createLinkedProgram,
  requireUniform,
  type GlQuery,
  type GlProgramHandle,
  type GlFramebuffer,
} from "./gl-program.js";
import type { WebglRenderer } from "./webgl-renderer.js";
import { webglTargetResources } from "./target-resources.js";

const ANY_SAMPLES_PASSED = 0x8c2f;
const DRAW_FRAMEBUFFER = 0x8ca9;
const vertex = `#version 300 es
uniform float nearestDepth;
void main() {
  gl_Position=vec4(float((gl_VertexID<<1)&2)*2.0-1.0,float(gl_VertexID&2)*2.0-1.0,nearestDepth*2.0-1.0,1.0);
}`;
const fragment = `#version 300 es
precision highp float;
out vec4 color;
void main(){color=vec4(0.0);}`;

/** Tests world bounds against a rendered full-viewport target without modifying its contents.
 * Supply the camera's forward OpenGL projection × view matrix; the query accounts for the target's stored depth convention. Results preserve input order.
 * True means some part of the projected bounds may be visible, including near-plane crossings.
 */
export async function queryWebglBoundsVisibility(
  renderer: WebglRenderer,
  target: RenderTarget,
  viewProjection: Matrix4,
  boxes: readonly Box3[],
): Promise<boolean[]> {
  const [gl, targets] = renderer[webglTargetResources]();
  const record = renderer.contextLost ? null : targets?.acquire(target);
  const framebuffer = record?.multisample?.framebuffer ?? record?.framebuffer;
  if (!gl || !framebuffer || !target.depth)
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      "Visibility queries require a live WebGL depth target.",
    );
  const regions = boxes.map((box) =>
    projectVisibilityBounds(box, viewProjection, target.width, target.height),
  );
  const output = regions.map((region) => region === true);
  if (regions.every((region) => typeof region === "boolean")) return output;
  if (
    !gl.createQuery ||
    !gl.beginQuery ||
    !gl.endQuery ||
    !gl.getQueryParameter ||
    !gl.deleteQuery
  )
    throw new FourError(
      "UNSUPPORTED_GPU_FEATURE",
      "WebGL occlusion queries unavailable.",
    );
  const queries: { index: number; query: GlQuery }[] = [];
  const program = createLinkedProgram(
    gl,
    "bounds-visibility",
    vertex,
    fragment,
  );
  try {
    const nearestDepth = requireUniform(
      gl,
      program,
      "nearestDepth",
      "bounds-visibility",
    );
    const oldFramebuffer = gl.getParameter(0x8ca6) as GlFramebuffer | null;
    const oldProgram = gl.getParameter(0x8b8d) as GlProgramHandle | null;
    const viewport = gl.getParameter(0x0ba2) as [
      number,
      number,
      number,
      number,
    ];
    const mask = gl.getParameter(0x0c23) as [
      boolean,
      boolean,
      boolean,
      boolean,
    ];
    const depthMask = gl.getParameter(0x0b72) as boolean;
    const depthFunc = gl.getParameter(0x0b74) as number;
    const flags = [
      GL.DEPTH_TEST,
      GL.STENCIL_TEST,
      GL.CULL_FACE,
      GL.SCISSOR_TEST,
      0x8c89,
      0x8037,
    ];
    const enabled = flags.map((flag) => Boolean(gl.getParameter(flag)));
    try {
      gl.bindFramebuffer(DRAW_FRAMEBUFFER, framebuffer);
      gl.useProgram(program);
      for (const flag of flags) gl.disable(flag);
      gl.enable(GL.DEPTH_TEST);
      gl.depthFunc(target.reversedDepthBuffer ? GL.GEQUAL : GL.LEQUAL);
      gl.depthMask(false);
      gl.colorMask(false, false, false, false);
      for (let i = 0; i < regions.length; i++) {
        const region = regions[i];
        if (typeof region === "boolean") continue;
        const query = gl.createQuery();
        if (!query)
          throw new FourError(
            "INVALID_APPLICATION_STATE",
            "WebGL could not allocate an occlusion query.",
          );
        queries.push({ index: i, query });
        gl.viewport(region.x, region.y, region.width, region.height);
        gl.uniform1f(
          nearestDepth,
          target.reversedDepthBuffer ? 1 - region.depth : region.depth,
        );
        gl.beginQuery(ANY_SAMPLES_PASSED, query);
        try {
          gl.drawArrays(GL.TRIANGLES, 0, 3);
        } finally {
          gl.endQuery(ANY_SAMPLES_PASSED);
        }
      }
    } finally {
      gl.bindFramebuffer(DRAW_FRAMEBUFFER, oldFramebuffer);
      gl.useProgram(oldProgram);
      gl.viewport(...viewport);
      gl.colorMask(...mask);
      gl.depthMask(depthMask);
      gl.depthFunc(depthFunc);
      flags.forEach((flag, i) => {
        if (enabled[i]) gl.enable(flag);
        else gl.disable(flag);
      });
    }
    const last = queries[queries.length - 1].query;
    while (!gl.getQueryParameter(last, GL.QUERY_RESULT_AVAILABLE)) {
      if (gl.isContextLost())
        throw new FourError(
          "CONTEXT_LOST",
          "WebGL context lost during occlusion query.",
        );
      await new Promise<void>((resolve) =>
        (
          globalThis as unknown as {
            setTimeout(fn: () => void, ms: number): unknown;
          }
        ).setTimeout(resolve, 1),
      );
    }
    for (const { index, query } of queries)
      output[index] = Boolean(gl.getQueryParameter(query, GL.QUERY_RESULT));
    return output;
  } finally {
    for (const { query } of queries) gl.deleteQuery(query);
    gl.deleteProgram(program);
  }
}
