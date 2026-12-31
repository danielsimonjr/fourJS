import {
  CubeTexture,
  CubeTextureLoader,
  DataTexture,
  EquirectangularReflectionMapping,
  Mesh,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  type PMREMTarget,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
  WebGLRenderTarget,
} from "fourJS/compat/three";

import {
  PMREMGenerator as WebGPUPMREM,
  WebGPURenderer,
} from "fourJS/compat/webgpu";
import { RoomEnvironment } from "fourJS/compat/addons/environments/RoomEnvironment.js";
import { ColorEnvironment } from "fourJS/compat/addons/environments/ColorEnvironment.js";

function raster(color: string, width = 2) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = 2;
  const painter = canvas.getContext("2d")!;
  painter.fillStyle = color;
  painter.fillRect(0, 0, width, 2);
  return canvas.toDataURL();
}

// The camera faces -Z, then -X. The compatibility cube's +X and -X
// images live in the reflected frame, while the metal sphere reflects +Z.
async function probe() {
  const faces = [
    "#ff0000",
    "#0000ff",
    "#00ff00",
    "#ffff00",
    "#ff00ff",
    "#00ffff",
  ];
  const cube = await new CubeTextureLoader().loadAsync(
    faces.map((color) => raster(color)),
  );
  const sky = await new TextureLoader().loadAsync(raster("#00ff00", 4));
  sky.mapping = EquirectangularReflectionMapping;
  sky.colorSpace = SRGBColorSpace;
  const renderer = new WebGLRenderer();
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.1, 10);
  camera.position.z = 2;
  const ball = new Mesh(
    new SphereGeometry(0.75, 32, 16),
    new MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 1 }),
  );
  const target = new WebGLRenderTarget(17, 17);
  const sample = async () => {
    renderer.render(scene, camera);
    return Array.from(
      await renderer.readRenderTargetPixelsAsync(target, 8, 8, 1, 1),
    ).slice(0, 3);
  };
  try {
    renderer.setRenderTarget(target);
    scene.background = cube;
    const forward = await sample();
    camera.rotation.y = Math.PI / 2;
    const left = await sample();
    camera.rotation.y = 0;
    scene.backgroundRotation.y = Math.PI;
    const reversed = await sample();
    scene.background = sky;
    const panorama = await sample();
    scene.add(ball);
    scene.environment = cube;
    const metal = await sample();
    scene.environmentIntensity = 0;
    const dark = await sample();
    scene.environment = sky;
    scene.environmentIntensity = 1;
    const green = await sample();
    const gl = renderer.getContext() as WebGL2RenderingContext;
    return {
      forward,
      left,
      reversed,
      panorama,
      metal,
      dark,
      green,
      error: gl.getError(),
    };
  } finally {
    target.dispose();
    ball.material.dispose();
    ball.geometry.dispose();
    cube.dispose();
    sky.dispose();
    renderer.dispose();
  }
}

// The center of a metal plane reflects +Z. Its polished surface sees one
// face, then roughness blends some of the surrounding green into magenta.
async function prefilter(gpu: boolean) {
  const renderer = gpu ? new WebGPURenderer() : new WebGLRenderer();
  const generator =
    renderer instanceof WebGPURenderer
      ? new WebGPUPMREM(renderer)
      : new PMREMGenerator(renderer);
  const target = new WebGLRenderTarget(17, 17);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const scene = new Scene();
  const plane = new Mesh(
    new PlaneGeometry(2, 2),
    new MeshStandardMaterial({ metalness: 1, roughness: 0 }),
  );
  scene.add(plane);
  const cube = new CubeTexture(
    Array.from({ length: 6 }, (_, i) => ({
      width: 4,
      height: 4,
      data: Uint8Array.from(
        { length: 64 },
        (_, c) => (i === 4 ? [255, 0, 255, 255] : [0, 255, 0, 255])[c % 4],
      ),
    })),
  );
  const sky = new DataTexture(
    Uint8Array.from({ length: 32 }, (_, i) => [0, 128, 0, 255][i % 4]),
    4,
    2,
  );
  sky.colorSpace = SRGBColorSpace;
  const sample = async () => {
    renderer.render(scene, camera);
    return Array.from(
      await renderer.readRenderTargetPixelsAsync(target, 8, 8, 1, 1),
    ).slice(0, 3);
  };
  let filtered: PMREMTarget | undefined;
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    filtered = generator.fromCubemap(cube);
    cube.dispose();
    scene.environment = filtered.texture;
    const polished = await sample();
    plane.material.roughness = 1;
    const rough = await sample();
    generator.fromEquirectangular(sky, filtered);
    sky.dispose();
    generator.dispose();
    const updated = await sample();
    scene.environmentIntensity = 0.5;
    const dimmed = await sample();
    scene.remove(plane);
    scene.background = filtered.texture;
    const background = await sample();
    filtered.dispose();
    const cleared = await sample();
    return { polished, rough, updated, dimmed, background, cleared };
  } finally {
    generator.dispose();
    target.dispose();
    filtered?.dispose();
    cube.dispose();
    sky.dispose();
    plane.native.dispose();
    plane.geometry.dispose();
    plane.material.dispose();
    renderer.dispose();
  }
}

