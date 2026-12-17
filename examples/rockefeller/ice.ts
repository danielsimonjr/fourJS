import { SeededRandom } from "fourJS/core";
import { planeGeometry } from "fourJS/geometry";
import { NodeMaterialBuilder } from "fourJS/materials";
import { Plane, Vector3 } from "fourJS/math";
import { Renderable, RenderTarget } from "fourJS/render";
import type { WebglRenderer } from "fourJS/render-webgl";
import {
  PlanarReflectionCamera,
  createFullscreenViewport,
  type PerspectiveCamera,
  type Scene,
} from "fourJS/scene";
import { paint } from "./texture.js";

// Red and green offset the reflection. Blue holds the frost left by skate blades.
function frostMap() {
  const rng = new SeededRandom(2018);
  return paint(2048, 1024, (ctx) => {
    const x = () => 2048 * rng.nextFloat01();
    const y = () => 1024 * rng.nextFloat01();
    ctx.fillStyle = "#808018";
    ctx.fillRect(0, 0, 2048, 1024);
    for (let i = 0; i < 44000; i++) {
      ctx.fillStyle = i % 2 ? "rgba(238,46,119,.23)" : "rgba(13,213,17,.25)";
      ctx.fillRect(x(), y(), rng.nextRange(1, 38), rng.nextRange(1, 6));
    }
    for (let i = 0; i < 4900; i++) {
      ctx.strokeStyle = i % 3 ? "rgba(154,154,253,.27)" : "rgba(74,80,211,.33)";
      ctx.lineWidth = rng.nextRange(0.25, 1.3);
      const a = rng.nextRange(0, Math.PI * 2);
      ctx.beginPath();
      ctx.arc(
        x(),
        y(),
        rng.nextRange(14, 470),
        a,
        a + rng.nextRange(0.1, 1.38),
      );
      ctx.stroke();
    }
  });
}

/** Capture the moving scene from below the rink. Exclude the ice from its own reflection. */
export function rink(scene: Scene, renderer: WebglRenderer) {
  const mirror = new PlanarReflectionCamera();
  const target = new RenderTarget({ width: 1, height: 1, depth: true });
  const viewport = [createFullscreenViewport(mirror)];
  const floor = new Plane(new Vector3(0, 1, 0), 0);
  const frost = frostMap();
  const b = new NodeMaterialBuilder();
  const grooves = b.texture(frost);
  const clip = b
    .modelViewProjection()
    .multiply(b.vec4(b.attribute("position"), 1));
  // PlanarReflectionCamera reverses camera X to keep triangle winding intact.
  const uv = clip
    .swizzle("xy")
    .divide(clip.swizzle("w"))
    .multiply([-0.5, 0.5])
    .add([0.5, 0.5]);
  const offset = grooves
    .swizzle("xy")
    .subtract([0.5, 0.5])
    .multiply([0.012, 0.046]);
  const reflection = (scale: number) =>
    b
      .texture(target.colorTexture, uv.add(offset.multiply(scale)))
      .swizzle("xyz");
  const reflected = reflection(1)
    .add(reflection(-0.5))
    .add(reflection(0.3))
    .multiply(0.176);
  const frostTint = grooves
    .swizzle("z")
    .multiply([0.21, 0.21, 0.22])
    .add([0.23, 0.315, 0.39]);
  b.output.color = b.vec4(reflected.add(frostTint), 1);
  const surface = new Renderable(
    planeGeometry({ width: 37, height: 18 }),
    b.build({ side: "double" }),
  );
  surface.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  surface.position.z = 18;
  scene.add(mirror, surface);
  return {
    resize(w: number, h: number) {
      target.resize(
        Math.max(1, Math.ceil(w * 0.57)),
        Math.max(1, Math.ceil(h * 0.57)),
      );
    },
    render(camera: PerspectiveCamera) {
      if (!mirror.update(camera, floor)) return;
      surface.visible = false;
      try {
        renderer.render(scene, viewport, undefined, target);
      } finally {
        surface.visible = true;
      }
    },
    dispose() {
      target.dispose();
      frost.dispose();
    },
  };
}
