import { packLightProbeGrids } from "@fourjs/render";
import { GL, type WebglContext } from "./gl-program.js";
import { setGlProbeGrid } from "./gl-probe-grid-registry.js";
import { sampling } from "./gl-probe-grid-shader.js";

const GRID_UNIT = 16;
const UBO = 0x8a11;
const UBO_BINDING = 1;
function createState(gl: WebglContext) {
  const useTexture = Number(gl.getParameter(0x8872)) > GRID_UNIT;
  const limit = Number(gl.getParameter(useTexture ? 0x0d33 : 0x8a30));
  const buffer = useTexture ? null : gl.createBuffer();
  const texture = useTexture ? gl.createTexture() : null;
  if (!buffer && !texture)
    throw new Error("Could not allocate light probe grid storage.");
  let previous: Float32Array | undefined;
  function upload(data: Float32Array) {
    if (texture) {
      const width = Math.min(limit, data.length / 4);
      const height = Math.ceil(data.length / (width * 4));
      if (height > limit)
        throw new RangeError(
          "Light probe grids exceed the WebGL texture size.",
        );
      const pixels = new Float32Array(width * height * 4);
      pixels.set(data);
      const active = Number(gl.getParameter(0x84e0));
      gl.activeTexture(GL.TEXTURE0 + GRID_UNIT);
      gl.bindTexture(GL.TEXTURE_2D, texture);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.NEAREST);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.NEAREST);
      gl.texImage2D(
        GL.TEXTURE_2D,
        0,
        0x8814,
        width,
        height,
        0,
        GL.RGBA,
        GL.FLOAT,
        pixels,
      );
      gl.activeTexture(active);
    } else {
      if (data.byteLength > limit)
        throw new RangeError(
          "Light probe grids exceed the WebGL uniform block size.",
        );
      const padded = new Float32Array(limit / 4);
      padded.set(data);
      gl.bindBuffer(UBO, buffer);
      gl.bufferData(UBO, padded, 0x88e8);
      gl.bindBufferBase!(UBO, UBO_BINDING, buffer);
      gl.bindBuffer(UBO, null);
    }
    previous = data;
  }
  return {
    texture,
    buffer,
    limit,
    update(grids: Parameters<typeof packLightProbeGrids>[0]) {
      if (!grids.length && previous?.[0] === 0) return;
      const data = packLightProbeGrids(grids);
      if (
        previous?.length === data.length &&
        data.every((v, i) => v === previous![i])
      )
        return;
      upload(data);
    },
  };
}
const states = new WeakMap<WebglContext, ReturnType<typeof createState>>();
function state(gl: WebglContext) {
  let record = states.get(gl);
  if (!record) {
    record = createState(gl);
    states.set(gl, record);
  }
  return record;
}
/** Enables spatial irradiance probe grids before WebGL renderer initialization. */
export function registerGlLightProbeGrids(): void {
  setGlProbeGrid({
    shader(gl, source) {
      if (!source.includes("vec3 hemisphereAmbient(")) return source;
      const { texture, limit } = state(gl);
      const read = texture
        ? "uniform highp sampler2D gridTexture; vec4 gridRead(int i){int w=textureSize(gridTexture,0).x;return texelFetch(gridTexture,ivec2(i%w,i/w),0);}"
        : `layout(std140) uniform FourProbeGridBlock {vec4 gridValues[${Math.floor(limit / 16)}];}; vec4 gridRead(int i){return gridValues[i];}`;
      return source
        .replace(
          "vec3 hemisphereAmbient(",
          read + "\n" + sampling + "\nvec3 hemisphereAmbient(",
        )
        .replace(
          "if ((useHemisphere & 1)",
          "indirect += gridIrradiance(vWorldPosition,n); if ((useHemisphere & 1)",
        );
    },
    resolve(gl, program) {
      if (state(gl).texture) {
        const location = gl.getUniformLocation(program, "gridTexture");
        return () => {
          if (location !== null) gl.uniform1i(location, GRID_UNIT);
        };
      }
      const block = gl.getUniformBlockIndex!(program, "FourProbeGridBlock");
      gl.uniformBlockBinding!(program, block, UBO_BINDING);
      return () => {};
    },
    update(gl, lights) {
      state(gl).update(lights.probeGrids);
    },
    release(gl, lost) {
      const record = states.get(gl);
      if (!lost && record?.texture) gl.deleteTexture(record.texture);
      if (!lost && record?.buffer) gl.deleteBuffer(record.buffer);
      states.delete(gl);
    },
  });
}
