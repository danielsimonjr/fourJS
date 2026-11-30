import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { DynamicLighting } from "three/addons/lighting/DynamicLighting.js";
import { Scene, PointLight, SpotLight } from "@fourjs/scene";
import { createSceneLights, collectSceneLights } from "../src/lights.js";

it("updates point and spot counts and radiometry like r187 DynamicLighting with stable storage", () => {
  const camera = new T.PerspectiveCamera(),
    scene = new Scene(),
    rs = new T.Scene();
  const collection = new DynamicLighting().getNode(rs),
    packed = createSceneLights(),
    original = packed.punctualPositions;
  const npoint = new PointLight({
      color: [0.5, 0.25, 1],
      intensity: 2,
      range: 6,
      decay: 1.5,
    }),
    nspot = new SpotLight({
      intensity: 3,
      range: 4,
      decay: 2,
      outerConeAngle: 0.8,
      innerConeAngle: 0.4,
    });
  const rp = new T.PointLight(new T.Color(0.5, 0.25, 1), 2, 6, 1.5),
    rspt = new T.SpotLight(0xffffff, 3, 4, 0.8, 0.5, 2);
  rspt.target.position.z = -1;
  rspt.target.updateMatrixWorld();
  scene.add(npoint);
  scene.add(nspot);
  for (const frame of [0, 1, 2, 3]) {
    npoint.position.set(frame, frame + 1, -3);
    rp.position.set(frame, frame + 1, -3);
    rp.updateMatrixWorld();
    nspot.intensity = rspt.intensity = 3 + frame;
    if (frame === 1) scene.remove(npoint);
    if (frame === 2) scene.remove(nspot);
    if (frame === 3) scene.add(npoint);
    const points = frame === 0 || frame === 3,
      spots = frame < 2;
    collection.setLights([...(points ? [rp] : []), ...(spots ? [rspt] : [])]);
    const p = collection._dataNodes.get("PointLight"),
      s = collection._dataNodes.get("SpotLight");
    p.update({ camera });
    s.update({ camera });
    collectSceneLights(scene, packed);
    expect(packed.punctualPositions).toBe(original);
    expect(packed.punctualCount).toBe(p.countNode.value + s.countNode.value);
    for (const [i, batch] of [
      ...(points ? [p] : []),
      ...(spots ? [s] : []),
    ].entries()) {
      const pos = batch._positionsAndCutoff[0];
      expect(Array.from(original.subarray(i * 3, i * 3 + 3))).toEqual([
        pos.x,
        pos.y,
        pos.z,
      ]);
      expect(packed.punctualParams[i * 4]).toBe(pos.w);
      expect(
        Array.from(packed.punctualColors.subarray(i * 3, i * 3 + 3)),
      ).toEqual(batch._colors[0].toArray());
      expect(packed.punctualFalloff[i] - 1).toBe(
        batch === p ? p._decays[0].x : s._directionsAndDecay[0].w,
      );
      if (batch === s) {
        expect(packed.punctualParams[i * 4 + 1]).toBeCloseTo(s._cones[0].x, 6);
        expect(packed.punctualParams[i * 4 + 2]).toBeCloseTo(
          1 / (s._cones[0].y - s._cones[0].x),
          6,
        );
      }
    }
  }
});
