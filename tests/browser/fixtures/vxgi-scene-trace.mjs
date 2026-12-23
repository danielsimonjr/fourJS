import { Vector3 } from "@fourjs/math";
import { VoxelConeTracer } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/vxgi-scene-trace.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares the complete native and r187 bake-to-cone paths over the same scene. */
export async function compareSceneCones(key, generated) {
  const r187 = recorded.inOrder(key);
  const tracer = new VoxelConeTracer(generated);
  let error = 0,
    highest = 0;
  for (const [x, angle] of [
    [0, 0],
    [0, 0.3],
    [0.9, 0.1],
  ]) {
    const origin = new Vector3(x, 0, -0.5),
      direction = new Vector3(0, 0, 1);
    const hit = tracer.trace(origin, direction, {
      tanHalfAngle: angle,
      maxDistance: 2,
    });
    highest = Math.max(highest, hit.color.z);
    const pixels = r187("pixel");
    for (const [i, v] of [...hit.color.toArray(), hit.alpha].entries())
      error = Math.max(error, Math.abs(v - pixels[i] / 255));
  }
  return { error, highest };
}
