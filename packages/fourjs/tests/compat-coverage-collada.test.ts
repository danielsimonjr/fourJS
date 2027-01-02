import { describe, expect, it } from "vitest";
import type {
  ColladaAnimationTrack,
  ColladaScene,
  ColladaSceneNode,
  ColladaSkin,
} from "@fourjs/assets";
import { AnimationMixer } from "../src/compat/animation.js";
import { ColladaComposer } from "../src/compat/addons/loaders/collada/ColladaComposer.js";
import { Matrix4, Vector3 } from "../src/compat/math.js";
import { Mesh } from "../src/compat/mesh.js";
import { Texture } from "../src/compat/texture.js";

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
  it("uses the texture and UV set bound to the geometry instance", () => {
    const uv = Float32Array.of(0, 0, 0.5, 0, 0, 0.5);
    const texture = new Texture();
    const { scene: root } = new ColladaComposer().compose(
      scene({
        materials: new Map([
          [
            "paint",
            {
              id: "paint",
              effect: "effect",
              shading: "lambert",
              channels: new Map([
                [
                  "diffuse",
                  { image: "image", uri: "paint.png", texcoord: "uv" },
                ],
              ]),
              opaqueMode: "A_ONE",
            },
          ],
        ]),
        draws: [
          {
            geometry: "triangle",
            material: "slot",
            mode: "triangles",
            attributes: new Map([
              [
                "POSITION",
                { width: 3, array: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0) },
              ],
              ["TEXCOORD_0", { width: 2, array: new Float32Array(6) }],
              ["TEXCOORD_1", { width: 2, array: uv }],
            ]),
          },
        ],
        nodes: [
          node({
            geometries: [
              {
                geometry: "triangle",
                materials: new Map([["slot", "paint"]]),
                textureCoordinates: new Map([["slot", new Map([["uv", 1]])]]),
              },
            ],
          }),
        ],
      }),
      new Map([["paint.png", texture]]),
    );
    const mesh = root.children[0]?.children[0];
    expect(mesh).toBeInstanceOf(Mesh);
    expect(mesh).toHaveProperty("material.map", texture);
    expect((mesh as Mesh).geometry.getAttribute("uv").array).toEqual(uv);
    texture.dispose();
  });

  it("applies the authored weights of a morph controller instance", () => {
    const geometry = "morphed";
    const morph = {
      id: "morph",
      geometry,
      method: "RELATIVE",
      targets: ["raised"],
      positions: [Float32Array.of(0, 0, 2, 0, 0, 2, 0, 0, 2)],
      weights: Float32Array.of(0.5),
    } as const;
    const { scene: root } = compose(
      scene({
        draws: [
          {
            geometry,
            mode: "triangles",
            attributes: new Map([
              [
                "POSITION",
                { width: 3, array: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0) },
              ],
            ]),
            positionIndices: Uint32Array.of(0, 1, 2),
          },
        ],
        nodes: [
          node({
            geometries: [
              {
                geometry,
                morph,
                materials: new Map(),
                textureCoordinates: new Map(),
              },
            ],
          }),
        ],
      }),
    );
    const mesh = root.children[0]?.children[0] as Mesh;
    expect(Array.from(mesh.geometry.getAttribute("position").array)).toEqual([
      0, 0, 1, 1, 0, 1, 0, 1, 1,
    ]);
  });

  it("keeps a static sheared matrix through world updates", () => {
    const matrix = new Float32Array(identity);
    matrix[4] = 0.5;
    const { scene: root } = compose(scene({ nodes: [node({ matrix })] }));
    root.updateMatrixWorld(true);
    expect(root.children[0].matrixWorld.toArray()).toEqual(Array.from(matrix));
  });

  it.each([1, -2])(
    "keeps authored shear while translating a node with scale %s",
    (scale) => {
      const shear = Float32Array.from(identity);
      shear[0] = scale;
      shear[4] = 0.5;
      const authored = shear.slice();
      authored[12] = 2;
      const { scene: root, animations } = compose(
        scene({
          nodes: [
            node({
              id: "sheared",
              matrix: authored,
              transforms: [
                { kind: "translate", sid: "move", values: [2, 0, 0] },
                {
                  kind: "matrix",
                  sid: "shear",
                  values: new Matrix4().fromArray(shear).transpose().toArray(),
                },
              ],
            }),
          ],
          animations: [
            {
              id: "move",
              name: "move",
              start: 0,
              end: 1,
              tracks: [
                {
                  ...track("sheared/move.X", ["LINEAR", "LINEAR"]),
                  values: Float32Array.of(2, 6),
                },
              ],
            },
          ],
        }),
      );
      const child = root.getObjectByName("sheared")!;
      root.updateMatrixWorld(true);
      expect.soft(child.matrixWorld.toArray()).toEqual(Array.from(authored));

      const mixer = new AnimationMixer(root);
      const action = mixer.clipAction(animations[0]);
      action.play();
      for (const time of [0.25, 0.75]) {
        mixer.setTime(time);
        root.updateMatrixWorld(true);
        const expected = Array.from(authored);
        expected[12] = 2 + 4 * time;
        expect.soft(child.matrixWorld.toArray()).toEqual(expected);
      }

      action.stop();
      root.updateMatrixWorld(true);
      expect(child.matrixWorld.toArray()).toEqual(Array.from(authored));
    },
  );

  it("keeps an ordinary float32 rotation editable", () => {
    const authored = new Matrix4().makeRotationAxis(
      new Vector3(1, 2, 3).normalize(),
      0.6,
    );
    const matrix = Float32Array.from(authored.toArray());
    const { scene: root } = compose(scene({ nodes: [node({ matrix })] }));
    const child = root.children[0];
    child.position.x = 5;
    root.updateMatrixWorld(true);
    expect(child.matrixWorld.elements[12]).toBe(5);
  });

  it("keeps a skinned draw in skeleton space without applying the instance transform twice", () => {
    const geometry = "skinned";
    const skin: ColladaSkin = {
      id: "skin",
      geometry,
      joints: ["joint"],
      jointReference: "id",
      inverseBinds: [Float32Array.from(identity)],
      bindShape: Float32Array.from(identity),
      offsets: Uint32Array.of(0, 1, 2, 3),
      jointIndices: Int32Array.of(0, 0, 0),
      weights: Float32Array.of(1, 1, 1),
    };
    const skeletal = Float32Array.from(identity);
    skeletal[12] = 2;
    const instance = Float32Array.from(identity);
    instance[12] = 100;
    const { scene: root } = compose(
      scene({
        draws: [
          {
            geometry,
            mode: "triangles",
            attributes: new Map([
              [
                "POSITION",
                { width: 3, array: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0) },
              ],
            ]),
            positionIndices: Uint32Array.of(0, 1, 2),
          },
        ],
        nodes: [
          node({ id: "joint", joint: true, matrix: skeletal }),
          node({
            matrix: instance,
            geometries: [
              {
                geometry,
                skin: { skin, skeletons: ["joint"], materials: new Map() },
                materials: new Map(),
                textureCoordinates: new Map(),
              },
            ],
          }),
        ],
      }),
    );
    const mesh = root.children.find((child) => child instanceof Mesh);
    expect(mesh?.geometry.getAttribute("position").array).toEqual(
      Float32Array.of(2, 0, 0, 3, 0, 0, 2, 1, 0),
    );
    expect(mesh?.parent).toBe(root);
  });

  it("holds stepped translation while interpolating rotation", () => {
    const { animations } = compose(
      scene({
        nodes: [
          node({
            id: "a",
            transforms: [
              { kind: "translate", sid: "t", values: [0, 0, 0] },
              { kind: "rotate", sid: "r", values: [0, 0, 1, 0] },
            ],
          }),
        ],
        animations: [
          {
            id: "mixed",
            name: "mixed",
            start: 0,
            end: 1,
            tracks: [
              track("a/t.X", ["STEP", "STEP"]),
              {
                ...track("a/r.ANGLE", ["LINEAR", "LINEAR"]),
                values: Float32Array.of(0, 90),
              },
            ],
          },
        ],
      }),
    );
    const [position, rotation] = animations[0].tracks;
    const translation = position.createInterpolant();
    expect(Array.from<unknown>(translation.evaluate(0.5))).toEqual([0, 0, 0]);
    expect(Array.from<unknown>(translation.evaluate(1))).toEqual([1, 0, 0]);
    expect(rotation.createInterpolant().evaluate(0.5)[2]).toBeCloseTo(
      Math.sin(Math.PI / 8),
    );
  });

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
    expect(curved?.tracks[0]?.times).toHaveLength(10);
    expect(stepped?.name).toBe("step");
    expect(stepped?.tracks[0]?.times).toHaveLength(2);
    expect(curved?.tracks[0]?.getInterpolation()).not.toBe(
      stepped?.tracks[0]?.getInterpolation(),
    );
  });
});
