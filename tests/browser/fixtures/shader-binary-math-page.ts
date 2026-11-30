import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Measures signed modulo and quadrant-aware angles with a live uniform on each backend. */
export async function probeBinaryMath(
  backend: "webgl" | "webgpu",
  mode: "binary" | "geometric" | "ternary" | "derivatives" = "binary",
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 4, height: 4 });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const b = new NodeMaterialBuilder();
  const x = b.uniform("value", "float");
  const powers = b.constant(0.5).pow(b.vec2(2, x.abs()));
  const remainder = x.mod([1, -1]);
  const angle = b
    .vec2(x, x)
    .atan2(-1)
    .swizzle("x")
    .divide(2 * Math.PI)
    .add(0.5);
  b.output.color = b.vec4(
    powers.swizzle("y"),
    remainder.swizzle("x"),
    remainder.swizzle("y").add(1),
    angle,
  );
  if (mode === "geometric") {
    const v = b.vec3(x, 0, 0);
    const cross = v.cross([0, 1, 0]).swizzle("z");
    const reflected = v.reflect([1, 0, 0]).swizzle("x");
    b.output.color = b.vec4(
      cross.add(3).divide(6),
      reflected.add(3).divide(6),
      v.distance([0, 1, 0]).divide(4),
      x.distance(0).divide(4),
    );
  }
  if (mode === "ternary") {
    const scaled = b.vec2(x, x).divide(4);
    const clamped = scaled.clamp(-0.2, [0.3, 0.5]).swizzle("x").add(0.2);
    const smooth = scaled.smoothstep([-1, -1], 1).swizzle("x");
    const refracted = b
      .constant([0.6, -0.8, 0])
      .refract([0, 1, 0], x.abs())
      .swizzle("x");
    const facing = b
      .constant([1, 0, 0])
      .faceForward(b.vec3(x, 0, 0), [1, 0, 0])
      .swizzle("x");
    b.output.color = b.vec4(
      clamped,
      smooth,
      refracted,
      facing.add(1).divide(2),
    );
  }
  if (mode === "derivatives") {
    const uv = b.uv();
    const v = uv.swizzle("y").multiply(x);
    b.output.color = b.vec4(
      uv.dFdx().swizzle("x"),
      uv.dFdy().swizzle("y"),
      v.fwidth(),
      v.dFdy().add(0.5),
    );
  }
  const material = b.build({ uniforms: { value: -1.25 } });
  const plane = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 4,
  });
  camera.position.z = 2;
  scene.add(new Renderable(plane, material), camera);
  try {
    await renderer.initialize({ canvas });
    renderer.resize(4, 4);
    resolveWorldTransforms(scene);
    const result: number[][] = [];
    for (const value of [-1.25, 2.75]) {
      material.setUniform("value", value);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      result.push(
        Array.from(
          new Uint8Array(await renderer.readPixels(target)).subarray(20, 24),
        ),
      );
    }
    return result;
  } finally {
    renderer.dispose();
    target.dispose();
    plane.dispose();
    material.dispose();
  }
}
