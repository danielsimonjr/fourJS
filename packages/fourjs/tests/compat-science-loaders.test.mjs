import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { PDBLoader } from "../src/compat/addons/loaders/PDBLoader.js";
import { VTKLoader } from "../src/compat/addons/loaders/VTKLoader.js";
import { MDDLoader } from "../src/compat/addons/loaders/MDDLoader.js";
import { BVHLoader } from "../src/compat/addons/loaders/BVHLoader.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const asset = (name) =>
  readFileSync(new URL("../../assets/tests/fixtures/" + name, import.meta.url));
const dance = readFileSync(
  new URL(
    "../../../tests/fixtures/bvh/pirouette-three-frames.bvh",
    import.meta.url,
  ),
  "utf8",
);
const compressed = asset("vtk/cube_binary.vtp");
const quad =
  "# vtk DataFile Version 3.0\nquad\nASCII\nDATASET POLYDATA\nPOINTS 4 float\n0 0 0  1 0 0  1 1 0  0 1 0\nPOLYGONS 1 5\n4 0 1 2 3\n";
const close = (actual, expected, precision = 5) =>
  expect(Array.from(actual)).toEqual(
    expected.map((x) => expect.closeTo(x, precision)),
  );
const atom = (serial, name, x) =>
  ("ATOM  " + String(serial).padStart(5) + "  " + name).padEnd(30) +
  String(x).padStart(8) +
  "   1.000  -0.250";
const pdb = [
  atom(42, "C", -1),
  atom(9, "O", 2),
  "CONECT    9   42",
  "CONECT   42    9    9",
].join("\n");
const mdd = (times = [0, 0.25, 1], points = [0, 10, 1, 11, 3, 13]) => {
  const view = new DataView(
    new ArrayBuffer(8 + 4 * times.length + 12 * points.length),
  );
  view.setUint32(0, times.length);
  view.setUint32(4, points.length / times.length);
  times.forEach((t, i) => view.setFloat32(8 + 4 * i, t));
  points.forEach((x, i) => view.setFloat32(8 + 4 * times.length + 12 * i, x));
  return view.buffer;
};

it("returns canonical PDB atom labels, display bytes, linear RGB and independent unique bond endpoints", () => {
  const loader = new PDBLoader();
  const {
    geometryAtoms: points,
    geometryBonds: lines,
    json,
  } = loader.parse(pdb);
  expect(json.atoms).toEqual([
    [-1, 1, -0.25, [144, 144, 144], "C"],
    [2, 1, -0.25, [255, 13, 13], "O"],
  ]);
  expect(points.native.mode).toBe("points");
  expect(points.attributes.color.itemSize).toBe(3);
  expect(points.attributes.color.getX(0)).toBeCloseTo(0.278894, 5);
  expect(lines.native.mode).toBe("lines");
  expect(lines.index).toBeNull();
  expect(Array.from(lines.native.positions)).toEqual([
    2, 1, -0.25, -1, 1, -0.25,
  ]);
  points.attributes.position.setX(0, 30);
  points.dispose();
  expect(lines.attributes.position.getX(1)).toBe(-1);
  expect(() => loader.parse("CONECT    9   42")).toThrow(/missing atom/);
  loader.model = 2;
  const frames = [
    "MODEL        1",
    atom(1, "C", 1),
    "ENDMDL",
    "MODEL        2",
    atom(1, "C", 2),
    "ENDMDL",
  ];
  expect(loader.parse(frames.join("\n")).json.atoms[0][0]).toBe(2);
});

it("matches recorded VTK face order, accepts offset views and decodes compressed XML in either mode", async () => {
  const loader = new VTKLoader(),
    g = loader.parse(quad);
  const r187 = recorded(
    new URL("../../assets/tests/pcd-vtk-parse.test.mjs", import.meta.url).href,
  ).inOrder("ASCII VTK triangulation and enforces file");
  expect(g.native.positions).toEqual(r187("positions"));
  expect(Array.from(g.index.array)).toEqual(r187("indices"));
  const padded = new Uint8Array(compressed.length + 4).fill(9);
  padded.set(compressed, 2);
  const asyncCube = await loader.parseAsync(compressed);
  const cube = loader.parse(padded.subarray(2, -2));
  expect(cube.attributes.position.count).toBe(24);
  expect(cube.attributes.normal.count).toBe(24);
  expect(cube.attributes.uv.count).toBe(24);
  expect(cube.index.count).toBe(36);
  for (const key of ["positions", "normals", "uvs", "indices"])
    expect(cube.native[key]).toEqual(asyncCube.native[key]);
  expect(() => loader.parse(asset("vtu/mixed-base64.vtu"))).toThrow(
    /Mixed VTK/,
  );
  expect(() => loader.parse(quad.replace("4 0 1 2 3", "4 0 1 2 7"))).toThrow(
    /index/,
  );
  expect(() => loader.parse(" ".repeat(67108865))).toThrow(/input limit/);
});

