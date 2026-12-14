import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { ShadowMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerShadowPipeline,
  registerSkinningPipeline as glSkin,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerSkinningPipeline as gpuSkin,
} from "@fourjs/render-webgpu";
import {
  Bone,
  Skeleton,
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

// Only the final bone moves the caster. A uniform fallback, a bind pose,
// or a stale atlas offset cannot move the shadow between the two probes.
window.rigShadow = async (gpu) => {
  if (gpu) gpuSkin();
  else {
    glSkin();
    registerShadowPipeline();
  }
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(16, 16);
  const target = new RenderTarget({ width: 16, height: 16 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const sun = new DirectionalLight({
    castShadow: true,
    shadow: { extent: 2, mapSize: 64, far: 10, bias: 0 },
  });
  sun.position.z = 2;
  const receiver = new Mesh(
    planeGeometry({ width: 2, height: 2 }),
    new ShadowMaterial({ opacity: 0.5 }),
  );
  receiver.castShadow = false;
  receiver.receiveShadow = true;
  const plane = planeGeometry({ width: 0.8, height: 2 });
  const count = 513;
  const bones = Array.from({ length: count }, () => new Bone());
  const binds = new Float32Array(count * 16);
  for (let i = 0; i < count; i++)
    for (let j = 0; j < 4; j++) binds[i * 16 + j * 5] = 1;
  const n = plane.positions.length / 3;
  const geometry = new BufferGeometry({
    positions: plane.positions,
    indices: plane.indices,
    uvs: plane.uvs,
    normals: plane.normals,
    joints: Uint16Array.from({ length: n * 4 }, (_, i) =>
      i % 4 === 0 ? count - 1 : 0,
    ),
    weights: Float32Array.from({ length: n * 4 }, (_, i) =>
      i % 4 === 0 ? 1 : 0,
    ),
  });
  const material = new UnlitMaterial({
    colorWrite: false,
    depthWrite: false,
    shadowSide: "double",
  });
  const caster = new Mesh(geometry, material);
  caster.skinningMode = "texture";
  caster.add(...bones);
  caster.skeleton = new Skeleton(bones, binds);
  caster.castShadow = true;
  const scene = new Scene();
  scene.add(receiver, caster, sun);
  const viewport = {
    ...createFullscreenViewport(camera),
    clearColor: [1, 1, 1, 1],
  };
  const rows = [];
  try {
    for (const x of [-0.5, 0.5]) {
      bones[count - 1].position.set(x, 0, 0.4);
      resolveWorldTransforms(scene);
      renderer.render(scene, [viewport], undefined, target);
      const bytes = new Uint8Array(await renderer.readPixels(target));
      rows.push([3, 12].map((column) => bytes[(8 * 16 + column) * 4]));
    }
    return rows;
  } finally {
    plane.dispose();
    geometry.dispose();
    material.dispose();
    receiver.geometry.dispose();
    receiver.material.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.rigShadow = "ready";
