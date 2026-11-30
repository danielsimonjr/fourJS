import * as THREE from "three";
import { createThreeObjectLoader } from "fourJS";
import { RenderTarget, getEnvironmentLight } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerSkinningPipeline as registerGlSkinning,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerSkinningPipeline as registerGpuSkinning,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  resolveWorldTransforms,
  type OrthographicCamera,
} from "@fourjs/scene";
import { AnimationMixer } from "@fourjs/animation";

function producer(textureBackground: boolean) {
  const scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(-4, 4, 2, -2, 0.1, 20),
    group = new THREE.Group();
  scene.add(camera, group);
  camera.position.z = 4;
  scene.background = new THREE.Color(0.025, 0.04, 0.06);
  const sky = new THREE.DataTexture(
    new Uint8Array([6, 15, 20, 255, 6, 15, 20, 255]),
    2,
    1,
  );
  sky.needsUpdate = true;
  if (textureBackground) scene.background = sky;
  const environment = sky.clone();
  environment.mapping = THREE.EquirectangularReflectionMapping;
  environment.needsUpdate = true;
  scene.environment = environment;
  scene.environmentIntensity = 0.6;
  scene.environmentRotation.y = 0.2;
  scene.fog = new THREE.Fog(0x808080, 15, 20);
  const tex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  tex.needsUpdate = true;
  const textured = new THREE.MeshBasicMaterial({ map: tex }),
    white = new THREE.MeshBasicMaterial(),
    blue = new THREE.MeshBasicMaterial({ color: 0x0000ff });
  const panel = new THREE.PlaneGeometry(1.2, 1.1),
    base = new THREE.Mesh(panel, textured);
  base.position.set(-3, 1, 0);
  group.add(base);
  const batched = new THREE.BatchedMesh(4, 30, 43, white),
    bid = batched.addInstance(batched.addGeometry(panel));
  batched.setMatrixAt(bid, new THREE.Matrix4().makeTranslation(-1, 1, 0));
  batched.setColorAt(bid, new THREE.Color(0.2, 0.8, 0.35));
  group.add(batched);
  const sharedTriangles = new THREE.BufferGeometry().copy(panel);
  const instanced = new THREE.InstancedMesh(sharedTriangles, white, 1);
  instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1, 1, 0));
  instanced.setColorAt(0, new THREE.Color(1, 0.25, 0));
  group.add(instanced);
  const lod = new THREE.LOD(),
    near = new THREE.Mesh(panel, textured),
    far = new THREE.Mesh(panel, blue);
  lod.addLevel(near, 0);
  lod.addLevel(far, 9);
  lod.position.set(3, 1, 0);
  group.add(lod);
  const skinGeo = new THREE.BufferGeometry().copy(panel);
  skinGeo.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(new Uint16Array(16), 4),
  );
  skinGeo.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute(
      [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      4,
    ),
  );
  const skin = new THREE.SkinnedMesh(skinGeo, blue),
    bone = new THREE.Bone();
  bone.name = "mixedJoint";
  skin.position.set(-3, -1, 0);
  skin.add(bone);
  group.add(skin);
  const clip = new THREE.AnimationClip("raise", 1, [
    new THREE.VectorKeyframeTrack(
      "mixedJoint.position",
      [0, 1],
      [0, 0, 0, 0, 0.7, 0],
    ),
  ]);
  skin.animations = [clip];
  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-1.6, -1, 0),
    new THREE.Vector3(-0.4, -1, 0),
  ]);
  const line = new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff }),
    ),
    point = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(1, -1, 0)]),
      new THREE.PointsMaterial({
        color: 0xffff00,
        size: 5,
        sizeAttenuation: false,
      }),
    );
  const topologyOverlay = new THREE.Group();
  topologyOverlay.visible = false;
  topologyOverlay.add(
    new THREE.Points(skinGeo, point.material),
    new THREE.Points(sharedTriangles, point.material),
  );
  group.add(line, point, topologyOverlay);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ color: 0xff00ff, rotation: 0.25 }),
  );
  sprite.position.set(3, -1, 0);
  sprite.scale.set(0.7, 0.7, 1);
  group.add(sprite);
  const ambient = new THREE.AmbientLight(0xffffff, 1),
    sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.target = base;
  sun.position.set(-2, 2, 1);
  scene.add(ambient, sun);
  scene.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton([bone]), skin.matrixWorld);
  return { scene, camera, skin, clip, base, line, point, bone };
}
/** Loads and renders one mixed r187 scene through the public asset loader and reads two animation poses. */
export async function probeMixedThreeScene(backend: "webgl" | "webgpu") {
  return [
    ...(await compare(backend, false)),
    ...(await compare(backend, true)),
  ];
}
async function compare(
  backend: "webgl" | "webgpu",
  textureBackground: boolean,
) {
  const source = producer(textureBackground),
    wire = JSON.stringify(source.scene.toJSON()),
    ref = new THREE.ObjectLoader().parse(JSON.parse(wire)) as THREE.Scene,
    asset = await createThreeObjectLoader().load(
      new Response(wire),
      "mixed.json",
    ),
    refCamera = ref.getObjectByProperty(
      "uuid",
      source.camera.uuid,
    ) as THREE.OrthographicCamera,
    cam = asset.nodes.get(source.camera.uuid) as OrthographicCamera;
  const rig = asset.nodes.get(source.skin.uuid)!,
    bone = asset.nodes.get(source.bone.uuid)!;
  bone.transformAuthority = "animation";
  const nativeMixer = new AnimationMixer(asset.animationTarget(rig)),
    action = nativeMixer.play(asset.animations.get(source.clip.uuid));
  const refRig = ref.getObjectByProperty("uuid", source.skin.uuid)!,
    refMixer = new THREE.AnimationMixer(refRig);
  refMixer.clipAction(refRig.animations[0]).play();
  const width = 96,
    height = 48,
    rt = new THREE.WebGLRenderTarget(width, height),
    oracle = new THREE.WebGLRenderer();
  registerStandardPipeline();
  registerGlSkinning();
  registerGpuSkinning();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(width, height);
  const target = new RenderTarget({ width, height });
  try {
    const frames = [];
    for (const time of [0, 0.85]) {
      refMixer.setTime(time);
      action.seek(time);
      oracle.setRenderTarget(rt);
      oracle.render(ref, refCamera);
      const reference = new Uint8Array(width * height * 4);
      oracle.readRenderTargetPixels(rt, 0, 0, width, height, reference);
      resolveWorldTransforms(asset.root);
      renderer.render(
        asset.root,
        [createFullscreenViewport(cam)],
        undefined,
        target,
      );
      const pixels = new Uint8Array(await renderer.readPixels(target));
      const get = (a: Uint8Array, x: number, y: number) =>
        Array.from(a.subarray(4 * (x + y * width), 4 * (x + y * width) + 3));
      const samples = [
        [12, 36],
        [36, 36],
        [60, 36],
        [84, 36],
        [12, 9],
        [60, 12],
        [84, 12],
        [94, 2],
      ].map(([x, y]) => [get(pixels, x, y), get(reference, x, y)]);
      const lineSamples = (a: Uint8Array) => {
        let n = 0;
        for (let y = 9; y <= 14; y++)
          for (let x = 29; x <= 43; x++) {
            const i = 4 * (x + y * width);
            if (a[i] > 240 && a[i + 1] > 240 && a[i + 2] > 240) n++;
          }
        return n;
      };
      frames.push({
        samples,
        line: [lineSamples(pixels), lineSamples(reference)],
        nodeCount: asset.nodes.size,
        environment: getEnvironmentLight(asset.root)?.intensity,
      });
    }
    return frames;
  } finally {
    target.dispose();
    renderer.dispose();
    rt.dispose();
    oracle.dispose();
    asset.dispose();
  }
}
