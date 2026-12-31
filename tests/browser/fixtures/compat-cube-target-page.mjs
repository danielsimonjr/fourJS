import * as F from "fourJS/compat/webgpu";

/** Capture a translated probe, reuse the same texture for sky rendering, then redraw one face. */
window.compatCubePasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.RenderTarget(16, 16);
  const cube = new F.WebGLCubeRenderTarget(16);
  const probe = new F.CubeCamera(0.1, 10, cube);
  const lens = new F.PerspectiveCamera(60, 1, 0.1, 10);
  const scene = new F.Scene();
  const sky = new F.Scene();
  const geometry = new F.BoxGeometry(2, 2, 2);
  const axes = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  const colors = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0xff00ff, 0x00ffff];
  const rows = [];
  async function read(surface, face = 0) {
    rows.push(
      Array.from(
        await renderer.readRenderTargetPixelsAsync(
          surface,
          8,
          8,
          1,
          1,
          undefined,
          face,
        ),
      ),
    );
  }
  async function sample([x, y, z]) {
    lens.up.set(0, y ? 0 : 1, y ? 1 : 0);
    lens.lookAt(x, y, z);
    renderer.render(sky, lens);
    await read(target);
  }
  try {
    await renderer.init();
    probe.position.set(5, 8, 3);
    axes.forEach(([x, y, z], i) => {
      const mesh = new F.Mesh(
        geometry,
        new F.MeshBasicMaterial({ color: colors[i] }),
      );
      mesh.position.set(5 + x * 3, 8 + y * 3, 3 + z * 3);
      scene.add(mesh);
    });
    const marker = new F.Mesh(
      geometry,
      new F.MeshBasicMaterial({ color: 0xffff00 }),
    );
    marker.position.set(8, 9.875, 3);
    marker.scale.setScalar(0.55);
    scene.add(marker);
    renderer.setRenderTarget(target);
    sky.background = cube.texture;
    await probe.update(renderer, scene);
    if (renderer.getRenderTarget() !== target)
      throw new Error("lost the original target");
    for (let i = 0; i < 6; i++) await read(cube, i);
    for (const axis of axes) await sample(axis);
    await sample([1, 0.625, 0]);
    renderer.setRenderTarget(cube, 1);
    const solid = new F.Scene();
    solid.background = new F.Color(0xffffff);
    await renderer.renderAsync(solid, lens);
    renderer.setRenderTarget(target);
    await sample(axes[1]);
    await sample(axes[0]);
    return rows;
  } finally {
    for (const mesh of scene.children) mesh.material.dispose();
    geometry.dispose();
    cube.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.compatCube = "ready";
