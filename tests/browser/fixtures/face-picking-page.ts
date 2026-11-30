import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as glPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as gpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Samples ID targets from opposite sides of a triangle mesh, including reflected winding. */
export async function probeFacePicking(backend: "webgl" | "webgpu") {
  glPicking();
  gpuPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas });
  r.resize(8, 8);
  const service = r.createPickingService(),
    g = planeGeometry({ width: 2, height: 2 }),
    m = new UnlitMaterial();
  const mesh = new Mesh(g, m),
    scene = new Scene();
  scene.add(mesh);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = createFullscreenViewport(camera),
    hits: boolean[] = [];
  try {
    for (const projectionY of [1, -1]) {
      camera.projectionMatrix.elements[5] *= projectionY;
      for (const mirror of [1, -1])
        for (const flipped of [false, true])
          for (const side of ["front", "back", "double"] as const) {
            m.side = side;
            mesh.scale.set(mirror, 1, 1);
            mesh.rotation.set(0, flipped ? 1 : 0, 0, flipped ? 0 : 1);
            resolveWorldTransforms(scene);
            service.update(scene, view);
            hits.push(
              (await service.pick({ viewport: view, ndcX: 0, ndcY: 0 }))
                .nodeId === mesh.id,
            );
          }
    }
    return hits;
  } finally {
    service.dispose();
    g.dispose();
    m.dispose();
    r.dispose();
  }
}
