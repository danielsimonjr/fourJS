import * as Legacy from "fourJS/compat/three";
import * as Modern from "fourJS/compat/webgpu";
import { vec3 } from "fourJS/compat/tsl";
import * as Three from "three";
import { WebGPURenderer } from "three/webgpu";

async function checkLoops(adapter) {
  const reference = new WebGPURenderer();
  try {
    const frames = [[], []];
    const draw = (i) => (time) => {
      if (Number.isFinite(time)) frames[i].push(time);
    };
    const original = draw(0),
      replacement = draw(1);
    for (const callback of [original, replacement, null]) {
      await reference.setAnimationLoop(callback);
      if (reference.getAnimationLoop() !== callback)
        throw new Error("reference animation loop identity");
      await new Promise(requestAnimationFrame);
    }
    for (const callback of [original, replacement, null]) {
      await adapter.setAnimationLoop(callback);
      if (adapter.getAnimationLoop() !== callback)
        throw new Error("adapter animation loop identity");
      await new Promise(requestAnimationFrame);
    }
    if (frames.some((ticks) => ticks.length !== 2 || ticks[1] <= ticks[0]))
      throw new Error(
        "expected one frame per renderer for each active callback",
      );
  } finally {
    reference.dispose();
  }
}

async function sample(T, gpu) {
  const r = gpu
    ? new T.WebGPURenderer({ canvasCapture: true })
    : new T.WebGLRenderer();
  if (gpu) {
    document.body.append(r.domElement);
    await checkLoops(r);
    r.native.nativeDevice.pushErrorScope("validation");
  }
  const colors = [];
  const size = 16;
  r.setPixelRatio(2);
  r.setSize(size / 2, size / 2);
  r.setClearColor(0x000000);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 30);
  camera.position.z = 3;
  const geometry = new T.BoxGeometry();
  const material = new T.MeshBasicMaterial({ color: 0x4080c0 });
  const cube = new T.Mesh(geometry, material);
  scene.add(cube);
  const read = async () => {
    r.render(scene, camera);
    if (gpu) {
      const device = r.native.nativeDevice;
      const texture = r.domElement.getContext("webgpu").getCurrentTexture();
      const bytes = device.createBuffer({
        size: 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer(
        { texture, origin: [8, 8] },
        { buffer: bytes },
        [1, 1],
      );
      device.queue.submit([encoder.finish()]);
      await bytes.mapAsync(GPUMapMode.READ);
      const color = Array.from(new Uint8Array(bytes.getMappedRange()));
      bytes.unmap();
      bytes.destroy();
      return color;
    }
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    ctx.drawImage(r.domElement, 0, 0);
    return [...ctx.getImageData(8, 8, 1, 1).data];
  };
  try {
    colors.push(await read());
    cube.position.x = 10;
    scene.background = new T.Color(0x804020);
    colors.push(await read());
    cube.position.set(0, 0, 0);
    cube.rotation.y = 0.7;
    material.color.setHex(0x20d060);
    colors.push(await read());
    const target = new T.WebGLRenderTarget(4, 4);
    const surface = new T.MeshBasicMaterial({ map: target.texture });
    try {
      const swatch = new T.Scene();
      swatch.background = new T.Color(0xff00ff);
      r.setRenderTarget(target);
      r.render(swatch, camera);
      r.setRenderTarget(null);
      cube.material = surface;
      colors.push(await read());
      target.setSize(8, 8);
      swatch.background.setHex(0x00ffff);
      r.setRenderTarget(target);
      r.render(swatch, camera);
      r.setRenderTarget(null);
      colors.push(await read());
    } finally {
      cube.material = material;
      surface.dispose();
      target.dispose();
    }
    if (gpu) {
      const node = new T.MeshBasicNodeMaterial({ colorNode: vec3(1, 0, 0) });
      cube.material = node;
      colors.push(await read());
      node.dispose();
    }
    if (gpu) {
      const e = await r.native.nativeDevice.popErrorScope();
      if (e) throw new Error(e.message);
    }
    return colors;
  } finally {
    geometry.dispose();
    material.dispose();
    r.dispose();
  }
}
window.compatScene = async () => [
  await sample(Three, false),
  await sample(Legacy, false),
  await sample(Modern, true),
];
document.body.dataset.compatScene = "ready";
