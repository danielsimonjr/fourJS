import { expect, it } from "vitest";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { DirectionalLight, SpotLight } from "../src/compat/lights.js";
import { Quaternion, Vector3 } from "../src/compat/math.js";
import {
  AnimationClip,
  InterpolateDiscrete,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from "../src/compat/animation.js";
import { Group, Scene } from "../src/compat/object3d.js";
import { Mesh } from "../src/compat/mesh.js";
import { BoxGeometry } from "../src/compat/geometry.js";
import { PerspectiveCamera } from "../src/compat/cameras.js";
import { MeshStandardMaterial } from "../src/compat/standard.js";

function sceneFixture() {
  const scene = new Scene();
  scene.name = "Stage";
  scene.userData = { label: "Project" };
  const box = new Mesh(
    new BoxGeometry(),
    new MeshStandardMaterial({ color: 0x2244ff }),
  );
  box.name = "Blue";
  box.position.set(2, 3, 4);
  box.userData = {
    note: "Paint",
    gltfExtensions: { EXT_test: { finish: "blue" } },
  };
  const camera = new PerspectiveCamera(45, 1, 0.1, 1000);
  const other = box.clone();
  other.name = "Hidden";
  other.visible = false;
  scene.add(box, camera, other);
  return { scene, box, other };
}
function decode(buffer) {
  const view = new DataView(buffer);
  expect(view.getUint32(0, true)).toBe(0x46546c67);
  expect(view.getUint32(8, true)).toBe(buffer.byteLength);
  const end = view.getUint32(12, true) + 20;
  expect(end % 4).toBe(0);
  const json = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 20, end - 20)),
  );
  return { json, tail: new Uint8Array(buffer, end) };
}
it("exports a hierarchy with user data, custom extensions, cameras and named transform clips", async () => {
  const { scene, box } = sceneFixture();
  const a = new AnimationClip("Take", -1, [
    new VectorKeyframeTrack(
      "Blue.position",
      [0, 1],
      [2, 3, 4, 5, 6, 7],
      InterpolateDiscrete,
    ),
    new QuaternionKeyframeTrack(
      box.uuid + ".quaternion",
      [0, 1],
      [0, 0, 0, 1, 0, 1, 0, 0],
    ),
  ]);
  const exporter = new GLTFExporter();
  const gltf = await exporter.parseAsync(scene, {
    includeCustomExtensions: true,
    animations: [a],
  });
  expect(gltf.scenes[0]).toMatchObject({
    name: "Stage",
    extras: { label: "Project" },
  });
  expect(gltf.cameras[0].type).toBe("perspective");
  expect(gltf.nodes).toHaveLength(2);
  expect(gltf.nodes[0]).toMatchObject({
    name: "Blue",
    translation: [2, 3, 4],
    extras: { note: "Paint" },
    extensions: { EXT_test: { finish: "blue" } },
  });
  expect(gltf.nodes[0].extras.gltfExtensions).toBeUndefined();
  expect(gltf.buffers[0].uri).toMatch(
    /^data:application\/octet-stream;base64,/,
  );
  expect(gltf.animations[0].name).toBe("Take");
  expect(gltf.animations[0].channels.map((c) => c.target)).toEqual([
    { node: 0, path: "translation" },
    { node: 0, path: "rotation" },
  ]);
  expect(gltf.animations[0].samplers[0].interpolation).toBe("STEP");
  expect(box.userData.gltfExtensions.EXT_test.finish).toBe("blue");
  const all = await new Promise((resolve, reject) =>
    exporter.parse(scene, resolve, reject, { onlyVisible: false }),
  );
  expect(all.nodes[2].name).toBe("Hidden");
  expect(all.nodes[0].extras).toEqual(box.userData);
});

