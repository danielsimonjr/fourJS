import { expect, it } from "vitest";
import { createFbxLoader } from "../src/fbx.js";

/** ASCII FBX files a few megabytes long that once took minutes, or gigabytes, to read. */
const response = (text: string) =>
  ({
    ok: true,
    status: 200,
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  }) as never;
const rejected = { code: "UNTRUSTED_INPUT_REJECTED" };
/** Each case is refused or read in well under this; the old code needed far longer. */
const SOON = 180_000;
const fbxHead = "FBXHeaderExtension:  {\nFBXVersion: 7400\n}\n";
const fbx = (text: string) =>
  createFbxLoader().load(response(fbxHead + text), "a.fbx");

it(
  "reads an FBX deformer with many repeated fields once per field name",
  async () => {
    const n = 70_000;
    const asset = await fbx(
      'Objects:  {\nDeformer: 1, "a", "Skin" {\n' +
        "X:\n".repeat(n) +
        "Indexes: *1 {\na: 0\n}\n" +
        "Indexes:\n".repeat(n) +
        "}\n}\n",
    );
    expect(asset.meshes).toEqual([]);
  },
  SOON,
);

it(
  "resolves the axes of an FBX curve node once for all the properties it drives",
  async () => {
    const n = 45_000;
    const asset = await fbx(
      'Objects:  {\nAnimationCurveNode: 5, "n", "" {\n}\n' +
        'AnimationStack: 6, "AnimStack::s", "" {\n}\nAnimationLayer: 7, "l", "" {\n}\n' +
        'AnimationCurve: 8, "c", "" {\nKeyTime: *1 {\na: 0\n}\nKeyValueFloat: *1 {\na: 2\n}\n}\n}\n' +
        "Connections:  {\n" +
        'C: "OP",8,5,"d|X"\n'.repeat(n) +
        'C: "OP",5,9,"Lcl Translation"\n'.repeat(n) +
        'C: "OO",5,7\nC: "OO",7,6\n}\n',
    );
    const [stack] = asset.animations!;
    expect(stack.tracks).toHaveLength(n);
    expect(stack.tracks[0]).toMatchObject({ target: "9", kind: "position" });
    expect(stack.tracks[0].axes[0]!.values[0]).toBe(2);
    expect(stack.tracks[n - 1].axes).toBe(stack.tracks[0].axes);
  },
  SOON,
);

it(
  "charges every FBX track that each animation stack lists",
  async () => {
    const n = 3000;
    let objects =
      'AnimationCurveNode: 5, "n", "" {\n}\nAnimationLayer: 7, "l", "" {\n}\n' +
      'AnimationCurve: 8, "c", "" {\nKeyTime: *1 {\na: 0\n}\nKeyValueFloat: *1 {\na: 0\n}\n}\n';
    let links =
      'C: "OP",8,5,"d|X"\nC: "OO",5,7\n' +
      'C: "OP",5,9,"Lcl Translation"\n'.repeat(n);
    for (let i = 0; i < n; i++) {
      objects += `AnimationStack: ${100 + i}, "s", "" {\n}\n`;
      links += `C: "OO",7,${100 + i}\n`;
    }
    // 3000 stacks sharing 3000 tracks would be nine million references.
    await expect(
      fbx(`Objects:  {\n${objects}}\nConnections:  {\n${links}}\n`),
    ).rejects.toMatchObject(rejected);
  },
  SOON,
);

it(
  "keeps one FBX normal layer without searching the UV layers before it",
  async () => {
    const n = 25_000;
    let layers = "";
    for (let i = 0; i < n; i++)
      layers += `LayerElementUV: ${i} {\nMappingInformationType: "AllSame"\nReferenceInformationType: "Direct"\nUV: *2 {\na: 0,0\n}\n}\n`;
    for (let i = 0; i < n; i++)
      layers += `LayerElementNormal: ${n + i} {\nMappingInformationType: "AllSame"\nReferenceInformationType: "Direct"\nNormals: *3 {\na: 0,0,${i ? 1 : -1}\n}\n}\n`;
    const asset = await fbx(
      'Objects:  {\nGeometry: 1, "Geometry::g", "Mesh" {\n' +
        "Vertices: *9 {\na: 0,0,0,1,0,0,0,1,0\n}\nPolygonVertexIndex: *3 {\na: 0,1,-3\n}\n" +
        layers +
        "}\n}\n",
    );
    const geometry = asset.meshes[0].renderGeometry!;
    expect(geometry.uvSets).toHaveLength(n);
    expect([...geometry.normals!]).toEqual([0, 0, -1, 0, 0, -1, 0, 0, -1]);
  },
  SOON,
);
