import * as F from "fourJS/compat/webgpu";

/** Exercise retained native shader variants through the public mesh facade. */
window.compatSurfacePasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(16, 16);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  const scene = new F.Scene();
  const normal = new F.MeshNormalMaterial();
  const depth = new F.MeshDepthMaterial({ opacity: 0.5 });
  const geometry = new F.PlaneGeometry(4, 4);
  const mesh = new F.Mesh(geometry, depth);
  const mask = new F.DataTexture(Uint8Array.of(255, 0, 255, 255), 1, 1);
  const normals = new F.DataTexture(Uint8Array.of(255, 128, 255, 255), 1, 1);
  // Exact binary depth with distinct packed channels.
  mesh.position.z = -1 - 4 * (1 / 4 + 1 / 512 + 1 / 131072);
  scene.add(mesh);
  const pixels = [];
  async function read() {
    renderer.render(scene, camera);
    pixels.push(
      Array.from(
        await renderer.readRenderTargetPixelsAsync(target, 8, 8, 1, 1),
      ),
    );
  }
  try {
    await renderer.init();
    renderer.setClearColor(0xff0000);
    renderer.setRenderTarget(target);
    for (const packing of [
      F.BasicDepthPacking,
      F.RGDepthPacking,
      F.RGBDepthPacking,
      F.RGBADepthPacking,
    ]) {
      depth.depthPacking = packing;
      await read();
    }
    depth.setValues({
      depthPacking: F.BasicDepthPacking,
      alphaMap: mask,
      alphaTest: 0.5,
    });
    await read();
    depth.setValues({
      alphaTest: 0,
      displacementMap: mask,
      displacementScale: 0.5,
    });
    await read();
    depth.displacementBias = -0.5;
    await read();

    mesh.material = normal;
    await read();
    mesh.rotation.y = Math.PI / 3;
    normal.flatShading = true;
    await read();
    mesh.rotation.y = 0;
    normal.setValues({
      flatShading: false,
      normalMap: normals,
      normalScale: new F.Vector2(1, 0),
    });
    await read();
    normal.normalScale.x = 0;
    await read();
    normal.normalMapType = F.ObjectSpaceNormalMap;
    await read();
    return pixels;
  } finally {
    mesh.native.dispose();
    geometry.dispose();
    depth.dispose();
    normal.dispose();
    normals.dispose();
    mask.dispose();
    target.dispose();
    renderer.dispose();
  }
};

document.body.dataset.compatSurface = "ready";
