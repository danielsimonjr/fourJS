import * as T from "three/webgpu";
import {
  vec2,
  inverseSqrt,
  faceForward,
  refract,
  dFdx,
  dFdy,
  float,
  min,
  texture,
  uniform,
  uv,
  vec4,
  select,
} from "three/tsl";
import createShader from "./generated.mjs";
import createWave from "./wave-emitted.mjs";
import { mainImage } from "./wave-r187.mjs";

/** Render the emitted module and a handwritten r187 shader with an algebraic loop count. */
export async function referenceOfflineTsl(gpu, pixels, frames) {
  const renderer = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const map = new T.DataTexture(new Uint8Array(pixels), 4, 4);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  const target = new T.RenderTarget(4, 4);
  target.texture.colorSpace = T.NoColorSpace;
  const geometry = new T.PlaneGeometry(2, 2),
    generatedMaterial = new T.MeshBasicNodeMaterial(),
    originalMaterial = new T.MeshBasicNodeMaterial();
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const mesh = new T.Mesh(geometry, generatedMaterial);
  scene.add(mesh);
  const cap = uniform(0),
    clock = uniform(0);
  const built = createShader({
    clock,
    uniforms: { cap, iResolution: uniform(new T.Vector2(4, 4)) },
    textures: { iChannel0: map },
  });
  const p = uv(),
    sample = texture(map, p);
  const steps = min(
    cap.ceil().max(0),
    select(p.x.lessThan(0.5), float(1), float(3)),
  );
  const incoming = vec2(p.x.sub(0.5), -0.75).normalize(),
    axis = vec2(0, 1);
  const ray = refract(incoming, faceForward(axis, incoming, axis), 0.75);
  const bend = ray.x
    .mul(inverseSqrt(p.x.add(2)))
    .add(0.5)
    .add(ray.y.mul(0.125));
  const original = vec4(
    sample.r.mul(0.5).add(steps.mul(0.0625)),
    sample.level(1).r,
    sample.bias(1).r.mul(0.5).add(clock.mul(0.125)),
    sample
      .grad(dFdx(p), dFdy(p))
      .r.mul(0.25)
      .add(p.y.mul(0.25))
      .add(bend.mul(0.25)),
  );
  try {
    await renderer.init();
    generatedMaterial.fragmentNode = built;
    originalMaterial.fragmentNode = original;
    const render = async (material) => {
      mesh.material = material;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      // Return tightly packed, bottom-up rows on both backends.
      const bytes = await renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        4,
        4,
      );
      const stride = bytes.length >= 3 * 256 + 16 ? 256 : 16;
      return Array.from({ length: 4 }, (_, row) => {
        const offset = (gpu ? 3 - row : row) * stride;
        return Array.from(bytes.subarray(offset, offset + 16));
      }).flat();
    };
    const output = [];
    for (const [bound, time] of frames) {
      cap.value = bound;
      clock.value = time;
      output.push({
        emitted: await render(generatedMaterial),
        upstream: await render(originalMaterial),
      });
    }
    generatedMaterial.fragmentNode = createWave({
      uniforms: { iResolution: uniform(new T.Vector2(4, 4)) },
    });
    originalMaterial.fragmentNode = mainImage();
    generatedMaterial.needsUpdate = originalMaterial.needsUpdate = true;
    return {
      frames: output,
      wave: await render(generatedMaterial),
      originalWave: await render(originalMaterial),
    };
  } finally {
    map.dispose();
    target.dispose();
    geometry.dispose();
    generatedMaterial.dispose();
    originalMaterial.dispose();
    await renderer.dispose();
  }
}