it("groups loose objects without modifying parents, applies resource changes and separates scenes", async () => {
  const { scene, box } = sceneFixture();
  const original = new Group();
  original.position.set(2, 0, 0);
  const mesh = new Mesh(new BoxGeometry());
  original.add(mesh);
  mesh.name = "Box";
  mesh.position.set(8, 0, 0);
  mesh.material = new MeshStandardMaterial({ roughness: 0.375 });
  const exporter = new GLTFExporter();
  const data = await exporter.parseAsync([scene, mesh], { trs: true });
  expect(data.scenes).toHaveLength(2);
  const node = data.nodes[data.scenes[1].nodes[0]];
  expect(node.translation).toEqual([8, 0, 0]);
  expect(mesh.parent).toBe(original);
  expect(scene.children[0]).toBe(box);
  expect(
    data.materials.some(
      (m) => m.pbrMetallicRoughness.roughnessFactor === 0.375,
    ),
  ).toBe(true);
  const single = await exporter.parseAsync(mesh, {
    animations: [
      new AnimationClip("", -1, [
        new VectorKeyframeTrack(".scale", [0, 1], [1, 1, 1, 2, 2, 2]),
      ]),
    ],
  });
  expect(single.animations[0].channels[0].target).toEqual({
    node: 0,
    path: "scale",
  });
});

it("runs plug-ins once per resource and retains GLB byte offsets even when the JSON size changes", async () => {
  const { scene, other } = sceneFixture();
  other.visible = true;
  const seen = [];
  const create = (writer) => ({
    beforeParse(input) {
      expect(input).toEqual([scene]);
      seen.push("before");
    },
    async writeMaterial(_surface, def) {
      def.name = "Replaced";
      seen.push("material");
    },
    writeMesh(_object, def) {
      def.name = "Geometry";
      seen.push("mesh");
    },
    writeNode(object, def) {
      if (object.name === "Blue") def.name = "Longer name 🦊";
      seen.push("node");
    },
    afterParse() {
      writer.extensionsRequired.EXT_thing = true;
      writer.extensionsUsed.EXT_disabled = false;
      writer.json.extensions = { EXT_thing: { value: 7 } };
      seen.push("after");
    },
  });
  const exporter = new GLTFExporter()
    .setTextureUtils({
      decompress() {
        throw new Error("No compressed textures");
      },
    })
    .register(create)
    .register(create);
  const edited = decode(await exporter.parseAsync(scene, { binary: true }));
  expect(edited.json.nodes[0].name).toBe("Longer name 🦊");
  expect(edited.json.extensionsRequired).toContain("EXT_thing");
  expect(edited.json.extensionsUsed).toContain("EXT_thing");
  expect(edited.json.extensionsUsed).not.toContain("EXT_disabled");
  expect(edited.json.materials[0].name).toBe("Replaced");
  expect(edited.json.meshes[0].name).toBe("Geometry");
  expect(seen).toEqual([
    "before",
    "material",
    "mesh",
    "node",
    "node",
    "node",
    "after",
  ]);
  const plain = decode(
    await exporter
      .setTextureUtils(null)
      .unregister(create)
      .parseAsync(scene, { binary: true }),
  );
  expect(plain.tail).toEqual(edited.tail);
  expect(plain.json.nodes[0].name).toBe("Blue");
  expect(edited.tail.length).toBeGreaterThan(8);
  const json = await exporter.register(() => ({})).parseAsync(new Group());
  expect(json.nodes).toHaveLength(1);
});

it("reports unbound, unsupported and invalid tracks and asynchronous errors", async () => {
  const { scene } = sceneFixture();
  const exporter = new GLTFExporter();
  for (const key of [
    "Unknown.position",
    "Blue.position[x]",
    "Blue.material.color",
    "a".repeat(1025),
  ]) {
    const track = new VectorKeyframeTrack(key, [0, 1], [2, 3, 4, 5, 6, 7]);
    await expect(
      exporter.parseAsync(scene, {
        animations: [new AnimationClip("A", -1, [track])],
      }),
    ).rejects.toThrow();
  }
  await expect(
    new Promise((resolve, reject) => exporter.parse([], resolve, reject)),
  ).rejects.toThrow(/at least one/i);
  exporter.register(() => ({
    async beforeParse() {
      throw new Error("plug-in error");
    },
  }));
  await expect(exporter.parseAsync(scene)).rejects.toThrow("plug-in error");
});

