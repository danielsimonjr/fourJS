import * as F from "fourJS/compat/webgpu";

/** Sample the depth of a previous draw through an ordinary material and a depth cube. */
async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const result = new F.RenderTarget(16, 16);
  const target = new F.WebGLRenderTarget(16, 16);
  const depth = new F.DepthTexture();
  const cubeDepth = new F.CubeDepthTexture();
  const cube = new F.WebGLCubeRenderTarget(16, { depthTexture: cubeDepth });
  const camera = new F.OrthographicCamera(-2, 2, 2, -2, 1, 11);
  camera.position.z = 5;
  const lens = new F.PerspectiveCamera(60, 1, 1, 11);
  const probe = new F.CubeCamera(1, 11, cube);
  const scene = new F.Scene(),
    preview = new F.Scene(),
    cubes = new F.Scene(),
    background = new F.Scene();
  const plane = new F.PlaneGeometry(1.4, 1.4),
    screen = new F.PlaneGeometry(4, 4),
    box = new F.BoxGeometry();
  const solid = new F.MeshBasicMaterial({ color: 0xff0000 });
  const near = new F.Mesh(plane, solid),
    far = new F.Mesh(plane, solid);
  near.position.set(-1, 1, 2);
  far.position.set(1, -1, -3);
  scene.add(near, far);
  const horizontal = new F.Mesh(box, solid),
    vertical = new F.Mesh(box, solid);
  horizontal.position.set(2.5, 0, 0);
  vertical.position.set(0, 4.5, 0);
  cubes.add(horizontal, vertical);
  const map = new F.MeshBasicMaterial({ map: depth });
  const fullscreen = new F.Mesh(screen, map);
  preview.add(fullscreen);
  const rows: number[][] = [];
  async function read(x: number, y: number) {
    rows.push(
      Array.from(
        await renderer.readRenderTargetPixelsAsync(result, x, y, 1, 1),
      ),
    );
  }
  async function sample(x: number, y: number, z: number) {
    lens.up.set(0, y ? 0 : 1, y ? 1 : 0);
    lens.lookAt(x, y, z);
    renderer.setRenderTarget(result);
    renderer.render(background, lens);
    await read(8, 8);
  }
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    target.depthTexture = depth;
    renderer.render(scene, camera);
    renderer.setRenderTarget(result);
    renderer.render(preview, camera);
    await read(4, 12);
    await read(12, 4);
    await read(4, 4);
    near.position.z = -1;
    target.setSize(8, 8);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(result);
    renderer.render(preview, camera);
    await read(4, 12);
    await probe.update(renderer, cubes);
    background.background = cubeDepth;
    await sample(1, 0, 0);
    await sample(0, 1, 0);
    await sample(-1, 0, 0);
    renderer.setRenderTarget(cube, 1);
    lens.lookAt(1, 0, 0);
    await renderer.renderAsync(cubes, lens);
    await sample(-1, 0, 0);
    await sample(0, 1, 0);
    return rows;
  } finally {
    for (const m of [near, far, horizontal, vertical, fullscreen])
      m.native.dispose();
    map.dispose();
    solid.dispose();
    plane.dispose();
    screen.dispose();
    box.dispose();
    target.dispose();
    result.dispose();
    cube.dispose();
    depth.dispose();
    cubeDepth.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    probeDepthTextures: typeof draw;
  }
}
window.probeDepthTextures = draw;
document.body.dataset.compatDepth = "ready";
