import { Vector3 } from "@fourjs/math";
import { VoxelConeTracer } from "@fourjs/render";
import { createConeTracer } from "three/addons/lighting/vxgi/VXGIConeTracer.js";
import * as T from "three/webgpu";
import { Fn, vec3, vec4, float } from "three/tsl";

/** Compares the complete native and r187 bake-to-cone paths over the same scene. */
export async function compareSceneCones(renderer, generated, upstream) {
  const tracer = new VoxelConeTracer(generated),
    reference = createConeTracer(upstream, {
      radianceNode: upstream.radianceNode,
      directionalNode: generated.directionalRadiance
        ? upstream.directionalNode
        : null,
    });
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 3),
    geometry = new T.PlaneGeometry(2, 2),
    material = new T.MeshBasicNodeMaterial();
  camera.position.z = 1;
  const scene = new T.Scene().add(new T.Mesh(geometry, material)),
    target = new T.RenderTarget(1, 1);
  let error = 0,
    highest = 0;
  try {
    renderer.setRenderTarget(target);
    for (const [x, angle] of [
      [0, 0],
      [0, 0.3],
      [0.9, 0.1],
    ]) {
      const origin = new Vector3(x, 0, -0.5),
        direction = new Vector3(0, 0, 1);
      const hit = tracer.trace(origin, direction, {
        tanHalfAngle: angle,
        maxDistance: 2,
      });
      highest = Math.max(highest, hit.color.z);
      material.fragmentNode = Fn(() => {
        const sample = reference(
          vec3(x, 0, -0.5),
          vec3(0, 0, 1),
          float(angle),
          float(2),
        );
        return vec4(sample.color, sample.alpha);
      })();
      material.needsUpdate = true;
      renderer.render(scene, camera);
      const pixels = await renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        1,
        1,
      );
      for (const [i, v] of [...hit.color.toArray(), hit.alpha].entries())
        error = Math.max(error, Math.abs(v - pixels[i] / 255));
    }
    return { error, highest };
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
    material.dispose();
    geometry.dispose();
  }
}
