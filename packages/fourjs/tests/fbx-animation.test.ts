import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import { createFbxLoader } from "@fourjs/assets";
import { resolveWorldTransform } from "@fourjs/scene";
import { instantiateFbx } from "../src/fbx.js";
const fixture = new URL("../../assets/tests/fixtures/fbx/", import.meta.url);
it("plays the original compressed binary rotation take against r187 world matrices", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("RotationTest.fbx", fixture)),
  );
  const asset = await createFbxLoader().load(
    new Response(bytes),
    "RotationTest.fbx",
  );
  const instance = instantiateFbx(asset);
  expect(instance.clips[0].name).toBe("Cube|CubeAction");
  const mixer = new AnimationMixer(instance.animationTarget).play(
    instance.clips[0],
  );
  const rows = JSON.parse(
    readFileSync(new URL("animated-world.json", fixture), "utf8"),
  ) as { time: number; id: string; world: number[] }[];
  for (const { time, id, world } of rows) {
    mixer.seek(time);
    const actual = resolveWorldTransform(instance.models.get(id)!).elements;
    world.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 4));
  }
  instance.dispose();
});
