import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";

function rgb(data: Uint8Array, x: number, y: number) {
  const index = (y * 64 + x) * 4;
  return Array.from(data.slice(index, index + 3));
}
function bounds(data: Uint8Array, channel: number) {
  let x0 = 64,
    y0 = 64,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      if (data[(y * 64 + x) * 4 + channel] < 128) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  return [x0, y0, x1 + 1 - x0, y1 + 1 - y0];
}

async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const scene = new F.Scene();
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const target = new F.RenderTarget(64, 64);
  const path = new F.BufferGeometry().setFromPoints([
    new F.Vector3(-1, 1 / 64, 0),
    new F.Vector3(1, 1 / 64, 0),
  ]);
  const phase = T.uniform(0);
  const dashes = new F.LineDashedNodeMaterial({
    colorNode: T.vec3(0, 1, 0),
    dashOffsetNode: phase,
    dashSize: 0.25,
    gapSize: 0.25,
  });
  const plain = new F.LineBasicNodeMaterial({ colorNode: T.vec3(1, 0, 0) });
  const line = new F.Line<F.BufferGeometry, F.LineBasicNodeMaterial>(
    path,
    dashes,
  ).computeLineDistances();
  const samples = new F.BufferGeometry().setFromPoints([
    new F.Vector3(-0.5, 0, 0),
    new F.Vector3(0.5, 0, 0),
  ]);
  samples.setAttribute(
    "color",
    new F.Float32BufferAttribute([1, 0, 0, 0, 1, 0], 3),
  );
  const diameter = new F.Float32BufferAttribute([8, 16], 1);
  samples.setAttribute("diameter", diameter);
  const lift = T.uniform(0);
  const dots = new F.PointsNodeMaterial({
    positionNode: T.positionLocal.add(T.vec3(0, lift, 0)),
    sizeNode: T.attribute("diameter", "float"),
    scaleNode: T.vec2(1, 0.5),
    vertexColors: true,
  });
  const points = new F.Points(samples, dots);
  const turn = T.uniform(0);
  const card = new F.SpriteNodeMaterial({
    colorNode: T.vec3(0, 0, 1),
    positionNode: T.vec3(0.25, 0, 0),
    scaleNode: T.vec2(1, 0.5),
    rotationNode: turn,
  });
  const sprite = new F.Sprite(card);
  sprite.scale.set(0.5, 0.5, 1);
  const amount = T.uniform(0.5);
  const shadow = new F.ShadowNodeMaterial({
    colorNode: T.vec3(1, 0, 0),
    opacityNode: amount,
  });
  const receiver = new F.Mesh(new F.PlaneGeometry(2, 2), shadow);
  receiver.receiveShadow = true;
  const invisible = new F.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    shadowSide: F.DoubleSide,
  });
  const caster = new F.Mesh(new F.PlaneGeometry(1, 2), invisible);
  caster.position.set(-0.5, 0, 0.4);
  caster.castShadow = true;
  const light = new F.DirectionalLight();
  light.position.set(0, 0, 2);
  light.castShadow = true;
  light.shadow.mapSize.set(128, 128);
  const pixels = async (
    view: F.OrthographicCamera | F.PerspectiveCamera = camera,
  ) => {
    renderer.render(scene, view);
    return (await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      0,
      64,
      64,
    )) as Uint8Array;
  };
  const pattern = async () => {
    const frame = await pixels();
    return [4, 12, 20, 28].map((x) => rgb(frame, x, 32));
  };
  const pointSizes = async (view?: F.PerspectiveCamera) => {
    const frame = await pixels(view);
    return [bounds(frame, 0), bounds(frame, 1)];
  };
  const catchLight = async () => {
    const frame = await pixels();
    return [rgb(frame, 16, 32), rgb(frame, 48, 32)];
  };
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    scene.add(line);
    const first = await pattern();
    phase.value = 0.25;
    const shifted = await pattern();
    line.material = plain;
    const solid = await pattern();
    scene.remove(line);
    scene.add(points);
    const sizes = await pointSizes();
    lift.value = 0.5;
    diameter.setX(0, 12);
    diameter.needsUpdate = true;
    const moved = await pointSizes();
    const eye = new F.PerspectiveCamera(90, 1, 0.1, 10);
    eye.position.z = 2;
    lift.value = 0;
    dots.setValues({ sizeNode: null, size: 0.5, scaleNode: null });
    const far = await pointSizes(eye);
    eye.position.z = 1;
    const near = await pointSizes(eye);
    dots.setValues({ sizeAttenuation: false, size: 8 });
    const fixed = await pointSizes(eye);
    scene.remove(points);
    scene.add(sprite);
    const straight = bounds(await pixels(), 2);
    turn.value = Math.PI / 2;
    const turned = bounds(await pixels(), 2);
    sprite.center.set(0, 0);
    const anchored = bounds(await pixels(), 2);
    scene.remove(sprite);
    scene.add(receiver, caster, light);
    renderer.setClearColor(0xffffff, 1);
    renderer.shadowMap.enabled = true;
    const half = await catchLight();
    amount.value = 1;
    const full = await catchLight();
    receiver.receiveShadow = false;
    const off = await catchLight();
    return {
      first,
      shifted,
      solid,
      sizes,
      moved,
      far,
      near,
      fixed,
      straight,
      turned,
      anchored,
      half,
      full,
      off,
    };
  } finally {
    for (const item of [line, points, sprite, receiver.native, caster.native])
      item.dispose();
    for (const resource of [
      receiver.geometry,
      caster.geometry,
      samples,
      path,
      dashes,
      plain,
      dots,
      card,
      shadow,
      invisible,
      target,
      renderer,
    ])
      resource.dispose();
  }
}

declare global {
  interface Window {
    probeNodePrimitives: typeof draw;
  }
}
window.probeNodePrimitives = draw;
document.body.dataset.nodePrimitives = "ready";
