import * as F from "fourJS/compat/webgpu";

/** Exercise retained native shader variants through the public mesh facade. */
window.compatSurfacePasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(16, 16);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  const scene = new F.Scene();
  const normal = new F.MeshNormalMaterial();
  const distance = new F.MeshDistanceMaterial({
    nearDistance: 1,
    farDistance: 5,
  });
  const capture = new F.MeshMatcapMaterial();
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
    mesh.position.z = -3;
    mesh.material = distance;
    distance.referencePosition.z = -1;
    await read();
    distance.referencePosition.z = 1;
    await read();
    distance.alphaMap = mask;
    distance.alphaTest = 0.5;
    await read();
    mesh.material = capture;
    capture.matcap = mask;
    await read();
    capture.color.setHex(0x0000ff);
    await read();
    capture.alphaMap = mask;
    capture.alphaTest = 0.5;
    await read();
    return pixels;
  } finally {
    mesh.native.dispose();
    geometry.dispose();
    depth.dispose();
    normal.dispose();
    distance.dispose();
    capture.dispose();
    normals.dispose();
    mask.dispose();
    target.dispose();
    renderer.dispose();
  }
};

/** A hidden caster covers the left half of a transparent receiver. */
window.compatShadowPasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(16, 16);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const scene = new F.Scene();
  const receiver = new F.Mesh(
    new F.PlaneGeometry(2, 2),
    new F.ShadowMaterial({ opacity: 0.5 }),
  );
  receiver.receiveShadow = true;
  const caster = new F.Mesh(
    new F.PlaneGeometry(1, 2),
    new F.MeshBasicMaterial({
      shadowSide: F.DoubleSide,
      colorWrite: false,
      depthWrite: false,
    }),
  );
  caster.position.set(-0.5, 0, 0.4);
  caster.castShadow = true;
  const sun = new F.DirectionalLight();
  sun.position.set(0, 0, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(64, 64);
  Object.assign(sun.shadow.camera, {
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    far: 10,
  });
  scene.add(receiver, caster, sun, sun.target);

  const frames = [];
  async function sample() {
    renderer.render(scene, camera);
    const row = await renderer.readRenderTargetPixelsAsync(target, 0, 8, 16, 1);
    frames.push([3, 12].map((x) => Array.from(row.slice(4 * x, 4 * x + 4))));
  }
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    renderer.setClearColor(new F.Color(0.25, 0.5, 1), 1);
    await sample();
    renderer.shadowMap.enabled = true;
    await sample();
    renderer.setClearColor(new F.Color(0.25, 0.5, 1), 0);
    await sample();
    renderer.setClearColor(new F.Color(0.25, 0.5, 1), 1);
    receiver.material.color.r = 1;
    receiver.material.opacity = 1;
    await sample();
    sun.shadow.intensity = 0.25;
    await sample();
    receiver.receiveShadow = false;
    await sample();
    receiver.receiveShadow = true;
    sun.castShadow = false;
    await sample();
    return frames;
  } finally {
    for (const mesh of [receiver, caster]) {
      mesh.native.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
    sun.dispose();
    target.dispose();
    renderer.dispose();
  }
};

document.body.dataset.compatSurface = "ready";
