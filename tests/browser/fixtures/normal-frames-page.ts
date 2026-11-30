import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  registerPickingPipeline as registerGlPicking,
  registerStandardPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerPickingPipeline as registerGpuPicking,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  Bone,
  Skeleton,
  MorphWeights,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Measures signed normal-map axes under an oblique light on both material layers. */
export async function probeNormalFrames(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  registerGlPicking();
  registerGpuPicking();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(17, 17);
  const target = new RenderTarget({ width: 17, height: 17 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new StandardMaterial({
    baseColor: [1, 1, 1, 1],
    ior: 1,
    roughness: 1,
  });
  const lamp = new DirectionalLight({ intensity: 0.5 });
  const angle = 0.7;
  lamp.transform.rotation.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
  const mesh = new Mesh(geometry, material);
  scene.add(mesh, camera, lamp);
  resolveWorldTransforms(scene);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const plusX = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(172, 128, 247, 255),
  });
  const plusY = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 172, 247, 255),
  });
  const ramp = new Texture({
    width: 2,
    height: 1,
    filter: "linear",
    data: Uint8Array.of(0, 64, 200, 255, 255, 64, 200, 255),
  });
  const picking = renderer.createPickingService();
  const pick = async () => {
    picking.update(scene, view);
    return (
      (await picking.pick({ viewport: view, ndcX: 0, ndcY: 0 })).nodeId ===
      mesh.id
    );
  };
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    const offset = 4 * (8 * 17 + 8);
    return Array.from(bytes.slice(offset, offset + 3));
  };
  const frame = (x: number, y: number, w: number) => {
    const tangents = new Float32Array((geometry.positions.length / 3) * 4);
    for (let i = 0; i < tangents.length; i += 4) tangents.set([x, y, 0, w], i);
    geometry.tangents = tangents;
    geometry.markDirty();
  };
  try {
    material.heightMapped = true;
    material.normalMap = ramp;
    material.normalScale = 0;
    const flatHeight = (await read())[0];
    material.normalScale = 1;
    const ascending = (await read())[0];
    material.normalScale = -1;
    const descending = (await read())[0];
    material.normalMap = plusX;
    const constantHeight = (await read())[0];
    material.normalScale = 1;
    material.heightMapped = false;
    material.normalMap = plusX;
    const derivative = (await read())[0];
    frame(1, 0, 1);
    const authored = (await read())[0];
    frame(0, 1, 1);
    const turned = (await read())[0];
    material.normalMap = plusY;
    frame(0, 1, -1);
    const mirrored = (await read())[0];
    material.normalMapFlipY = true;
    const flipped = (await read())[0];
    material.normalMap = null;
    material.setBaseColor(0, 0, 0, 1);
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.4;
    material.clearcoatNormalMap = plusY;
    const coatMirrored = (await read())[0];
    material.clearcoatNormalMapFlipY = true;
    const coatFlipped = (await read())[0];
    geometry.tangents = undefined;
    geometry.markDirty();
    material.clearcoatNormalMap = plusX;
    const coatDerivative = (await read())[0];
    frame(1, 0, 1);
    const coatAuthored = (await read())[0];
    material.clearcoat = 0;
    material.clearcoatNormalMap = null;
    material.normalMap = plusX;
    material.normalMapFlipY = false;
    material.setBaseColor(1, 1, 1, 1);
    geometry.tangents1 = geometry.positions.map((_, i) =>
      i % 3 === 1 ? 1 : 0,
    );
    geometry.extraMorphTargets = [
      {
        positions: geometry.positions.map((v, i) => v + (i % 3 === 0 ? 4 : 0)),
      },
    ];
    const weights = new MorphWeights([0, 0]);
    mesh.addComponent(weights);
    const morphRest = (await read())[0];
    mesh.morphTargetWeights![0] = 0.5;
    const morphHalf = (await read())[0];
    mesh.morphTargetWeights![0] = 1;
    const morphTurned = (await read())[0];
    const morphHit = await pick();
    mesh.morphTargetWeights![1] = 1;
    const morphMoved = (await read())[0];
    const movedHit = await pick();
    mesh.morphTargetWeights![1] = 0;
    geometry.joints = new Uint16Array(geometry.vertexCount * 4);
    geometry.weights = Float32Array.from(
      { length: geometry.vertexCount * 4 },
      (_, i) => (i % 4 === 0 ? 1 : 0),
    );
    const bone = new Bone();
    scene.add(bone);
    mesh.skeleton = new Skeleton([bone]);
    const nativeSkinRest = (await read())[0];
    const nativeRestHit = await pick();
    bone.position.set(4, 0, 0);
    resolveWorldTransforms(scene);
    const nativeSkinMoved = (await read())[0];
    const nativeMovedHit = await pick();
    return {
      flatHeight,
      ascending,
      descending,
      constantHeight,
      nativeSkinRest,
      nativeSkinMoved,
      nativeRestHit,
      nativeMovedHit,
      morphHit,
      movedHit,
      morphRest,
      morphHalf,
      morphTurned,
      morphMoved,
      derivative,
      authored,
      turned,
      mirrored,
      flipped,
      coatMirrored,
      coatFlipped,
      coatDerivative,
      coatAuthored,
    };
  } finally {
    picking.dispose();
    for (const resource of [
      mesh,
      ramp,
      plusX,
      plusY,
      geometry,
      material,
      target,
      renderer,
    ])
      resource.dispose();
  }
}
