import { Plane, Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  ClippingGroup,
  Mesh,
  RenderTarget,
  setMaterialClippingPlanes,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as registerGlPicking,
  registerShadowPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as registerGpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads matching color, depth, picking and shadow silhouettes for world-space clipping. */
export async function probeWorldClipping(
  backend: "webgl" | "webgpu",
  grouped = false,
  reversedDepthBuffer = false,
) {
  registerShadowPipeline();
  registerGlPicking();
  registerGpuPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(16, 16);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const geometry = planeGeometry({ width: 2, height: 2 });
  const frontMaterial = new UnlitMaterial({
      shadowSide: "double",
      color: [1, 0, 0, 1],
    }),
    backMaterial = new UnlitMaterial({ color: [0, 0, 1, 1] });
  const front = new Mesh(geometry, frontMaterial),
    back = new Mesh(geometry, backMaterial);
  front.position.x = 0.125;
  back.position.z = -0.5;
  back.renderOrder = 1;
  const scene = new Scene();
  const group = new ClippingGroup();
  scene.add(group, back);
  group.add(front);
  resolveWorldTransforms(scene);
  const target = new RenderTarget({ width: 16, height: 16 });
  const sample = async () => {
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    return [
      [4, 4],
      [12, 4],
      [4, 12],
      [12, 12],
    ].map(([x, y]) =>
      Array.from(pixels.slice((y * 16 + x) * 4, (y * 16 + x) * 4 + 3)),
    );
  };
  const planes = [
    new Plane(new Vector3(1, 0, 0), 0),
    new Plane(new Vector3(0, 1, 0), 0),
  ];
  const configure = (intersection = false) => {
    if (!grouped)
      return setMaterialClippingPlanes(
        frontMaterial,
        planes,
        intersection ? "intersection" : "union",
      );
    group.clippingPlanes = planes;
    group.clipIntersection = intersection;
    group.clipShadows = true;
    return group;
  };
  let clip = configure();
  const picking = renderer.createPickingService();
  const receiverMaterial = new LitMaterial({ color: [1, 1, 1, 1] });
  try {
    const union = await sample();
    picking.update(scene, view);
    const ids = [];
    for (const [x, y] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [-0.5, 0.5],
      [0.5, 0.5],
    ])
      ids.push(
        (await picking.pick({ viewport: view, ndcX: x, ndcY: y })).nodeId ===
          front.id,
      );
    clip.dispose();
    clip = configure(true);
    const intersection = await sample();
    planes[0].constant = -0.8;
    const moved = await sample();
    planes[0].constant = 0;
    scene.remove(back);
    const receiver = new Mesh(geometry, receiverMaterial);
    receiver.position.z = -0.5;
    receiver.castShadow = false;
    const sun = new DirectionalLight({
      castShadow: true,
      shadow: { extent: 2, mapSize: 64, far: 10 },
    });
    sun.position.z = 2;
    scene.add(receiver, sun);
    frontMaterial.colorWrite = false;
    frontMaterial.depthWrite = false;
    resolveWorldTransforms(scene);
    const shadows = await sample();
    group.clipShadows = false;
    const fullCaster = grouped ? await sample() : shadows;
    clip.dispose();
    frontMaterial.colorWrite = frontMaterial.depthWrite = true;
    scene.remove(receiver, sun);
    scene.add(back);
    return {
      union,
      ids,
      intersection,
      moved,
      shadows,
      fullCaster,
      reset: await sample(),
    };
  } finally {
    clip.dispose();
    picking.dispose();
    receiverMaterial.dispose();
    frontMaterial.dispose();
    backMaterial.dispose();
    target.dispose();
    geometry.dispose();
    renderer.dispose();
  }
}
