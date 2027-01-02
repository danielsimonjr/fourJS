import { describe, expect, it } from "vitest";
import type {
  ColladaAnimationTrack,
  ColladaScene,
  ColladaSceneNode,
} from "@fourjs/assets";
import { ColladaComposer } from "../src/compat/addons/loaders/collada/ColladaComposer.js";

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const node = (extra: Partial<ColladaSceneNode> = {}): ColladaSceneNode => ({
  transforms: [{ kind: "translate", sid: "t", values: [0, 0, 0] }],
  joint: false,
  matrix: Float32Array.from(identity),
  cameras: [],
  lights: [],
  skins: [],
  morphs: [],
  geometries: [],
  children: [],
  ...extra,
});

const scene = (extra: Partial<ColladaScene> = {}): ColladaScene => ({
  materials: new Map(),
  animations: [],
  cameras: new Map(),
  lights: new Map(),
  skins: new Map(),
  morphs: new Map(),
  scene: "",
  metersPerUnit: 1,
  upAxis: "Y_UP",
  nodes: [],
  draws: [],
  ...extra,
});

const track = (
  target: string,
  interpolation: ColladaAnimationTrack["interpolation"],
  times = [0, 1],
): ColladaAnimationTrack => ({
  target,
  times: Float64Array.from(times),
  values: Float32Array.from(times),
  width: 1,
  interpolation,
  incoming: Float64Array.from(times.flatMap((time) => [time, time])),
  outgoing: Float64Array.from(times.flatMap((time) => [time, time])),
});

const compose = (value: ColladaScene) => new ColladaComposer().compose(value);

describe("ColladaComposer", () => {
  it("names a node by id or leaves it unnamed, and keeps a missing matrix", () => {
    const short = node({ matrix: new Float32Array(0) });
    const result = compose(
      scene({ upAxis: "X_UP", nodes: [node({ id: "a" }), short] }),
    );
    expect(result.scene.name).toBe("ColladaScene");
    expect(result.scene.children.map((child) => child.name)).toEqual(["a", ""]);
    expect(result.scene.quaternion.z).toBeCloseTo(Math.SQRT1_2);
  });

  it("skips unknown geometry and draws without positions", () => {
    const positions = { width: 3, array: new Float32Array(9) };
    const result = compose(
      scene({
        materials: new Map([
          [
            "m",
            {
              id: "m",
              effect: "e",
              shading: "lambert",
              channels: new Map(),
              opaqueMode: "A_ONE",
              doubleSided: true,
            },
          ],
        ]),
        draws: [
          {
            geometry: "g",
            material: "m",
            mode: "triangles",
            attributes: new Map([["POSITION", positions]]),
          },
          { geometry: "g", mode: "triangles", attributes: new Map() },
        ],
        nodes: [
          node({
            geometries: [
              {
                geometry: "g",
                materials: new Map(),
                textureCoordinates: new Map(),
              },
              {
                geometry: "gone",
                materials: new Map(),
                textureCoordinates: new Map(),
              },
            ],
          }),
        ],
      }),
    );
    expect(result.scene.children[0]?.children).toHaveLength(1);
  });

  it("builds tracks only for animated known nodes", () => {
    const result = compose(
      scene({
        nodes: [node({ id: "a" }), node({ id: "b" })],
        animations: [
          {
            id: "c",
            name: "",
            start: 0,
            end: 1,
            tracks: [
              track("noslash", ["LINEAR"]),
              track("gone/t.X", ["LINEAR"]),
              track("a/t.X", ["BEZIER", "LINEAR", "LINEAR"], [0, 0.5, 2]),
              track("a/t.Y", ["STEP", "STEP"]),
              track("b/other.X", ["STEP", "STEP"]),
            ],
          },
          {
            id: "d",
            name: "step",
            start: 0,
            end: 1,
            tracks: [track("a/t.X", ["STEP", "STEP"])],
          },
        ],
      }),
    );
    const [curved, stepped] = result.animations;
    expect(curved?.name).toBe("clip_0");
    expect(curved?.tracks).toHaveLength(3);
    expect(curved?.tracks[0]?.times).toHaveLength(9);
    expect(stepped?.name).toBe("step");
    expect(stepped?.tracks[0]?.times).toHaveLength(2);
    expect(curved?.tracks[0]?.getInterpolation()).not.toBe(
      stepped?.tracks[0]?.getInterpolation(),
    );
  });
});
