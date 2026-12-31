import * as F from "fourJS/compat/webgpu";

async function renderMorphs(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const scene = new F.Scene();
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const target = new F.RenderTarget(64, 64);
  const results: number[][] = [];
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    for (const count of [2, 6]) {
      const geometry = new F.PlaneGeometry(0.25, 0.25);
      const position = geometry.getAttribute("position");
      geometry.morphAttributes.position = Array.from(
        { length: count },
        (_, i) => {
          const values = position.toFloat32().slice();
          for (let j = 0; j < values.length; j += 3)
            values[j] += i === 0 ? -0.5 : 0.5;
          return new F.Float32BufferAttribute(values, 3);
        },
      );
      const mesh = new F.Mesh(
        geometry,
        new F.MeshBasicMaterial({ color: 0xff0000 }),
      );
      scene.add(mesh);
      const values = new Float32Array(2 * count);
      values[0] = values[values.length - 1] = 1;
      const mixer = new F.AnimationMixer(mesh);
      const action = mixer
        .clipAction(
          new F.AnimationClip("Shift", 1, [
            new F.NumberKeyframeTrack(".morphTargetInfluences", [0, 1], values),
          ]),
        )
        .play();
      const snapshot = async () => {
        renderer.render(scene, camera);
        const row = (await renderer.readRenderTargetPixelsAsync(
          target,
          0,
          32,
          64,
          1,
        )) as Uint8Array;
        results.push([16, 32, 48].map((x) => row[4 * x]));
      };
      try {
        action.setLoop(F.LoopOnce);
        action.clampWhenFinished = true;
        mixer.update(0);
        await snapshot();
        mixer.update(0.5);
        await snapshot();
        mixer.update(0.5);
        await snapshot();
        action.stop();
        await snapshot();
      } finally {
        scene.remove(mesh);
        mesh.dispose();
        mesh.material.dispose();
        geometry.dispose();
      }
    }
    return results;
  } finally {
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    renderMorphs: typeof renderMorphs;
  }
}
window.renderMorphs = renderMorphs;
document.body.dataset.morphs = "ready";
