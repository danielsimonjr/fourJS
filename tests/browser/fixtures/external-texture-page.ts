import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { ExternalTexture } from "fourJS/compat/three";
import { WebglRenderer, importWebglTexture } from "@fourjs/render-webgl";
import { WebgpuRenderer, importWebgpuTexture } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  const gpu = new WebgpuRenderer();
  const renderer = backend === "webgl" ? new WebglRenderer() : gpu;
  await renderer.initialize({ canvas });
  let borrow: () => Promise<ExternalTexture>;
  let edit: (bytes: Uint8Array) => void;
  let release: () => void;
  let foreignRejected = false;
  if (backend === "webgl") {
    const gl = canvas.getContext("webgl2")!;
    const handle = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    edit = (bytes) => {
      gl.bindTexture(gl.TEXTURE_2D, handle);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bytes,
      );
      gl.bindTexture(gl.TEXTURE_2D, null);
    };
    borrow = () => Promise.resolve(new ExternalTexture(handle));
    try {
      importWebglTexture(
        document.createElement("canvas").getContext("webgl2")!,
        handle,
        1,
        1,
      );
    } catch {
      foreignRejected = true;
    }
    release = () => gl.deleteTexture(handle);
  } else {
    const device = gpu.nativeDevice!;
    const handle = device.createTexture({
      size: [1, 1, 1],
      format: "rgba8unorm",
      usage: 6,
    });
    edit = (bytes) =>
      device.queue.writeTexture(
        { texture: handle },
        bytes,
        { bytesPerRow: 4 },
        [1, 1, 1],
      );
    borrow = () => ExternalTexture.fromWebGPU(device, handle);
    const other = new WebgpuRenderer();
    await other.initialize({ canvas: document.createElement("canvas") });
    try {
      await importWebgpuTexture(other.nativeDevice!, handle);
    } catch {
      foreignRejected = true;
    }
    other.dispose();
    release = () => handle.destroy!();
  }
  const material = new UnlitMaterial();
  const geometry = planeGeometry({ width: 2, height: 2 });
  const target = new RenderTarget({ width: 1, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const scene = new Scene(),
    view = createFullscreenViewport(camera);
  scene.add(camera, new Mesh(geometry, material));
  resolveWorldTransforms(scene);
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    return Array.from(new Uint8Array(await renderer.readPixels(target)));
  };
  const pixels: number[][] = [];
  edit(Uint8Array.of(202, 14, 27, 255));
  const first = await borrow();
  const inputView = first.native;
  material.map = inputView;
  const prepared = await renderer.prepareTexture(inputView);
  pixels.push(await read());
  edit(Uint8Array.of(37, 119, 233, 255));
  pixels.push(await read());
  first.dispose();
  const disposed = await renderer.prepareTexture(inputView);
  const second = await borrow();
  const clone = second.clone();
  second.dispose();
  material.map = clone.native;
  pixels.push(await read());
  clone.dispose();
  release();
  geometry.dispose();
  material.dispose();
  target.dispose();
  renderer.dispose();
  return { pixels, prepared, disposed, foreignRejected };
}
declare global {
  interface Window {
    fourExternalTexture: typeof probe;
  }
}
window.fourExternalTexture = probe;
document.body.dataset["externalTexture"] = "ready";
