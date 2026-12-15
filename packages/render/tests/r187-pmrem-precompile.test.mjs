import * as T from "three";
import { it, expect } from "vitest";

// r187-only contract. The native CPU panorama filter has no shader warmup
// hook. Recording the subsequent conversion checks what precompilation buys
// the WebGL caller without making GPU timing or compilation claims.
it("requests one precompile per input layout and reuses each material for all six conversion draws", () => {
  const compiled = [],
    draws = [];
  const renderer = {
    xr: { enabled: false },
    coordinateSystem: T.WebGLCoordinateSystem,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget() {},
    compile(mesh) {
      compiled.push(mesh.material);
    },
    render(mesh) {
      draws.push(mesh.material);
    },
  };
  const generator = new T.PMREMGenerator(renderer);
  const cube = new T.CubeTexture(
    Array.from({ length: 6 }, () => ({ width: 4, height: 4 })),
  );
  const panorama = new T.DataTexture(new Uint8Array(16 * 8 * 4), 16, 8);
  panorama.mapping = T.EquirectangularReflectionMapping;
  let first, second;
  try {
    for (let i = 0; i < 2; i++) {
      generator.compileCubemapShader();
      generator.compileEquirectangularShader();
    }
    expect(draws).toHaveLength(0);
    expect(compiled).toHaveLength(2);
    const [cubemap, equirect] = compiled;
    expect(cubemap.fragmentShader).toContain("samplerCube envMap");
    expect(equirect.fragmentShader).toContain("sampler2D envMap");
    first = generator.fromCubemap(cube);
    expect(draws.length).toBeGreaterThan(6);
    for (const material of draws.slice(0, 6)) expect(material).toBe(cubemap);
    expect(cubemap.uniforms.envMap.value).toBe(cube);
    draws.length = 0;
    second = generator.fromEquirectangular(panorama);
    expect(draws.length).toBeGreaterThan(6);
    for (const material of draws.slice(0, 6)) expect(material).toBe(equirect);
    expect(equirect.uniforms.envMap.value).toBe(panorama);
    expect(compiled).toHaveLength(2);
  } finally {
    generator.dispose();
    first?.dispose();
    second?.dispose();
    cube.dispose();
    panorama.dispose();
  }
});
