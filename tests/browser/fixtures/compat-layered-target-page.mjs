import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";

/** Check slice selection, row orientation, direct reads and shader sampling of GPU-only storage. */
window.compatLayerPasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 8);
  camera.position.z = 2;
  const probe = new F.RenderTarget(4, 4);
  const scene = new F.Scene(),
    sample = new F.Scene();
  const top = new F.Mesh(
    new F.PlaneGeometry(2, 1),
    new F.MeshBasicMaterial({ color: 0x00ff00 }),
  );
  top.position.y = 0.5;
  scene.add(top);
  const quad = new F.Mesh(
    new F.PlaneGeometry(2, 2),
    new F.MeshBasicNodeMaterial(),
  );
  sample.add(quad);
  const rows = [];
  async function read(target, layer = 0, mip = 0, y = 0) {
    const data = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      y,
      1,
      1,
      undefined,
      layer,
      mip,
    );
    rows.push([...data]);
    if (!gpu) {
      const sync = data.slice().fill(0);
      renderer.readRenderTargetPixels(target, 0, y, 1, 1, sync, layer, mip);
      if (!sync.every((value, i) => value === data[i]))
        throw new Error("WebGL reads disagree");
    }
  }
  async function shade(node) {
    quad.material.colorNode = node;
    renderer.setRenderTarget(probe);
    renderer.render(sample, camera);
    await read(probe);
  }
  try {
    await renderer.init();
    for (const Constructor of [
      F.RenderTarget3D,
      F.WebGL3DRenderTarget,
      F.WebGLArrayRenderTarget,
    ]) {
      const target = new Constructor(4, 4, 4, { generateMipmaps: true });
      const volume = Constructor !== F.WebGLArrayRenderTarget;
      const last = volume ? 1 : 3;
      const map = target.texture;
      try {
        top.visible = false;
        renderer.setRenderTarget(target, 1);
        scene.background = new F.Color(0xff0000);
        renderer.render(scene, camera);
        renderer.setRenderTarget(target, 2);
        top.visible = true;
        scene.background = new F.Color(0x0000ff);
        renderer.render(scene, camera);
        top.visible = false;
        renderer.setRenderTarget(target, last, 1);
        scene.background = new F.Color(0xffff00);
        renderer.render(scene, camera);
        await read(target, 1);
        await read(target, 2);
        await read(target, 2, 0, 3);
        await read(target, last, 1);
        await read(target, 0, 1);
        await shade(
          volume
            ? T.texture3DLevel(map, T.vec3(0.125, 0.875, 0.625), 0)
            : T.texture(map, T.vec2(0.125, 0.875)).depth(2).level(0),
        );
        await shade(
          volume
            ? T.texture3DLoad(map, T.vec3(0, 0, 2))
            : T.textureLoad(map, T.vec2(0, 0)).depth(2),
        );
        await shade(
          volume
            ? T.texture3D(map, T.vec3(0.25, 0.25, 0.75)).level(1)
            : T.textureLevel(map, T.vec2(0.25, 0.25), 1).depth(last),
        );
        const node = volume
          ? T.texture3DLoad(map, T.vec3(0, 0, 1))
          : T.textureLoad(map, T.vec3(0, 0, 1));
        await shade(node);
        target.setSize(2, 2, 2);
        scene.background = new F.Color(0xff00ff);
        renderer.setRenderTarget(target, 1);
        renderer.render(scene, camera);
        await shade(node);
      } finally {
        target.dispose();
      }
    }
    for (const options of [
      { format: F.RedFormat },
      { format: F.RGFormat },
      { type: F.HalfFloatType },
    ]) {
      const target = new F.WebGLArrayRenderTarget(3, 1, 2, options);
      try {
        renderer.setRenderTarget(target, 1);
        scene.background = new F.Color(0xffffff);
        renderer.render(scene, camera);
        await read(target, 1);
        await shade(T.textureLoad(target.texture, T.vec3(0, 0, 1)));
      } finally {
        target.dispose();
      }
    }
    return rows;
  } finally {
    for (const object of [quad, top]) {
      object.material.dispose();
      object.geometry.dispose();
    }
    probe.dispose();
    renderer.dispose();
  }
};
document.body.dataset.compatLayers = "ready";
