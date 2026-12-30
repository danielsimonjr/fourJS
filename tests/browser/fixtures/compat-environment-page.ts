import {
  CubeTextureLoader,
  EquirectangularReflectionMapping,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
  WebGLRenderTarget,
} from "fourJS/compat/three";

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

declare global {
  interface Window {
    probeCompatibilityEnvironment: typeof probe;
  }
}
window.probeCompatibilityEnvironment = probe;
document.body.dataset.compatEnvironment = "ready";
