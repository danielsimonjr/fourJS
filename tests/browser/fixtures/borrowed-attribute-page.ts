import { BufferAttribute, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  bindWebglBufferAttribute,
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
async function probe() {
  registerNodeMaterialPipeline();
  const renderer = new WebglRenderer(),
    canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const gl = canvas.getContext("webgl2")!,
    handle = gl.createBuffer(),
    geometry = planeGeometry({ width: 2, height: 2 });
  const green = new Uint8Array(geometry.vertexCount * 3);
  for (let i = 0; i < geometry.vertexCount; i++) green[i * 3 + 1] = 255;
  gl.bindBuffer(gl.ARRAY_BUFFER, handle);
  gl.bufferData(gl.ARRAY_BUFFER, green, gl.DYNAMIC_DRAW);
  const cpu = new Uint8Array(green.length);
  for (let i = 0; i < geometry.vertexCount; i++) cpu[i * 3] = 255;
  geometry.setAttribute("tint", new BufferAttribute(cpu, 3, true));
  geometry.setAttribute(
    "level",
    new BufferAttribute(new Float32Array(geometry.vertexCount).fill(1), 1),
  );
  const options = {
    buffer: handle,
    count: geometry.vertexCount,
    itemSize: 3,
    type: gl.UNSIGNED_BYTE,
    normalized: true,
  } as const;
  const release = bindWebglBufferAttribute(gl, geometry, "tint", options);
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    b
      .customAttribute("tint", "vec3")
      .multiply(b.customAttribute("level", "float")),
    1,
  );
  const material = b.build(),
    scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    });
  camera.position.z = 2;
  scene.add(new Mesh(geometry, material), camera);
  resolveWorldTransforms(scene);
  const target = new RenderTarget({ width: 4, height: 4 }),
    read = async () => {
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      return Array.from(
        new Uint8Array(await renderer.readPixels(target)).slice(20, 24),
      );
    };
  try {
    const first = await read();
    const blue = new Uint8Array(green.length);
    for (let i = 0; i < geometry.vertexCount; i++) blue[i * 3 + 2] = 255;
    gl.bindBuffer(gl.ARRAY_BUFFER, handle);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, blue);
    const changed = await read();
    release();
    const restored = await read();
    let foreign = false;
    try {
      bindWebglBufferAttribute(
        document.createElement("canvas").getContext("webgl2")!,
        geometry,
        "tint",
        options,
      );
    } catch {
      foreign = true;
    }
    bindWebglBufferAttribute(gl, geometry, "tint", options);
    await read();
    geometry.dispose();
    renderer.dispose();
    return {
      first,
      changed,
      restored,
      foreign,
      retained: gl.isBuffer(handle),
      error: gl.getError(),
    };
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
    gl.deleteBuffer(handle);
  }
}
declare global {
  interface Window {
    borrowedBufferProbe: typeof probe;
  }
}
window.borrowedBufferProbe = probe;
document.body.dataset.borrowedBuffer = "ready";