it("matches the non-uniform r187 MDD cache, including interpolated weights, names and independently editable samples", () => {
  const reference = recorded(
    new URL("../../assets/tests/mdd-r187.test.mjs", import.meta.url).href,
  );
  const expected = reference("e10bb74c2b576cb4 file");
  const bytes = mdd();
  const padded = new Uint8Array(bytes.byteLength + 4).fill(30);
  padded.set(new Uint8Array(bytes), 2);
  const { clip, morphTargets, sample } = new MDDLoader().parse(
    padded.subarray(2, -2),
  );
  expect(clip.duration).toBe(expected.clip.duration);
  const [track] = clip.tracks;
  expect(track).toBeInstanceOf(F.NumberKeyframeTrack);
  expect(track.name).toBe(".morphTargetInfluences");
  expect(track.times).toEqual(expected.clip.times);
  expect(track.getValueSize()).toBe(3);
  close(
    track.createInterpolant().evaluate(0.5),
    reference("e10bb74c2b576cb4 influences at 0.5"),
  );
  for (const [i, target] of morphTargets.entries()) {
    expect(target.name).toBe("morph_" + i);
    expect(target.count).toBe(expected.morphTargets[i].count);
    expect(target.array).toEqual(expected.morphTargets[i].array);
  }
  morphTargets[1].setX(0, 99);
  close(sample(0.5, new Float32Array(6)), [5 / 3, 0, 0, 35 / 3, 0, 0]);
  expect(() => new MDDLoader().parse(mdd([0, 0, 1]))).toThrow(/increase/);
  expect(() =>
    new MDDLoader().parse(
      mdd(
        Array.from({ length: 2049 }, (_, i) => i),
        new Array(2049).fill(1),
      ),
    ),
  ).toThrow(/2,048/);
  expect(() => new MDDLoader().parse({ byteLength: 67108865 })).toThrow(
    /input limit/,
  );
});

it("matches the r187 BVH pirouette pose through the compatibility mixer at frame 1.5", () => {
  const { skeleton, clip } = new BVHLoader().parse(dance);
  expect(skeleton).toBeInstanceOf(F.Skeleton);
  expect(skeleton.bones).toHaveLength(57);
  const root = skeleton.bones[0];
  const hand = skeleton.getBoneByName("lHand");
  expect(root).toBeInstanceOf(F.Bone);
  expect(hand.parent.name).toBe("lForeArm");
  expect(clip.tracks).toHaveLength(86);
  expect(clip.tracks[0].name).toBe("hip.position");
  expect(clip.tracks[1].name).toBe("hip.quaternion");
  expect(clip.duration).toBeCloseTo(0.01666666, 8);
  const mixer = new F.AnimationMixer(root);
  mixer.clipAction(clip).play();
  mixer.setTime(0.012499995);
  // r187 fixture recorded in tests/integration/bvh.test.ts.
  close(root.position.toArray(), [13.57680035, 82.49530029, 145.6914978]);
  close(
    root.quaternion.toArray(),
    [0.06650147, -0.85715193, 0.15020652, 0.48816612],
  );
  close(hand.position.toArray(), [22.58790016, 0.77320898, 7.07136011]);
  close(
    hand.quaternion.toArray(),
    [0.19278471, -0.02545126, -0.00641706, 0.98088998],
  );
});

