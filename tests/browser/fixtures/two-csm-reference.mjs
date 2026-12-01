import * as T from "three/webgpu";
import { uniform, vec4 } from "three/tsl";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";

/** Encode each independently selected reference visibility in its own color channel. */
async function measure(gpu) {
  const renderer = new T.WebGPURenderer({ forceWebGL: !gpu });
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.BasicShadowMap;
  const target = new T.RenderTarget(16, 16);
  renderer.setRenderTarget(target);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const projections = [];
  for (let i = 0; i < 2; i++) {
    const light = new T.DirectionalLight();
    light.position.set(0, 0, 2);
    light.castShadow = true;
    light.shadow.mapSize.set(128, 128);
    scene.add(light, light.target);
    projections.push(
      new CSMShadowNode(light, { cascades: 2, maxFar: 4, mode: "uniform" }),
    );
  }
  const red = uniform(0),
    green = uniform(1);
  const geometry = new T.PlaneGeometry(2, 2),
    half = new T.PlaneGeometry(1, 2);
  const material = new T.MeshBasicNodeMaterial();
  material.fragmentNode = vec4(
    red.mix(1, projections[0].r).mul(0.8),
    green.mix(1, projections[1].r).mul(0.7),
    0,
    1,
  );
  const receiver = new T.Mesh(geometry, material);
  receiver.receiveShadow = true;
  const hidden = new T.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const blocker = new T.Mesh(half, hidden);
  blocker.castShadow = true;
  scene.add(receiver, blocker);
  const frames = [];
  try {
    for (const [x, r, g, strength, freeze] of [
      [-0.5, 0, 1],
      [0.5, 0, 1],
      [0.5, 1, 1],
      [0.5, 1, 0],
      [0.5, 1, 1, [0.25, 0.75]],
      [0.5, 1, 1, [0, 0]],
      [-0.5, 1, 1, [1, 1]],
      [0.5, 1, 1, null, "primary"],
      [0.5, 1, 1, null, "refresh"],
      [-0.5, 1, 1, null, "both"],
    ]) {
      if (freeze === "primary")
        for (const cascade of projections[0].lights)
          cascade.shadow.autoUpdate = false;
      if (freeze === "refresh")
        for (const cascade of projections[0].lights)
          cascade.shadow.needsUpdate = true;
      if (freeze === "both")
        for (const cascade of projections[1].lights)
          cascade.shadow.autoUpdate = false;
      blocker.position.set(x, 0, 1.5);
      if (strength)
        projections.forEach((node, i) => {
          for (const cascade of node.lights)
            cascade.shadow.intensity = strength[i];
        });
      red.value = r;
      green.value = g;
      // r187 deduplicates updates per camera and animation frame.
      await new Promise(requestAnimationFrame);
      renderer.render(scene, camera);
      const row = [];
      for (const pixel of [2, 13]) {
        const rgba = await renderer.readRenderTargetPixelsAsync(
          target,
          pixel,
          8,
          1,
          1,
        );
        row.push(Array.from(rgba.slice(0, 3)));
      }
      frames.push(row);
    }
    return frames;
  } finally {
    for (const node of projections) {
      node.dispose();
      node.light.dispose();
    }
    geometry.dispose();
    half.dispose();
    material.dispose();
    hidden.dispose();
    target.dispose();
    renderer.dispose();
  }
}
window.measureTwoCsm = measure;
document.body.dataset.twoCsm = "ready";
