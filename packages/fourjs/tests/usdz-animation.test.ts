import {
  AnimationClip,
  AnimationTrack,
  vector3Adapter,
  quaternionAdapter,
} from "@fourjs/animation";
import { Vector3, Quaternion } from "@fourjs/math";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshSceneUsdz } from "../src/usdz.js";

it("preserves pivoted transforms and binds linear tracks by node index", () => {
  const root = new Group(),
    child = new Group();
  root.add(child);
  child.transform.pivot.set(1, 0, 0);
  const track = new AnimationTrack({
    path: "nodes.0.transform.position",
    adapter: vector3Adapter,
    times: [0, 2],
    values: [new Vector3(), new Vector3(4, 0, 0)],
  });
  const rotation = new AnimationTrack({
    path: "nodes.0.transform.rotation",
    adapter: quaternionAdapter,
    times: [0, 2],
    values: [new Quaternion(), new Quaternion(0, 0, 1, 0)],
  });
  const clip = new AnimationClip({ name: "move", tracks: [track, rotation] });
  const file = exportMeshSceneUsdz(root, {
    animation: { clip, nodes: [child] },
  });
  const view = new DataView(file.buffer);
  const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
  const stage = new TextDecoder().decode(
    file.subarray(start, start + view.getUint32(18, true)),
  );
  expect(stage).toContain("timeCodesPerSecond = 1");
  expect(stage).toContain(
    "xformOp:translate.timeSamples = {0: (0, 0, 0), 2: (4, 0, 0)}",
  );
  expect(stage).toContain(
    "xformOp:orient.timeSamples = {0: (1, 0, 0, 0), 2: (0, 0, 0, 1)}",
  );
  expect(stage).toContain("xformOp:translate:pivot = (1, 0, 0)");
  expect(() =>
    exportMeshSceneUsdz(root, { animation: { clip, nodes: [new Group()] } }),
  ).toThrow("subtree");
});

it("holds a stepped channel up to the representable instant before its key", () => {
  const clip = new AnimationClip({
    name: "hold",
    tracks: [
      new AnimationTrack({
        path: "transform.position",
        interpolation: "step",
        adapter: vector3Adapter,
        times: [0, 2],
        values: [new Vector3(), new Vector3(4, 0, 0)],
      }),
    ],
  });
  const bytes = exportMeshSceneUsdz(new Group(), { animation: { clip } });
  expect(new TextDecoder().decode(bytes)).toContain(
    "0: (0, 0, 0), 1.9999999999999998: (0, 0, 0), 2: (4, 0, 0)",
  );
});

it("bakes Hermite interpolation between authored transform keys", () => {
  const tangents = [new Vector3(), new Vector3()];
  const track = new AnimationTrack({
    path: "transform.position",
    interpolation: "hermite",
    adapter: vector3Adapter,
    times: [0, 1],
    values: [new Vector3(), new Vector3(1, 0, 0)],
    inTangents: tangents,
    outTangents: tangents,
  });
  const clip = new AnimationClip({ name: "ease", tracks: [track] });
  const write = (animationSampleRate: number) =>
    exportMeshSceneUsdz(new Group(), {
      animation: { clip },
      animationSampleRate,
    });
  expect(new TextDecoder().decode(write(4))).toContain("0.25: (0.15625, 0, 0)");
  expect(() => write(Infinity)).toThrow("finite and positive");
  expect(() => write(1e9)).toThrow("one million");
});

it("keeps time sample keys unique when only the endpoints are representable", () => {
  const start = 2 ** 48;
  const end = start + 1 / 16;
  const track = new AnimationTrack({
    path: "transform.position",
    interpolation: "cubic",
    adapter: vector3Adapter,
    times: [start, end],
    values: [new Vector3(), new Vector3(1, 0, 0)],
  });
  const clip = new AnimationClip({ name: "adjacent", tracks: [track] });
  const bytes = exportMeshSceneUsdz(new Group(), { animation: { clip } });
  expect(new TextDecoder().decode(bytes)).toContain(
    "xformOp:translate.timeSamples = {" +
      start +
      ": (0, 0, 0), " +
      end +
      ": (1, 0, 0)}",
  );
});