// Four adjacent surfaces sample scene, overridden, rotated and scene
// reflections in order. The end panels must never inherit their neighbours.
async function surfaces(gpu: boolean) {
  const renderer = gpu ? new WebGPURenderer() : new WebGLRenderer();
  const generator =
    renderer instanceof WebGPURenderer
      ? new WebGPUPMREM(renderer)
      : new PMREMGenerator(renderer);
  const target = new WebGLRenderTarget(36, 9);
  const camera = new OrthographicCamera(-2, 2, 0.5, -0.5, 0.1, 10);
  camera.position.z = 2;
  const scene = new Scene();
  const geometry = new PlaneGeometry();
  const surface = { metalness: 1, roughness: 0 };
  const first = new MeshStandardMaterial(surface);
  const middle = new MeshStandardMaterial(surface);
  const rotated = new MeshPhysicalMaterial(surface);
  const last = new MeshStandardMaterial(surface);
  const panels = [first, middle, rotated, last].map((material, i) => {
    const panel = new Mesh(geometry, material);
    panel.position.x = i - 1.5;
    panel.renderOrder = i;
    scene.add(panel);
    return panel;
  });
  const cube = (colors: number[][]) =>
    new CubeTexture(
      Array.from({ length: 6 }, (_, face) => ({
        width: 4,
        height: 4,
        data: Uint8Array.from(
          { length: 64 },
          (_, channel) => colors[face % colors.length][channel % 4],
        ),
      })),
    );
  const blue = cube([[0, 0, 255, 255]]);
  const split = cube([
    [255, 0, 0, 255],
    [0, 255, 0, 255],
  ]);
  const sample = async () => {
    renderer.render(scene, camera);
    const data = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      4,
      36,
      1,
    );
    return [4, 13, 22, 31].map((x) => Array.from(data.slice(4 * x, 4 * x + 3)));
  };
  let filtered: PMREMTarget | undefined;
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    filtered = generator.fromCubemap(split);
    scene.environment = blue;
    middle.envMap = rotated.envMap = filtered.texture;
    rotated.envMapRotation.y = Math.PI;
    rotated.envMapIntensity = 0.5;
    const overrides = await sample();
    scene.environment = null;
    middle.envMapRotation.copy(rotated.envMapRotation);
    rotated.envMapIntensity = 0;
    const isolated = await sample();
    scene.environment = blue;
    scene.environmentIntensity = 0.25;
    middle.envMap = null;
    rotated.envMapIntensity = 1;
    const inherited = await sample();
    filtered.dispose();
    const released = await sample();
    scene.environment = null;
    const cleared = await sample();
    return { overrides, isolated, inherited, released, cleared };
  } finally {
    for (const panel of panels) {
      panel.native.dispose();
      panel.material.dispose();
    }
    generator.dispose();
    geometry.dispose();
    target.dispose();
    filtered?.dispose();
    blue.dispose();
    split.dispose();
    renderer.dispose();
  }
}

async function scenePmrem(gpu: boolean) {
  const renderer = gpu ? new WebGPURenderer() : new WebGLRenderer();
  const generator =
    renderer instanceof WebGPURenderer
      ? new WebGPUPMREM(renderer)
      : new PMREMGenerator(renderer);
  const target = new WebGLRenderTarget(17, 17);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const scene = new Scene();
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    metalness: 1,
    roughness: 0.15,
  });
  const sphere = new Mesh(new SphereGeometry(0.75, 24, 12), material);
  scene.add(sphere);
  const room = new RoomEnvironment();
  const tinted = new ColorEnvironment(0x00ff00);
  let roomEnv: PMREMTarget | undefined;
  let greenEnv: PMREMTarget | undefined;
  const sample = async () => {
    renderer.render(scene, camera);
    return Array.from(
      await renderer.readRenderTargetPixelsAsync(target, 8, 8, 1, 1),
    ).slice(0, 3);
  };
  try {
    await renderer.init();
    roomEnv =
      generator instanceof WebGPUPMREM
        ? await generator.fromSceneAsync(room, 0.04, 0.1, 100, { size: 32 })
        : generator.fromScene(room, 0.04, 0.1, 100, { size: 32 });
    renderer.setRenderTarget(target);
    scene.environment = roomEnv.texture;
    const studioLit = await sample();

    greenEnv =
      generator instanceof WebGPUPMREM
        ? await generator.fromSceneAsync(tinted, 0, 0.1, 100, { size: 16 })
        : generator.fromScene(tinted, 0, 0.1, 100, { size: 16 });
    scene.environment = greenEnv.texture;
    const greenLit = await sample();
    return { studioLit, greenLit };
  } finally {
    sphere.geometry.dispose();
    material.dispose();
    room.dispose();
    tinted.dispose();
    roomEnv?.dispose();
    greenEnv?.dispose();
    target.dispose();
    generator.dispose();
    renderer.dispose();
  }
}

declare global {
  interface Window {
    probeCompatibilityEnvironment: typeof probe;
    probeMaterialEnvironments: typeof surfaces;
    probeCompatibilityPMREM: typeof prefilter;
    probeScenePMREM: typeof scenePmrem;
  }
}
window.probeMaterialEnvironments = surfaces;
window.probeCompatibilityPMREM = prefilter;
window.probeCompatibilityEnvironment = probe;
window.probeScenePMREM = scenePmrem;
document.body.dataset.compatEnvironment = "ready";
