import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";

/** Exercise the automatic GGX texture binding through two texels, then switch to diffuse. */
window.compatLightResponse = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(8, 8);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  const scene = new F.Scene();
  const roughness = T.uniform(1.5 / 16);
  const color = T.vec3(0.75, 0.25, 0.125);
  const material = new F.MeshBasicNodeMaterial({
    colorNode: T.EnvironmentBRDF({
      roughness,
      dotNV: 4.5 / 16,
      specularColor: color,
      specularF90: 1,
    }),
  });
  const geometry = new F.PlaneGeometry(4, 4);
  const mesh = new F.Mesh(geometry, material);
  mesh.position.z = -2;
  scene.add(mesh);
  async function read() {
    renderer.render(scene, camera);
    return Array.from(
      await renderer.readRenderTargetPixelsAsync(target, 4, 4, 1, 1),
    );
  }
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const first = await read();
    roughness.value = 13.5 / 16;
    const second = await read();
    material.colorNode = T.BRDF_Lambert({ diffuseColor: color });
    return [first, second, await read()];
  } finally {
    mesh.native.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
};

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

/** Linear light probes test the live classic material bindings without display transfer. */
window.compatClassicPasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(16, 16);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  const scene = new F.Scene();
  const diffuse = new F.MeshLambertMaterial({
    color: new F.Color(0.25, 0.125, 0.0625),
  });
  const glossy = new F.MeshPhongMaterial({
    color: 0,
    specular: new F.Color(0.125, 0.25, 0),
    shininess: 6,
  });
  const geometry = new F.PlaneGeometry(4, 4);
  const mesh = new F.Mesh(geometry, diffuse);
  const texel = new F.DataTexture(Uint8Array.of(128, 0, 255, 32), 1, 1);
  const sky = new F.HemisphereLight(0xff0000, 0x0000ff, Math.PI);
  const ambient = new F.AmbientLight(0xffffff, Math.PI * 0.5);
  const sun = new F.DirectionalLight(0xffffff, Math.PI);
  sun.position.set(0, 0, 2);
  mesh.position.z = -2;
  scene.add(mesh, sun);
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
    renderer.setClearColor(0x00ff00);
    renderer.setRenderTarget(target);
    await read();
    diffuse.map = texel;
    await read();
    diffuse.setValues({ alphaTest: 0.5 });
    await read();
    diffuse.setValues({ map: null, alphaTest: 0 });
    sun.visible = false;
    scene.add(ambient);
    await read();
    ambient.visible = false;
    diffuse.color.setHex(0xffffff);
    scene.add(sky);
    sky.position.set(0, 0, 1);
    await read();
    sky.position.z = -1;
    await read();
    sky.position.set(0, 1, 0);
    await read();
    sky.layers.set(1);
    await read();
    sun.visible = true;
    mesh.material = glossy;
    await read();
    glossy.shininess = 14;
    await read();
    glossy.specularMap = texel;
    await read();
    glossy.specular.setRGB(0, 0, 0);
    glossy.setValues({
      emissive: new F.Color(0.25, 0.25, 0.125),
      emissiveIntensity: 2,
      emissiveMap: texel,
    });
    await read();
    glossy.setValues({ displacementMap: texel, displacementScale: 3 });
    await read();
    glossy.displacementBias = -1;
    await read();
    return pixels;
  } finally {
    mesh.native.dispose();
    geometry.dispose();
    diffuse.dispose();
    glossy.dispose();
    texel.dispose();
    target.dispose();
    renderer.dispose();
  }
};
