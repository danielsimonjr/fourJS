import { expect, it } from "vitest";
import { ShadowAtlasRefresh, createSceneLights } from "../src/index.js";

it("reuses only initialized tiles of the same owner, projection and atlas allocation", () => {
  const atlas = new ShadowAtlasRefresh(),
    record = {},
    lights = createSceneLights();
  const frozen = { shadow: { autoUpdate: false, needsUpdate: false } },
    live = { shadow: { autoUpdate: true, needsUpdate: true } };
  lights.shadowTileCount = 3;
  lights.shadowMapSize = 128;
  lights.shadowAtlasColumns = 2;
  atlas.owners.set(frozen, [0, 2]);
  atlas.owners.set(live, [2, 1]);
  expect(atlas.retained(lights, record)).toBe(0);
  atlas.commit(lights, record);
  expect(live.shadow.needsUpdate).toBe(false);
  expect(atlas.retained(lights, record)).toBe(3);
  frozen.shadow.needsUpdate = true;
  expect(atlas.retained(lights, record)).toBe(0);
  atlas.commit(lights, record);
  expect(frozen.shadow.needsUpdate).toBe(false);
  lights.shadowTileMatrices[0].elements[12] = 2;
  expect(atlas.retained(lights, record)).toBe(2);
  expect(atlas.retained(lights, {})).toBe(0);
  lights.shadowMapSize = 256;
  expect(atlas.retained(lights, record)).toBe(0);
  lights.shadowMapSize = 128;
  lights.shadowAtlasColumns = 3;
  expect(atlas.retained(lights, record)).toBe(0);
  lights.shadowAtlasColumns = 2;
  atlas.owners.clear();
  atlas.owners.set({ shadow: { autoUpdate: false } }, [1, 2]);
  const skipped = { shadow: { needsUpdate: true } };
  atlas.owners.set(skipped, [3, 1]);
  expect(atlas.retained(lights, record)).toBe(0);
  atlas.commit(lights, record);
  expect(skipped.shadow.needsUpdate).toBe(true);
  const capture = {
    owners: new Map<object, readonly [number, number]>(),
    publish: () => {},
  };
  atlas.publish(capture, null, lights, true);
  expect(capture.owners.get(skipped)).toEqual([3, 1]);
  expect(atlas.owners.size).toBe(0);
  atlas.publish(undefined, null, lights, false);
});
