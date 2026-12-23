import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, PerspectiveCamera } from "@fourjs/scene";
import { instantiateScene, serializeScene } from "@fourjs/serialization";
import { cloneSceneNode, copySceneNode } from "../src/scene-node-copy.js";
import { registerSceneNodeTypes } from "../src/scene-serializers.js";
import { writeThreeCamera } from "../src/three-camera-writer.js";
import { parseThreeObject } from "../src/three-object.js";
import { writeThreeObject } from "../src/three-scene-writer.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// Aim the native object and compare it with the rotation recorded from r187.
function compareAim(native, { target, rotation }) {
  native.lookAt(new Vector3(...target));
  const { x, y, z, w } = native.rotation;
  const [rx, ry, rz, rw] = rotation;
  expect(Math.abs(rx * x + ry * y + rz * z + rw * w)).toBeCloseTo(1, 12);
}

// Exported documents get new ids and carry rounding from the matrix math.
function expectDocument(actual, recorded) {
  const plain = JSON.parse(
    JSON.stringify(actual, (key, value) => (key === "uuid" ? "uuid" : value)),
  );
  const near = (value) =>
    typeof value === "number"
      ? expect.closeTo(value, 12)
      : Array.isArray(value)
        ? value.map(near)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.entries(value).map(([key, item]) => [key, near(item)]),
            )
          : value;
  expect(plain).toEqual(near(recorded));
}

it.each(["PerspectiveCamera", "OrthographicCamera"])(
  "preserves the r187 %s roll after copying and reloading a parented camera",
  (name) => {
    const authored = reference(`${name} rig`);
    const source = parseThreeObject(authored.document);
    const native = source.nodes.get(authored.camera);
    compareAim(native, authored.aims[0]);
    const copiedRig = cloneSceneNode(source.root);
    expect(copiedRig.children[0].up).not.toBe(native.up);
    compareAim(copiedRig.children[0], authored.aims[1]);
    const io = registerSceneNodeTypes();
    const restored = instantiateScene(
      serializeScene(source.root, io.components, io.write),
      io.components,
      io.read,
    );
    compareAim(restored.children[0], authored.aims[2]);

    // The r187 ObjectLoader read this exact document and aimed its camera.
    const json = writeThreeObject(restored);
    expect(json.object.up).toEqual([0, 1, 0]);
    expect(json.object.children[0].up).toEqual([0.25, 0, 2]);
    const loaded = reference(`${name} loaded rig`);
    expectDocument(json, loaded.document);
    compareAim(native, loaded);

    const standalone = cloneSceneNode(native);
    const alone = reference(`${name} loaded alone`);
    expectDocument(writeThreeCamera(standalone), alone.document);
    expect(standalone.up.toArray()).toEqual(alone.up);
    compareAim(standalone, alone);
    source.dispose();
  },
);

it("resets an existing copy to +Y and rejects malformed authored scene directions", () => {
  const target = new PerspectiveCamera();
  const retained = target.up;
  retained.set(2, 3, 4);
  copySceneNode(target, new PerspectiveCamera());
  expect(target.up).toBe(retained);
  expect(target.hasCustomUp).toBe(false);

  // An r187 Group document without its up vector
  const record = {
    metadata: { version: 4.7, type: "Object", generator: "Object3D.toJSON" },
    object: {
      uuid: "d4c57b4c-56f0-46f1-a272-63ac7999c7e0",
      type: "Group",
      layers: 1,
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    },
  };
  expect(parseThreeObject(record).root.hasCustomUp).toBe(false);
  for (const up of [
    [1, 0],
    [0, Infinity, 0],
  ])
    expect(() =>
      parseThreeObject({ ...record, object: { ...record.object, up } }),
    ).toThrow();
  const invalid = new Group();
  invalid.up.x = NaN;
  expect(() => writeThreeObject(invalid)).toThrow(/finite/);
});
