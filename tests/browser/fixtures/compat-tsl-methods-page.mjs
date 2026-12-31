import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";
import { numericCases } from "./materialx-numeric-cases.mjs";

/** Use existing MaterialX fixtures and independent numerical expectations for a live compatibility material. */
window.compatTslMethodPasses = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const ortho = new F.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  const perspective = new F.PerspectiveCamera(60, 1, 1, 5);
  ortho.position.z = perspective.position.z = 2;
  const target = new F.RenderTarget(5, 5);
  const material = new F.MeshBasicNodeMaterial();
  const scene = new F.Scene(),
    quad = new F.Mesh(new F.PlaneGeometry(6, 6), material);
  scene.add(quad);
  const rows = [],
    maps = [];
  function image(rgb) {
    const data = Uint8Array.from(
      { length: 6 * 6 * 4 },
      (_, i) => [...rgb, 255][i % 4],
    );
    const source = new F.DataTexture(data, 6, 6);
    source.magFilter = source.minFilter = F.LinearFilter;
    maps.push(source);
    return source;
  }
  async function pixel(name, colorNode, expected, camera = ortho) {
    material.colorNode = colorNode;
    renderer.render(scene, camera);
    const value = await renderer.readRenderTargetPixelsAsync(
      target,
      2,
      2,
      1,
      1,
    );
    rows.push([
      name,
      [...value],
      expected.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)),
    ]);
  }
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const v = T.uniform(new F.Vector3()),
      fallback = T.vec3(4, 5, 6);
    const condition = (op) =>
      op(v, T.vec3(0.25, -0.25, 2), v, T.vec3(-1, -2, -3));
    const recipes = [
      T.vec3(T.mx_atan2(v.x, v.y), T.mx_safepower(v, 0.5), T.mx_safepower(v)),
      T.vec3(T.mx_contrast(v, v.z, v.y), T.mx_contrast(v), T.mx_atan2()),
      T.vec3(
        T.mx_smoothstep(v.x),
        T.mx_smoothstep(v.x, v.y, v.y),
        T.mx_smoothstep(v.x, 0.4, -0.2),
      ),
      T.mx_smoothstep(v, T.vec3(0, 0.3, 0.5), T.vec3(2e-7, 0.3, -0.4)),
      T.vec3(
        T.mx_ifgreater(v.x, v.y, v, fallback).x,
        T.mx_ifgreatereq(v.x, v.y, v, fallback).y,
        T.mx_ifequal(v.x, v.y, v, fallback).z,
      ),
      ...[T.mx_ifgreater, T.mx_ifgreatereq, T.mx_ifequal].map(condition),
      T.vec3(
        T.mx_separate(T.vec4(v, 0.625), "outA"),
        T.mx_separate(v, 2),
        T.mx_separate(T.mx_separate(v, "unknown"), "G"),
      ),
    ];
    for (const [index, c] of numericCases.entries()) {
      const recipe = recipes[index].add(4).div(12);
      for (const input of c.inputs) {
        v.value.set(...input);
        await pixel(
          c.name,
          recipe,
          c.evaluate(input).map((value) => (value + 4) / 12),
        );
      }
    }
    await pixel(
      "distance fog",
      T.vec3(
        T.rangeFogFactor(1, 3),
        T.densityFogFactor(0.3),
        T.exponentialHeightFogFactor(0.3, 2),
      ),
      [0.5, 1 - Math.exp(-0.36), 1 - Math.exp(-1.44)],
    );
    const depth = T.vec3(
      T.linearDepth(),
      T.linearDepth(0.625),
      T.projectionDepth(Math.log(2) / Math.log(5), true),
    );
    await pixel("orthographic depth", depth, [0.25, 0.625, 0.625]);
    await pixel("perspective depth", depth, [0.25, 0.25, 0.625], perspective);
    const emitter = new F.DirectionalLight();
    emitter.position.set(0, 2, 0);
    const direction = T.lightTargetDirection(emitter);
    await pixel("view target", direction, [0, 1, 0]);
    emitter.target = new F.Object3D();
    emitter.target.position.set(-2, 2, 0);
    await pixel("new target", direction, [1, 0, 0]);
    await pixel(
      "light positions",
      T.vec3(
        T.lightPosition(emitter).y.div(4),
        T.lightViewPosition(emitter).z.negate().div(3),
        T.lightTargetPosition(emitter).x.negate().div(8),
      ),
      [0.5, 2 / 3, 0.25],
    );
    const point = T.directPointLight({
      color: T.vec3(1, 0.5, 0.25),
      lightVector: T.vec3(0, 0, 2),
      cutoffDistance: 4,
      decayExponent: 2,
    });
    await pixel(
      "point attenuation",
      point.lightColor,
      [1, 0.5, 0.25].map((x) => x * 0.25 * (1 - 1 / 16) ** 2),
    );
    await pixel("light direction", point.lightDirection, [0, 0, 1]);
    const red = image([255, 0, 0]),
      green = image([0, 255, 0]),
      blue = image([0, 0, 255]);
    await pixel(
      "triplanar axes",
      T.triplanarTextures(
        T.texture(red),
        green,
        blue,
        1,
        T.positionLocal,
        T.vec3(-1, 2, 3),
      ),
      [1 / 6, 2 / 6, 3 / 6],
    );
    await pixel("shared image", T.triplanarTexture(red), [1, 0, 0]);
    await pixel(
      "cubic strength",
      T.textureBicubic(T.texture(green)),
      [0, 1, 0],
    );
    await pixel(
      "cubic mip",
      T.textureBicubicLevel(T.texture(blue, T.uv()), 0),
      [0, 0, 1],
    );
    // A single lit texel has a B-spline center weight (4/6)^2, unlike a bilinear read of one.
    const impulse = new F.DataTexture(new Uint8Array(64), 4, 4);
    impulse.image.data[20] = 255;
    impulse.magFilter = impulse.minFilter = F.LinearFilter;
    maps.push(impulse);
    const center = T.texture(impulse, T.vec2(0.375));
    await pixel("cubic center", T.textureBicubicLevel(center, 0), [
      4 / 9,
      0,
      0,
    ]);
    await pixel(
      "cubic neighbor",
      T.textureBicubic(T.texture(impulse, T.vec2(0.625, 0.375))),
      [1 / 9, 0, 0],
    );
    const ramp = image([0, 0, 0]);
    for (let i = 0; i < 36; i++) ramp.image.data[i * 4] = (i % 6) * 32;
    // The six-unit plane projects two units to five pixels. One pixel advances 0.4 texels.
    const slope = (12 * 0.4 * 32) / 255;
    const unit = Math.hypot(1, slope);
    await pixel(
      "sloping height",
      T.bumpMap(T.texture(ramp), 12).mul(0.5).add(0.5),
      [0.5 - (0.5 * slope) / unit, 0.5, 0.5 + 0.5 / unit],
    );
    await pixel("flat bump", T.bumpMap(T.texture(red)), [0, 0, 1]);
    await pixel("tangent normal", T.normalMap(T.vec3(1, 0.5, 0.5)), [1, 0, 0]);
    await pixel(
      "depth reconstruction",
      T.getNormalFromDepth(T.vec2(0.5), red, T.mat4()),
      [0, 0, 1],
    );
    return rows;
  } finally {
    for (const resource of [target, material, quad.geometry, ...maps, renderer])
      resource.dispose();
  }
};
document.body.dataset.compatTslMethods = "ready";
