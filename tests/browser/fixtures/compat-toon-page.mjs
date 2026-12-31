import * as F from "fourJS/compat/webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/toon-material-import-page.json" with { type: "json" };

/** Reuse the recorded r187 scenes, including their lights, material tables and embedded ramp pixels. */
window.compatToonPasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(16, 16);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const { source, pixel } = recordedPage(recording)(
    gpu ? "webgpu classic" : "webgl classic",
  );
  const rows = [];
  async function draw(scene, expected) {
    renderer.render(scene, camera);
    const bytes = await renderer.readRenderTargetPixelsAsync(
      target,
      8,
      8,
      1,
      1,
    );
    rows.push([Array.from(bytes), expected]);
  }
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const loader = new F.ObjectLoader();
    for (const [index, data] of source.entries()) {
      const scene = loader.parse(data.scene);
      const mesh = scene.getObjectByProperty("uuid", data.mesh);
      try {
        await draw(scene, pixel[index]);
      } finally {
        mesh.native.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.material.gradientMap?.dispose();
        mesh.material.map?.dispose();
        scene.getObjectByProperty("type", "DirectionalLight").dispose();
      }
    }

    // Verify that edits to one mesh are seen during the very next draw.
    // A local red source and a directional blue source address opposite
    // ends of the same ramp. Indirect green is independent of that ramp.
    const scene = new F.Scene();
    const gradient = new F.DataTexture(
      Uint8Array.of(32, 192),
      2,
      1,
      F.RedFormat,
    );
    const material = new F.MeshToonMaterial({ gradientMap: gradient });
    const mesh = new F.Mesh(new F.PlaneGeometry(2, 2), material);
    const point = new F.PointLight(0xff0000, Math.PI, 0, 0);
    point.position.set(0, 0, -1);
    const sun = new F.DirectionalLight(0x0000ff, Math.PI);
    sun.position.set(0, 0, 1);
    const sky = new F.HemisphereLight(0x00ff00, 0, Math.PI / 2);
    sky.position.set(0, 0, 1);
    scene.add(mesh, sun, point, sky);
    try {
      await draw(scene, [32, 128, 192, 255]);
      point.position.z = 1;
      sun.position.z = -1;
      await draw(scene, [192, 128, 32, 255]);
      gradient.image.data.set([16, 128]);
      gradient.needsUpdate = true;
      await draw(scene, [128, 128, 16, 255]);
      material.gradientMap = null;
      await draw(scene, [255, 128, 179, 255]);
      point.visible = false;
      sky.visible = false;
      material.color.setRGB(0, 0, 0.5);
      material.emissive.setRGB(0.25, 0, 0);
      await draw(scene, [64, 0, 89, 255]);
    } finally {
      mesh.native.dispose();
      mesh.geometry.dispose();
      material.dispose();
      gradient.dispose();
      point.dispose();
      sun.dispose();
    }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.compatToon = "ready";