it("keeps a pivot mesh's displayed wireframe intact while decorating its authored surface", async () => {
  const { box } = sceneFixture();
  box.pivot = box.position.clone().set(1, 2, 3);
  box.rotation.z = 0.8;
  box.material.wireframe = true;
  box.syncResources();
  const displayed = box.native.bindGeometry;
  const exporter = new GLTFExporter().register(() => ({
    writeMaterial(_source, def) {
      def.name = "Paint";
    },
    writeMesh(_mesh, def) {
      def.name = "Hull";
    },
    writeNode(_object, def) {
      def.name = "Hinge";
    },
  }));
  const data = await exporter.parseAsync(box);
  expect(data.nodes[0].name).toBe("Hinge");
  expect(data.meshes[0].name).toBe("Hull");
  expect(data.materials[0].name).toBe("Paint");
  expect(data.meshes[0].primitives[0].mode ?? 4).toBe(4);
  expect(box.native.bindGeometry).toBe(displayed);
});

it("writes the target direction of a light without moving its other children", async () => {
  const sun = new DirectionalLight();
  const spot = new SpotLight();
  spot.position.set(0, 0, 1);
  spot.target.position.set(0, 0, 0);
  const { box } = sceneFixture();
  box.material.name = "Cerulean";
  box.material.userData = { note: "test" };
  sun.add(box);
  const exporter = new GLTFExporter();
  for (const binary of [false, true]) {
    const output = await exporter.parseAsync([sun, spot], { binary });
    const json = binary ? decode(output).json : output;
    const [main, aligned] = json.nodes;
    const emitter = json.nodes[main.children[1]];
    const dir = new Vector3(0, 0, -1).applyQuaternion(
      new Quaternion(...emitter.rotation),
    );
    expect(dir.y).toBeCloseTo(-1);
    expect(aligned.extensions.KHR_lights_punctual.light).toBeDefined();
    expect(emitter.extensions.KHR_lights_punctual.light).toBeDefined();
    expect(json.nodes[main.children[0]].name).toBe("Blue");
    expect(json.materials[0]).toMatchObject({
      name: "Cerulean",
      extras: { note: "test" },
    });
    expect(box.parent).toBe(sun);
    expect(sun.children).toHaveLength(1);
  }
});

it("exports straight-alpha surfaces and leaves a wireframe intact after rejection", async () => {
  const { box } = sceneFixture();
  box.material.opacity = 0.35;
  box.material.transparent = true;
  box.material.wireframe = true;
  box.syncResources();
  const displayed = box.native.bindGeometry;
  const exporter = new GLTFExporter();
  const json = await exporter.parseAsync(box);
  expect(json.materials[0].alphaMode).toBe("BLEND");
  expect(json.materials[0].pbrMetallicRoughness.baseColorFactor[3]).toBeCloseTo(
    0.35,
  );
  const key = new VectorKeyframeTrack("Missing.scale", [0], [1, 1, 1]);
  await expect(
    exporter.parseAsync(box, {
      animations: [new AnimationClip("X", -1, [key])],
    }),
  ).rejects.toThrow(/Unknown/);
  expect(box.native.bindGeometry).toBe(displayed);
});

it("writes shared materials once and detaches returned extras from live data", async () => {
  const { box } = sceneFixture();
  const second = new Mesh(new BoxGeometry(2, 2, 2), box.material);
  const spot = new SpotLight();
  spot.userData.gltfExtensions = { EXT_aim: { orient: "down" } };
  const name = "Cerulean";
  box.material.userData = { name };
  let calls = 0;
  const exporter = new GLTFExporter().register(() => ({
    writeMaterial(_source, definition) {
      calls++;
      definition.extras.name = "Sky";
    },
  }));
  const data = await exporter.parseAsync([box, second, spot], {
    includeCustomExtensions: true,
    maxTextureSize: 32,
  });
  expect(calls).toBe(1);
  expect(data.materials[0].extras.name).toBe("Sky");
  expect(box.material.userData).toEqual({ name });
  expect(data.nodes[2].extensions.EXT_aim.orient).toBe("down");
  const result = await new Promise((resolve) =>
    new GLTFExporter().parse(box, resolve),
  );
  expect(result.materials[0].extras.name).toBe(name);
});
