import { it, expect } from "vitest";
import * as T from "three";
import {
  pmremLodToRoughness,
  float16Words,
  decodeFloat16,
} from "@fourjs/render";
import { createPanoramaPmrem } from "../src/panorama-pmrem.js";

// Record the actual CubeCamera submissions made by the WebGL generator.
// The recording verifies target selection, mip sizes and shader inputs.
// It does not simulate shader execution.
function recordingRenderer() {
  const draws = [];
  return {
    draws,
    xr: { enabled: false },
    coordinateSystem: T.WebGLCoordinateSystem,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget(target, face, mip) {
      this.target = target;
      this.face = face;
      this.mip = mip;
    },
    render(mesh) {
      const uniforms = mesh.material.uniforms;
      draws.push({
        face: this.face,
        mip: this.mip,
        target: this.target,
        roughness: uniforms.roughness?.value,
        source: uniforms.envMap.value,
      });
    },
  };
}

it(
  "matches the WebGL equirectangular face and roughness schedule, retaining HDR energy in native levels",
  { timeout: 120000 },
  () => {
    const width = 16,
      height = 8;
    const data = Float32Array.from(
      { length: 4 * width * height },
      (_, i) => [2, 0.25, 0.5, 1][i % 4],
    );
    const texture = new T.DataTexture(
      data,
      width,
      height,
      T.RGBAFormat,
      T.FloatType,
    );
    texture.mapping = T.EquirectangularReflectionMapping;
    const renderer = recordingRenderer();
    const generator = new T.PMREMGenerator(renderer);
    const target = generator.fromEquirectangular(texture);
    try {
      const native = createPanoramaPmrem({ width, height, data });
      expect(native.size).toBe(target.width);
      expect(native.maxLod + 1).toBe(target.texture.mipmaps.length);
      const initial = renderer.draws.slice(0, 6);
      expect(initial.map((draw) => draw.face)).toEqual([0, 1, 2, 3, 4, 5]);
      for (const draw of initial) {
        expect(draw.source).toBe(texture);
        expect(draw.target.width).toBe(native.size);
      }
      const filtered = renderer.draws.slice(6);
      expect(filtered).toHaveLength(6 * (native.maxLod + 1));
      for (const [i, draw] of filtered.entries()) {
        expect(draw.source).toBe(initial[0].target.texture);
        expect(draw.target).toBe(target);
        expect(draw.face).toBe(i % 6);
        expect(draw.mip).toBe(Math.floor(i / 6));
        const { width: w, height: h } = target.texture.mipmaps[draw.mip];
        expect(native.levels[draw.mip]).toHaveLength(6 * w * h * 8);
        expect(draw.roughness).toBeCloseTo(
          pmremLodToRoughness(draw.mip, native.maxLod),
          12,
        );
        const words = float16Words(native.levels[draw.mip]);
        // A constant environment is unchanged by normalized GGX convolution.
        for (let c = 0; c < 3; c++)
          expect(decodeFloat16(words[draw.face * w * h * 4 + c])).toBeCloseTo(
            data[c],
            3,
          );
      }
    } finally {
      target.dispose();
      texture.dispose();
      generator.dispose();
    }
  },
);