it("binds duplicate or reserved BVH names independently and honors channel switches and static clips", () => {
  const text = `HIERARCHY ROOT A { OFFSET 1 2 3 CHANNELS 1 Yposition
    JOINT A { OFFSET 7 8 9 CHANNELS 3 Zrotation Xposition Xrotation
    JOINT constructor { OFFSET 2 0 0 CHANNELS 0 End Site { OFFSET 0 1 0 } } } }
    MOTION Frames: 2 Frame Time: 0.25
    0 0 0 0
    4 90 6 90`;
  const loader = new BVHLoader();
  loader.animateBoneRotations = false;
  const { clip, skeleton } = loader.parse(text);
  expect(clip.tracks.map((t) => t.name)).toEqual(
    skeleton.bones.slice(0, 3).map((b) => b.uuid + ".position"),
  );
  const mixer = new F.AnimationMixer(skeleton.bones[0]);
  mixer.clipAction(clip).play();
  mixer.setTime(0.125);
  expect(skeleton.bones[0].position.y).toBe(4);
  expect(skeleton.bones[1].position.x).toBe(10);
  loader.animateBonePositions = false;
  expect(loader.parse(text).clip.tracks).toHaveLength(0);
  loader.animateBoneRotations = true;
  expect(
    loader
      .parse(text)
      .clip.tracks.every((t) => t instanceof F.QuaternionKeyframeTrack),
  ).toBe(true);
  const still = loader.parse(
    "HIERARCHY ROOT Still { OFFSET 1 2 3 CHANNELS 0 } MOTION Frames: 9000000 Frame Time: .5",
  );
  expect(still.clip.duration).toBe(4499999.5);
  expect(still.clip.tracks[0].times.length).toBe(1);
});

it("rejects overflowing channel data, excessive pose counts and unrepresentable BVH timing before playback", () => {
  const loader = new BVHLoader();
  const header =
    "HIERARCHY ROOT A { OFFSET 1 2 3 CHANNELS 1 Xposition } MOTION Frames: 2 Frame Time: ";
  expect(() => loader.parse(header + "1e-77 0 1")).toThrow(/frame times/);
  expect(() => loader.parse(header + ".1 0 1e44")).toThrow(/motion exceeds/);
  expect(() =>
    loader.parse(header.replace("1 2 3", "1 1e60 3") + ".1 0 0"),
  ).toThrow(/offset/);
  expect(() =>
    loader.parse(
      header.replace("Frames: 2", "Frames: 262145") +
        ".1 " +
        "0 ".repeat(262145),
    ),
  ).toThrow(/pose limit/);
  expect(() => loader.parse(" ".repeat(8388609))).toThrow(/input limit/);
});

it("shares loading-manager progress and URL rewriting across all four formats and reports malformed assets", async () => {
  const done = vi.fn(),
    fail = vi.fn(),
    progress = vi.fn();
  const manager = new F.LoadingManager(done, undefined, fail);
  manager.setURLModifier((path) => "memory/" + path);
  const files = new Map([
    ["molecule", pdb],
    ["volume", compressed],
    ["rig", dance],
    ["cache", mdd()],
    ["invalid", "bad cache"],
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const file = files.get(url.slice("memory/".length));
      return new Response(file);
    }),
  );
  const results = await Promise.all([
    new PDBLoader(manager).loadAsync("molecule", progress),
    new VTKLoader(manager).loadAsync("volume"),
    new BVHLoader(manager).loadAsync("rig"),
    new MDDLoader(manager).loadAsync("cache"),
  ]);
  expect(results[0].json.atoms).toHaveLength(2);
  expect(results[1].index.count).toBe(36);
  expect(results[2].skeleton.bones).toHaveLength(57);
  expect(results[3].clip.duration).toBe(1);
  expect(done).toHaveBeenCalledOnce();
  expect(progress).toHaveBeenCalled();
  await expect(new MDDLoader(manager).loadAsync("invalid")).rejects.toThrow(
    /MDD/,
  );
  expect(fail).toHaveBeenCalledWith("memory/invalid");
});

it("releases unclaimed atom, bond and skeleton results", async () => {
  const disposed = vi.spyOn(F.BufferGeometry.prototype, "dispose");
  const released = vi.spyOn(F.Skeleton.prototype, "dispose");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => new Response(url === "molecule" ? pdb : dance)),
  );
  await new Promise((resolve, reject) => {
    const manager = new F.LoadingManager(resolve, undefined, reject);
    new PDBLoader(manager).load("molecule");
    new BVHLoader(manager).load("rig");
  });
  expect(disposed).toHaveBeenCalledTimes(2);
  // Skeleton initialisation releases stale palettes, then ModelLoader releases the unclaimed rig.
  expect(released).toHaveBeenCalledTimes(2);
});
