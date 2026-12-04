import { createIesLoader } from "@fourjs/assets";
import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial, StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, createIesTexture } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerShadowPipeline,
  registerGlShadowAtlas,
  registerGlIesLights,
} from "@fourjs/render-webgl";
import { WebgpuRenderer, registerWebgpuIesLights } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  SpotLight,
  Scene,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";

export async function probeIesLight(backend: "webgl" | "webgpu") {
  registerGlIesLights();
  registerWebgpuIesLights();
  registerStandardPipeline();
  registerShadowPipeline();
  registerGlShadowAtlas();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const map = createIesTexture(
    await createIesLoader().load(
      new Response(
        "IESNA:LM-63-2002\nTILT=NONE\n1 1000 1 3 5 1 2 0 0 0\n1 1 10\n0 45 180\n0 90 180 270 360\n20 0 0 20 25 0 20 100 0 20 25 0 20 0 0",
      ),
      "lamp.ies",
    ),
  );
  const radial = createIesTexture(
    await createIesLoader().load(
      new Response(
        "IESNA:LM-63-2002\nTILT=NONE\n1 1000 1 3 1 1 2 0 0 0\n1 1 10\n0 45 180\n0\n100 40 0",
      ),
      "round.ies",
    ),
  );
  const target = new RenderTarget({ width: 33, height: 33 });
  const geom = planeGeometry({ width: 4, height: 4 });
  const diffuse = new LitMaterial({
      shadowSide: "double",
      color: [1, 1, 1, 1],
    }),
    physical = new StandardMaterial({ baseColor: [1, 1, 1, 1], roughness: 1 });
  const receiver = new Mesh(geom, diffuse),
    standard = new Mesh(geom, physical);
  standard.visible = false;
  receiver.receiveShadow = true;
  // fourJS meshes cast by default; the fixture's `emptyShadow` row needs the
  // map genuinely empty, so the receiver must not fill it with its own depth
  // (#1454: r187's addend rule no longer cushions a self-casting receiver).
  receiver.castShadow = false;
  const blockGeometry = planeGeometry({ width: 0.2, height: 0.8 }),
    block = new Mesh(blockGeometry, diffuse);
  block.castShadow = true;
  block.position.set(0.49, 0, 0.5);
  block.visible = false;
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      bottom: -2,
      top: 2,
      near: 0.1,
      far: 10,
    });
  camera.position.set(0, 0, 3);
  camera.updateProjectionMatrix();
  const lamp = new SpotLight({
    iesMap: map,
    intensity: 1,
    innerConeAngle: 0.03,
    outerConeAngle: 0.1,
    shadow: { mapSize: 128, near: 0.05, far: 5, bias: 0.002 },
  });
  lamp.position.set(0, 0, 1);
  scene.add(camera, lamp, receiver, standard, block);
  const sample = async () => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return [
      [16, 16],
      [24, 16],
      [8, 16],
      [16, 24],
    ].map(([x, y]) => bytes[(33 * y + x) * 4]);
  };
  try {
    lamp.iesMap = radial;
    const initialRadial = await sample();
    lamp.iesMap = map;
    const first = await sample();
    lamp.rotation.set(0, 0, 1, 0);
    const rotated = await sample();
    lamp.rotation.set(0, 0, 0, 1);
    lamp.iesMap = radial;
    const symmetric = await sample();
    lamp.iesMap = null;
    const analytic = await sample();
    lamp.iesMap = map;
    lamp.outerConeAngle = 1.1;
    lamp.castShadow = true;
    const emptyShadow = await sample();
    block.visible = true;
    const shadow = await sample();
    block.visible = false;
    lamp.castShadow = false;
    standard.visible = true;
    receiver.visible = false;
    const pbr = await sample();
    standard.visible = false;
    receiver.visible = true;
    lamp.intensity = 0.5;
    const second = new SpotLight({ iesMap: radial, intensity: 0.5 });
    second.position.copy(lamp.position);
    scene.add(second);
    const combined = await sample();
    second.iesMap = map;
    const shared = await sample();
    second.iesMap = radial;
    radial.data!.fill(0);
    radial.markDirty();
    const updated = await sample();
    return {
      initialRadial,
      first,
      rotated,
      symmetric,
      analytic,
      emptyShadow,
      shadow,
      pbr,
      combined,
      shared,
      updated,
    };
  } finally {
    renderer.dispose();
    target.dispose();
    geom.dispose();
    blockGeometry.dispose();
    diffuse.dispose();
    physical.dispose();
    map.dispose();
    radial.dispose();
  }
}
