import { boxGeometry } from "@fourjs/geometry";
import { Plane, Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  PlanarReflectionCamera,
  PlanarRefractionCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads the two reflected objects with a blue occluder on the discarded side of the mirror. */
export async function probeReflectionCamera(
  backend: "webgl" | "webgpu",
  refract = false,
) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const scene = new Scene(),
    source = new OrthographicCamera({
      left: -2,
      right: 2,
      bottom: -2,
      top: 2,
      near: 0.1,
      far: 25,
    }),
    mirror = refract
      ? new PlanarRefractionCamera()
      : new PlanarReflectionCamera();
  source.transform.position.set(0, 0, 4);
  const cube = boxGeometry(),
    red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] }),
    blue = new UnlitMaterial({ color: [0, 0, 1, 1] });
  const left = new Mesh(cube, red),
    right = new Mesh(cube, green),
    cover = new Mesh(cube, blue),
    target = new RenderTarget({ width: 32, height: 32 });
  try {
    const depth = refract ? -1 : 1;
    left.transform.position.set(0.875, 0, depth);
    right.transform.position.set(-0.875, 0, depth);
    cover.transform.position.set(0, 0, -depth);
    cover.transform.scale.set(4, 4, 0.25);
    scene.add(left, right, cover, mirror);
    resolveWorldTransforms(scene);
    if (!mirror.update(source, new Plane(new Vector3(0, 0, 1), 0)))
      throw new Error("Mirror was not visible.");
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(mirror), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return [9, 16, 23].map((x) =>
      Array.from(bytes.subarray((16 * 32 + x) * 4, (16 * 32 + x) * 4 + 4)),
    );
  } finally {
    renderer.dispose();
    target.dispose();
    red.dispose();
    green.dispose();
    blue.dispose();
    cube.dispose();
  }
}
