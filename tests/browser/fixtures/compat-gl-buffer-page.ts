import { createFullscreenViewport } from "@fourjs/scene";
import * as F from "fourJS/compat/webgpu";
import { attribute } from "fourJS/compat/tsl";

async function probe() {
  const renderer = new F.WebGLRenderer();
  const gl = renderer.getContext()!;
  const plane = new F.PlaneGeometry(2, 2);
  const scene = new F.Scene();
  const material = new F.MeshBasicNodeMaterial({
    colorNode: attribute("paint", "vec3"),
  });
  const count = plane.attributes.position.count;
  const target = new F.WebGLRenderTarget(4, 4);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 4);
  camera.position.z = 2;
  renderer.setRenderTarget(target);
  const first = gl.createBuffer(),
    second = gl.createBuffer();
  const field = new F.GLBufferAttribute(
    first,
    gl.UNSIGNED_BYTE,
    3,
    1,
    count,
    true,
  );
  plane.setAttribute("paint", field);
  const mesh = new F.Mesh(plane, material);
  scene.add(mesh);
  const sample = async (native = false) => {
    if (native) {
      const viewport = createFullscreenViewport(camera.native);
      viewport.clearColor = [0, 0, 0, 1];
      renderer.native.render(
        scene.native,
        [viewport],
        undefined,
        target.native,
      );
    } else renderer.render(scene, camera);
    return Array.from(
      await renderer.readRenderTargetPixelsAsync(target, 2, 2, 1, 1),
    );
  };
  const rejected = () => {
    try {
      renderer.render(scene, camera);
      return false;
    } catch (error) {
      return error instanceof RangeError;
    }
  };
  const rgb = (channel: number) =>
    Uint8Array.from({ length: count * 3 }, (_, i) =>
      i % 3 === channel ? 255 : 0,
    );
  try {
    gl.bindBuffer(gl.ARRAY_BUFFER, first);
    gl.bufferData(gl.ARRAY_BUFFER, rgb(1), gl.DYNAMIC_DRAW);
    const green = await sample();
    gl.bindBuffer(gl.ARRAY_BUFFER, first);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, rgb(2));
    const blue = await sample();
    // A native draw outside compatibility submission cannot see the loan.
    const detached = await sample(true);
    gl.bindBuffer(gl.ARRAY_BUFFER, second);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array(rgb(0)).map((x) => x / 255),
      gl.STATIC_DRAW,
    );
    field.setBuffer(second).setType(gl.FLOAT, 4);
    field.normalized = false;
    field.needsUpdate = true;
    const red = await sample();
    gl.bindBuffer(gl.ARRAY_BUFFER, second);
    gl.bufferData(gl.ARRAY_BUFFER, 4, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, first);
    const short = rejected();
    const restored = gl.getParameter(gl.ARRAY_BUFFER_BINDING) === first;
    gl.deleteBuffer(second);
    const deleted = rejected();
    const other = document.createElement("canvas").getContext("webgl2")!;
    const foreignHandle = other.createBuffer();
    other.bindBuffer(other.ARRAY_BUFFER, foreignHandle);
    other.bufferData(other.ARRAY_BUFFER, count * 12, other.STATIC_DRAW);
    field.setBuffer(foreignHandle);
    const foreign = rejected();
    other.deleteBuffer(foreignHandle);
    field.setBuffer(first).setType(gl.UNSIGNED_BYTE, 1);
    field.normalized = true;
    const recovered = await sample();
    plane.setAttribute("paint", new F.Uint8BufferAttribute(rgb(1), 3, true));
    const cpu = await sample();
    plane.setAttribute("paint", field);
    await sample();
    plane.dispose();
    renderer.dispose();
    return {
      green,
      blue,
      detached,
      red,
      short,
      restored,
      deleted,
      foreign,
      recovered,
      cpu,
      retained: gl.isBuffer(first),
      error: gl.getError(),
    };
  } finally {
    renderer.dispose();
    plane.dispose();
    target.dispose();
    material.dispose();
    gl.deleteBuffer(first);
    gl.deleteBuffer(second);
  }
}
declare global {
  interface Window {
    compatWebglBuffer: typeof probe;
  }
}
window.compatWebglBuffer = probe;
