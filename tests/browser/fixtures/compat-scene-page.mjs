import * as Legacy from "fourJS/compat/three";
import * as Modern from "fourJS/compat/webgpu";
import {
  vec3,
  uniform,
  oscSquare,
  blendScreen,
  uvec2,
  float,
} from "fourJS/compat/tsl";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/compat-scene-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Counts the frames that each callback receives while it is the active one. */
async function loopFrames(renderer) {
  const frames = [[], []];
  const draw = (i) => (time) => {
    if (Number.isFinite(time)) frames[i].push(time);
  };
  for (const callback of [draw(0), draw(1), null]) {
    await renderer.setAnimationLoop(callback);
    if (renderer.getAnimationLoop() !== callback)
      throw new Error("animation loop identity");
    await new Promise(requestAnimationFrame);
  }
  return frames.map((ticks) => ticks.length);
}

async function checkLoops(adapter) {
  const expected = recorded("animation loop frames");
  const actual = await loopFrames(adapter);
  if (String(expected) !== "1,1" || String(actual) !== String(expected))
    throw new Error("expected one frame for each active callback: " + actual);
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
    const phase = uniform(0.25);
    const on = oscSquare(phase);
    const node = new Modern.MeshBasicNodeMaterial({
      colorNode: blendScreen(
        vec3(on.oneMinus(), on, 0),
        vec3(0, 0, float(uvec2(0, 1).x)),
      ),
    });
    try {
      cube.material = node;
      colors.push(await read());
      phase.value = 0.75;
      colors.push(await read());
    } finally {
      cube.material = material;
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
/** Read both eye images before presentation discards the WebGL drawing buffer. */
window.compatStereo = () => {
  const renderer = new Legacy.WebGLRenderer();
  renderer.setPixelRatio(2);
  renderer.setSize(64, 32);
  const gl = renderer.getContext();
  const scene = new Legacy.Scene();
  const rig = new Legacy.StereoCamera();
  rig.eyeSep = 2;
  rig.cameraL.viewport = new Legacy.Vector4(0, 0, 64, 64);
  rig.cameraR.viewport = new Legacy.Vector4(64, 0, 64, 64);
  const camera = new Legacy.ArrayCamera([rig.cameraL, rig.cameraR]);
  camera.fov = 90;
  camera.focus = 4;

  const geometry = new Legacy.PlaneGeometry(0.75, 0.75);
  const materials = [];
  const level = (left, right) => {
    const group = new Legacy.Group();
    for (const [i, color] of [left, right].entries()) {
      const material = new Legacy.MeshBasicMaterial({ color });
      materials.push(material);
      const plane = new Legacy.Mesh(geometry, material);
      plane.layers.set(i + 1);
      group.add(plane);
    }
    return group;
  };
  const lod = new Legacy.LOD()
    .addLevel(level(0xff0000, 0x00ff00))
    .addLevel(level(0x0000ff, 0xffff00), 6);
  scene.add(lod);
  const frame = (z, x, control) => {
    camera.position.z = z;
    rig.update(camera);
    renderer.render(scene, camera);
    const row = new Uint8Array(128 * 4);
    gl.readPixels(0, 32, 128, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
    const rgb = (index) => Array.from(row.subarray(4 * index, 4 * index + 3));
    return [rgb(x), rgb(128 - x), rgb(control), rgb(128 - control)];
  };
  try {
    // At 90 degrees the left eye projects x=0 to 32 + 32 * (1/z - 1/4).
    // Its right-eye image mirrors that position across the drawing buffer.
    return [
      frame(2, 40, 32),
      frame(4, 32, 24),
      frame(8, 28, 32),
      frame(2, 40, 32),
    ];
  } finally {
    for (const material of materials) material.dispose();
    geometry.dispose();
    renderer.dispose();
  }
};

/** Sample the centers of dashes and sprites, avoiding rasterization edges. */
window.compatPrimitives = () => {
  const renderer = new Legacy.WebGLRenderer();
  renderer.setSize(64, 64);
  const gl = renderer.getContext();
  const scene = new Legacy.Scene();
  const camera = new Legacy.OrthographicCamera(-4, 4, 4, -4, 0.1, 10);
  camera.position.z = 5;
  const stroke = new Legacy.BufferGeometry().setFromPoints([
    new Legacy.Vector2(-3, 0),
    new Legacy.Vector2(3, 0),
  ]);
  stroke.setAttribute(
    "color",
    new Legacy.Float32BufferAttribute([1, 0, 0, 1, 0, 0], 3),
  );
  const line = new Legacy.Line(
    stroke,
    new Legacy.LineDashedMaterial({
      dashSize: 1,
      gapSize: 1,
      vertexColors: true,
    }),
  ).computeLineDistances();
  line.position.y = 1;
  const points = new Legacy.Points(
    new Legacy.BufferGeometry().setFromPoints([new Legacy.Vector3(0, -1, 0)]),
    new Legacy.PointsMaterial({
      color: 0x00ff00,
      size: 8,
      sizeAttenuation: false,
    }),
  );
  const parent = new Legacy.Group().add(line, points);
  parent.position.y = 1 / 16;
  scene.add(parent);
  const pixel = (x, y) => {
    const data = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return Array.from(data.slice(0, 3));
  };
  const read = () => {
    renderer.render(scene, camera);
    return [
      pixel(12, 40),
      pixel(20, 40),
      pixel(32, 24),
      pixel(35, 24),
      pixel(40, 24),
    ];
  };
  try {
    const before = read();
    line.material.gapSize = 0;
    points.geometry.setFromPoints([new Legacy.Vector3(1, -1, 0)]);
    points.material.color.setHex(0x0000ff);
    return [before, read()];
  } finally {
    for (const draw of [line, points]) {
      draw.dispose();
      draw.geometry.dispose();
      draw.material.dispose();
    }
    renderer.dispose();
  }
};

window.compatScene = async () => [
  recorded("colors"),
  await sample(Legacy, false),
  await sample(Modern, true),
];
document.body.dataset.compatScene = "ready";

/** Read a two-color billboard as its center, screen angle and camera distance change. */
window.compatBillboard = () => {
  const renderer = new Legacy.WebGLRenderer();
  renderer.setSize(64, 64);
  const gl = renderer.getContext();
  const camera = new Legacy.PerspectiveCamera(90, 1, 0.1, 20);
  camera.position.z = 2;
  const texture = new Legacy.DataTexture(
    Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255),
    2,
    1,
  );
  texture.magFilter = texture.minFilter = Legacy.NearestFilter;
  const material = new Legacy.SpriteMaterial({ map: texture });
  const sprite = new Legacy.Sprite(material);
  sprite.center.set(0, 0.5);
  sprite.scale.set(1, 0.5, 1);
  const scene = new Legacy.Scene();
  scene.add(sprite);
  const frame = (...points) => {
    renderer.render(scene, camera);
    return points.map(([x, y]) => {
      const pixel = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel.slice(0, 3));
    });
  };
  try {
    const front = frame([24, 32], [36, 32], [44, 32]);
    material.rotation = Math.PI / 2;
    const rotated = frame([44, 32], [32, 36], [32, 44]);
    material.rotation = 0;
    camera.position.set(4, 0, 0);
    camera.lookAt(0, 0, 0);
    const far = frame([33, 32], [38, 32], [53, 32]);
    material.sizeAttenuation = false;
    const fixed = frame([24, 32], [38, 32], [53, 32]);
    material.map = null;
    material.color.setHex(0x0000ff);
    return [front, rotated, far, fixed, frame([53, 32])];
  } finally {
    sprite.dispose();
    material.dispose();
    texture.dispose();
    renderer.dispose();
  }
};

/** Verify a real hardware-instanced draw, then update poses and per-copy colors. */
window.compatInstances = () => {
  const renderer = new Legacy.WebGLRenderer();
  renderer.setSize(96, 32);
  const gl = renderer.getContext();
  const calls = [];
  const draw = gl.drawElementsInstanced;
  gl.drawElementsInstanced = function (...args) {
    calls.push(args[4]);
    return draw.apply(this, args);
  };
  const camera = new Legacy.OrthographicCamera(-3, 3, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const scene = new Legacy.Scene();
  const geometry = new Legacy.PlaneGeometry();
  const material = new Legacy.MeshStandardMaterial({ emissive: 0xff0000 });
  const basic = new Legacy.MeshBasicMaterial();
  const instances = new Legacy.InstancedMesh(geometry, material, 2);
  scene.add(instances);
  const frame = () => {
    renderer.render(scene, camera);
    const row = new Uint8Array(96 * 4);
    gl.readPixels(0, 16, 96, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
    return [16, 48, 80].map((x) => Array.from(row.subarray(4 * x, 4 * x + 3)));
  };
  try {
    instances.setMatrixAt(0, new Legacy.Matrix4().makeTranslation(-2, 0, 0));
    instances.setMatrixAt(1, new Legacy.Matrix4().makeTranslation(2, 0, 0));
    const first = frame();
    instances.setMatrixAt(0, new Legacy.Matrix4());
    instances.instanceMatrix.needsUpdate = true;
    const second = frame();
    instances.material = basic;
    instances.setColorAt(0, new Legacy.Color(0x00ff00));
    instances.setColorAt(1, new Legacy.Color(0x0000ff));
    const third = frame();
    instances.count = 1;
    return { calls, frames: [first, second, third, frame()] };
  } finally {
    gl.drawElementsInstanced = draw;
    instances.dispose();
    geometry.dispose();
    material.dispose();
    basic.dispose();
    renderer.dispose();
  }
};
