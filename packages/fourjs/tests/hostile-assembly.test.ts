import {
  createColladaSceneLoader,
  createFbxLoader,
  createUsdLoader,
  type ColladaScene,
  type ColladaSceneNode,
  type RhinoAsset,
  type TdsAsset,
  type UsdAsset,
  type UsdPrim,
  type VoxAsset,
} from "@fourjs/assets";
import { FourError } from "@fourjs/core";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { MAXIMUM_HIERARCHY_DEPTH } from "../src/hierarchy-limit.js";
import {
  createNativeColladaLoader,
  instantiateTexturedCollada,
} from "../src/collada-images.js";
import { instantiateCollada } from "../src/collada.js";
import { instantiateFbx } from "../src/fbx.js";
import { leavesDocument } from "../src/resource-uri.js";
import { instantiateRhino } from "../src/rhino.js";
import { instantiateTds } from "../src/tds.js";
import { parseThreeTextureResources } from "../src/three-texture.js";
import { instantiateTexturedUsd } from "../src/usd-textures.js";
import { instantiateUsd } from "../src/usd.js";
import { instantiateVox } from "../src/vox.js";

const tooDeep = MAXIMUM_HIERARCHY_DEPTH + 1;
const refusal = new RegExp(
  "deeper than " + String(MAXIMUM_HIERARCHY_DEPTH) + " levels",
);

function fbxChain(length: number) {
  let models = "",
    links = "";
  for (let i = 1; i <= length; i++) {
    models += `Model: ${i},"Model::N${i}","Null" {}\n`;
    if (i > 1) links += `C: "OO",${i},${i - 1}\n`;
  }
  return (
    "FBXHeaderExtension: { FBXVersion: 7400 }\nObjects: {\n" +
    models +
    "}\nConnections: {\n" +
    links +
    "}\n"
  );
}

it("builds an FBX model chain at the depth limit and refuses one level more", async () => {
  const load = (length: number) =>
    createFbxLoader().load(new Response(fbxChain(length)), "chain.fbx");
  const built = instantiateFbx(await load(MAXIMUM_HIERARCHY_DEPTH));
  // The instance still fits under an application's own nodes.
  new Group().add(new Group().add(built.scene));
  expect(built.models.size).toBe(MAXIMUM_HIERARCHY_DEPTH);
  built.dispose();
  const hostile = await load(tooDeep);
  expect(() => instantiateFbx(hostile)).toThrow(refusal);
});

function usdChain(length: number): UsdAsset {
  const prims = new Map<string, UsdPrim>();
  let child: UsdPrim | undefined;
  for (let i = length; i >= 1; i--) {
    const prim: UsdPrim = {
      name: "p",
      path: "/" + i,
      typeName: "Xform",
      specifier: "def",
      metadata: new Map(),
      properties: new Map(),
      children: child ? [child] : [],
    };
    prims.set(prim.path, prim);
    child = prim;
  }
  return {
    metadata: new Map(),
    roots: [child!],
    prims,
    rootLayer: "chain.usda",
    files: [],
    readFile: () => Promise.reject(new Error("no package")),
  };
}

it("builds a USD prim chain at the depth limit and refuses one level more", () => {
  const built = instantiateUsd(usdChain(MAXIMUM_HIERARCHY_DEPTH));
  // The instance still fits under an application's own nodes.
  new Group().add(new Group().add(built.scene));
  expect(built.nodes.size).toBe(MAXIMUM_HIERARCHY_DEPTH);
  built.dispose();
  expect(() => instantiateUsd(usdChain(tooDeep))).toThrow(refusal);
});

it("refuses a USD skeleton whose joint paths nest past the depth limit", async () => {
  const joints: string[] = [];
  let path = "j";
  for (let i = 0; i < tooDeep; i++) {
    joints.push(JSON.stringify(path));
    path += "/j";
  }
  const asset = await createUsdLoader().load(
    new Response(
      `#usda 1.0\ndef Skeleton "S" { uniform token[] joints=[${joints.join(",")}] }`,
    ),
    "rig.usda",
  );
  expect(() => instantiateUsd(asset)).toThrow(refusal);
});

it("reads a constant USD skin binding once for all points", async () => {
  // Every point shares the same 3000 influences. Reading them per point
  // would take 3000 * 30000 steps.
  const influences = 3000,
    faces = 10000;
  const points: string[] = [],
    indices: number[] = [];
  for (let i = 0; i < faces * 3; i++) {
    points.push(`(${i},${i % 7},${i % 3})`);
    indices.push(i);
  }
  const names = Array.from({ length: influences }, (_, i) => `"j${i}"`);
  const text = `#usda 1.0
def Skeleton "S" { uniform token[] joints=[${names.join(",")}] }
def Mesh "M" {
  rel skel:skeleton=</S>
  int[] faceVertexCounts=[${Array<number>(faces).fill(3).join(",")}]
  int[] faceVertexIndices=[${indices.join(",")}]
  point3f[] points=[${points.join(",")}]
  int[] primvars:skel:jointIndices=[${names.map((_, i) => i).join(",")}] (elementSize=${influences} interpolation="constant")
  float[] primvars:skel:jointWeights=[${names.map((_, i) => i + 1).join(",")}] (elementSize=${influences} interpolation="constant")
}`;
  const asset = await createUsdLoader().load(new Response(text), "skin.usda");
  const started = performance.now();
  const instance = instantiateUsd(asset);
  const elapsed = performance.now() - started;
  const { joints, weights } = instance.meshes[0].bindGeometry;
  const last = (faces * 3 - 1) * 4;
  expect(Array.from(joints!.subarray(last, last + 4))).toEqual([
    2999, 2998, 2997, 2996,
  ]);
  expect(weights![last]).toBeCloseTo(3000 / (3000 + 2999 + 2998 + 2997));
  expect(Array.from(joints!.subarray(0, 4))).toEqual([2999, 2998, 2997, 2996]);
  instance.dispose();
  expect(elapsed).toBeLessThan(5000);
}, 60_000);

function colladaNode(
  id: string,
  children: ColladaSceneNode[] = [],
): ColladaSceneNode {
  return {
    id,
    joint: false,
    matrix: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
    transforms: [],
    cameras: [],
    lights: [],
    skins: [],
    morphs: [],
    geometries: [],
    children,
  };
}
function colladaScene(nodes: ColladaSceneNode[]): ColladaScene {
  return {
    materials: new Map(),
    animations: [],
    cameras: new Map(),
    lights: new Map(),
    skins: new Map(),
    morphs: new Map(),
    scene: "scene",
    metersPerUnit: 1,
    upAxis: "Y_UP",
    nodes,
    draws: [],
  };
}

it("builds a COLLADA node chain at the depth limit and refuses one level more", () => {
  function chain(length: number) {
    let node = colladaNode("leaf");
    for (let i = 1; i < length; i++) node = colladaNode("n" + i, [node]);
    return colladaScene([node]);
  }
  const built = instantiateCollada(chain(MAXIMUM_HIERARCHY_DEPTH));
  // The instance still fits under an application's own nodes.
  new Group().add(new Group().add(built.scene));
  expect(built.nodes.size).toBe(MAXIMUM_HIERARCHY_DEPTH);
  built.dispose();
  expect(() => instantiateCollada(chain(tooDeep))).toThrow(refusal);
});

it("resolves each COLLADA joint binding without scanning unrelated nodes", () => {
  let scanned = 0;
  const bystanders = Array.from({ length: 2000 }, (_, i) => {
    const node = colladaNode("other" + i);
    return Object.defineProperty(node, "transforms", {
      get() {
        scanned++;
        return [];
      },
    });
  });
  const links = Array.from({ length: 200 }, (_, i) => {
    const node = colladaNode("link" + i);
    node.transforms.push({ kind: "rotate", sid: "a", values: [0, 0, 1, 10] });
    return node;
  });
  const scene = colladaScene([...bystanders, ...links]);
  const joints = new Map(
    links.map((_, i) => [
      "j" + i,
      {
        id: "j" + i,
        name: "",
        kind: "revolute" as const,
        axis: [0, 0, 1],
        min: -180,
        max: 180,
      },
    ]),
  );
  scene.kinematics = {
    joints,
    bindings: links.map((_, i) => ({
      joint: joints.get("j" + i)!,
      target: "link" + i + "/a",
    })),
  };
  const instance = instantiateCollada(scene);
  expect(instance.joints.size).toBe(200);
  expect(instance.joints.get("j7")!.position).toBe(10);
  expect(scanned).toBe(0);
  instance.dispose();
});

it("refuses COLLADA joint bindings repeated over one heavily instanced node", () => {
  // One node definition instanced many times keeps a single ID.
  const instances = Array.from({ length: 600 }, () => {
    const node = colladaNode("shared");
    node.transforms.push({ kind: "rotate", sid: "a", values: [0, 0, 1, 0] });
    return node;
  });
  const scene = colladaScene(instances);
  const joint = {
    id: "j",
    name: "",
    kind: "revolute" as const,
    axis: [0, 0, 1],
    min: -180,
    max: 180,
  };
  scene.kinematics = {
    joints: new Map([["j", joint]]),
    bindings: Array.from({ length: 600 }, () => ({
      joint,
      target: "shared/a",
    })),
  };
  expect(() => instantiateCollada(scene)).toThrow(RangeError);
});

function voxChain(length: number): VoxAsset {
  return {
    models: [],
    palette: new Uint8Array(1024),
    // Children are listed before their parents, the costliest linking order.
    nodes: Array.from({ length }, (_, i) => ({
      id: length - 1 - i,
      name: "",
      hidden: false,
      children: i === 0 ? [] : [length - i],
      models: [],
    })),
    roots: [0],
  } as unknown as VoxAsset;
}

it("builds a VOX node chain at the depth limit and refuses one level more", () => {
  const built = instantiateVox(voxChain(MAXIMUM_HIERARCHY_DEPTH));
  // The instance still fits under an application's own nodes.
  new Group().add(new Group().add(built.scene));
  let depth = 0;
  for (let node = built.scene; node.children.length; depth++)
    node = node.children[0] as typeof built.scene;
  expect(depth).toBe(MAXIMUM_HIERARCHY_DEPTH);
  built.dispose();
  expect(() => instantiateVox(voxChain(tooDeep))).toThrow(refusal);
});

function rhinoLayers(length: number): RhinoAsset {
  return {
    // Deepest layer first, so every parent is attached after its child.
    layers: Array.from({ length }, (_, i) => {
      const index = length - 1 - i;
      return {
        id: "layer" + index,
        parentId: index === 0 ? "" : "layer" + (index - 1),
        index,
        name: "",
        visible: true,
      };
    }),
    objects: [],
    skipped: [],
  };
}

it("builds a Rhino layer chain at the depth limit and refuses one level more", () => {
  const built = instantiateRhino(rhinoLayers(MAXIMUM_HIERARCHY_DEPTH));
  // The instance still fits under an application's own nodes.
  new Group().add(new Group().add(built.scene));
  expect(built.scene.children).toHaveLength(1);
  built.dispose();
  expect(() => instantiateRhino(rhinoLayers(tooDeep))).toThrow(refusal);
});

it("refuses a Rhino layer that is its own ancestor", () => {
  const asset: RhinoAsset = {
    layers: [
      { id: "a", parentId: "b", index: 0, name: "", visible: true },
      { id: "b", parentId: "a", index: 1, name: "", visible: true },
    ],
    objects: [],
    skipped: [],
  };
  expect(() => instantiateRhino(asset)).toThrow(
    expect.objectContaining({ code: "INVALID_SCENE_GRAPH" }),
  );
  // A long tail leading into the cycle is measured once per layer.
  const tail: RhinoAsset = {
    layers: [
      ...asset.layers,
      ...Array.from({ length: 20_000 }, (_, i) => ({
        id: "t" + i,
        parentId: i === 0 ? "a" : "t" + (i - 1),
        index: i + 2,
        name: "",
        visible: true,
      })),
    ],
    objects: [],
    skipped: [],
  };
  const started = performance.now();
  expect(() => instantiateRhino(tail)).toThrow(
    expect.objectContaining({ code: "INVALID_SCENE_GRAPH" }),
  );
  expect(performance.now() - started).toBeLessThan(2000);
});

it("counts Rhino layers and nested blocks as one hierarchy", () => {
  const half = Math.ceil(MAXIMUM_HIERARCHY_DEPTH / 2) + 1;
  const layered = rhinoLayers(half);
  const definitions = new Map<string, RhinoAsset["objects"]>();
  const block = (id: string, layerIndex: number) =>
    ({
      name: "",
      visible: true,
      layerIndex,
      color: [1, 1, 1, 1],
      primitives: [],
      instance: {
        definitionId: id,
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      },
    }) as unknown as RhinoAsset["objects"][number];
  for (let i = 0; i < half; i++)
    definitions.set("d" + i, i + 1 < half ? [block("d" + (i + 1), -1)] : []);
  // Either half alone is within the limit.
  instantiateRhino(layered).dispose();
  instantiateRhino({
    layers: [],
    objects: [block("d0", -1)],
    skipped: [],
    definitions,
  }).dispose();
  expect(() =>
    instantiateRhino({
      ...layered,
      objects: [block("d0", half - 1)],
      definitions,
    }),
  ).toThrow(refusal);
});

it("refuses Rhino block definitions nested past the depth limit", () => {
  const block = (id: string) =>
    ({
      name: "",
      visible: true,
      layerIndex: -1,
      color: [1, 1, 1, 1],
      primitives: [],
      instance: {
        definitionId: id,
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      },
    }) as unknown as RhinoAsset["objects"][number];
  const definitions = new Map<string, RhinoAsset["objects"]>();
  for (let i = 0; i < tooDeep; i++)
    definitions.set("d" + i, i + 1 < tooDeep ? [block("d" + (i + 1))] : []);
  const asset: RhinoAsset = {
    layers: [],
    objects: [block("d0")],
    skipped: [],
    definitions,
  };
  expect(() => instantiateRhino(asset)).toThrow(refusal);
});

it("refuses a 3DS fan whose faces all carry different smoothing masks", () => {
  function fan(faces: number, distinct: boolean): TdsAsset {
    const positions = new Float32Array((faces + 2) * 3);
    for (let i = 1; i < faces + 2; i++) {
      positions[i * 3] = Math.cos(i);
      positions[i * 3 + 1] = Math.sin(i);
      positions[i * 3 + 2] = 1;
    }
    const indices = new Uint16Array(faces * 3);
    const smoothingGroups = new Uint32Array(faces);
    for (let i = 0; i < faces; i++) {
      indices.set([0, i + 1, i + 2], i * 3);
      // Odd masks overlap one another, so every face joins every average.
      smoothingGroups[i] = distinct ? 2 * i + 1 : 1;
    }
    return {
      masterScale: 1,
      materials: [],
      meshes: [
        {
          name: "fan",
          mode: "triangles",
          positions,
          indices,
          smoothingGroups,
          groups: [{ start: 0, count: indices.length, material: "" }],
        },
      ],
    };
  }
  const smooth = instantiateTds(fan(20000, false));
  expect(smooth.meshes[0].geometry.normals).toHaveLength(20000 * 9);
  smooth.dispose();
  expect(() => instantiateTds(fan(20000, true))).toThrow(
    /smoothing groups exceed/,
  );
});

it("shares converted pixels among Three texture definitions that store one image the same way", () => {
  const side = 8;
  const document = {
    images: [
      {
        uuid: "image",
        url: {
          type: "Uint8Array",
          width: side,
          height: side,
          data: Array.from({ length: side * side * 4 }, (_, i) => i % 251),
        },
      },
    ],
    textures: [
      { uuid: "a", image: "image", flipY: true },
      { uuid: "b", image: "image", flipY: true },
      { uuid: "c", image: "image", flipY: false },
    ],
  };
  const resources = parseThreeTextureResources(document);
  const [a, b, c] = ["a", "b", "c"].map(
    (id) => resources.textures.get(id)!.data!,
  );
  expect(a.buffer).toBe(b.buffer);
  expect(c.buffer).not.toBe(a.buffer);
  // Flipped rows: the first output row is the last source row.
  expect(a[0]).toBe(((side - 1) * side * 4) % 251);
  expect(c[0]).toBe(0);
  resources.dispose();
});

it("reads a file's resource reference the way a URL parser does", () => {
  for (const reference of [
    "https://evil.example/x.png",
    "//evil.example/x.png",
    "/etc/passwd",
    "\\\\evil.example\\share\\x.png",
    "/\\evil.example/x.png",
    " https://evil.example/x.png",
    "\u0000//evil.example/x.png",
    "ht\ntps://evil.example/x.png",
    "\t/\t/evil.example/x.png",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "C:\\Windows\\x.png",
  ])
    expect(leavesDocument(reference), reference).toBe(true);
  for (const reference of [
    "x.png",
    "textures/x.png",
    "../shared/x.png",
    "./a b.png",
    "a/b:c.png",
    "",
  ])
    expect(leavesDocument(reference), reference).toBe(false);
});

const colladaWithImage = (uri: string) =>
  '<COLLADA><asset/><library_geometries><geometry id="g"><mesh>' +
  '<source id="p"><float_array id="a" count="9">0 0 0 1 0 0 0 1 0</float_array><technique_common><accessor source="#a" count="3" stride="3"><param name="X"/><param name="Y"/><param name="Z"/></accessor></technique_common></source>' +
  '<vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="1" material="slot"><input semantic="VERTEX" source="#v" offset="0"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries>' +
  `<library_images><image id="im"><init_from>${uri}</init_from></image></library_images>` +
  '<library_effects><effect id="fx"><profile_COMMON><technique><phong><diffuse><texture texture="im" texcoord="uv"/></diffuse></phong></technique></profile_COMMON></effect></library_effects><library_materials><material id="m"><instance_effect url="#fx"/></material></library_materials>' +
  '<library_visual_scenes><visual_scene id="s"><node><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="slot" target="#m"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';

it("hands only document-relative COLLADA image URIs to readImage unless absolute URIs are allowed", async () => {
  const requests: string[] = [];
  const images = {
    decode: () => ({ width: 1, height: 1, data: Uint8Array.of(1, 2, 3, 4) }),
    readImage: (uri: string) => {
      requests.push(uri);
      return Promise.resolve(Uint8Array.of(0));
    },
  };
  const strict = createNativeColladaLoader({ images });
  for (const uri of [
    "https://evil.example/pixel.png",
    "//evil.example/pixel.png",
    "/private/pixel.png",
    "file:///etc/passwd",
    "\\\\evil.example\\pixel.png",
  ]) {
    const refused = await strict
      .parse(colladaWithImage(uri), "https://host.example/models/a.dae")
      .catch((error: unknown) => error);
    expect(refused, uri).toBeInstanceOf(FourError);
    expect((refused as FourError).code).toBe("ASSET_LOAD_FAILED");
  }
  expect(requests).toEqual([]);
  const relative = await strict.parse(
    colladaWithImage("../textures/pixel.png"),
    "https://host.example/models/a.dae",
  );
  expect(requests).toEqual(["../textures/pixel.png"]);
  relative.dispose();
  const open = await createNativeColladaLoader({
    images: { ...images, allowAbsoluteUris: true },
  }).parse(colladaWithImage("https://cdn.example/pixel.png"), "a.dae");
  expect(requests.at(-1)).toBe("https://cdn.example/pixel.png");
  open.dispose();
});

it("guards instantiateTexturedCollada called without a loader", async () => {
  const requests: string[] = [];
  const options = {
    decode: () => ({ width: 1, height: 1, data: Uint8Array.of(1, 2, 3, 4) }),
    readImage: (uri: string) => {
      requests.push(uri);
      return Promise.resolve(Uint8Array.of(0));
    },
  };
  const scene = (uri: string) =>
    createColladaSceneLoader().parse(colladaWithImage(uri));
  for (const uri of [
    "https://evil.example/pixel.png",
    " \t//evil.example/pixel.png",
    "C:\\Users\\secret.png",
    "/etc/passwd",
  ]) {
    const refused = await instantiateTexturedCollada(scene(uri), options).catch(
      (error: unknown) => error,
    );
    expect(refused, uri).toBeInstanceOf(FourError);
    expect((refused as FourError).code).toBe("ASSET_LOAD_FAILED");
  }
  expect(requests).toEqual([]);
  (await instantiateTexturedCollada(scene("tex/pixel.png"), options)).dispose();
  (
    await instantiateTexturedCollada(scene("https://cdn.example/p.png"), {
      ...options,
      allowAbsoluteUris: true,
    })
  ).dispose();
  expect(requests).toEqual(["tex/pixel.png", "https://cdn.example/p.png"]);
});

it("hands only layer-relative USD image paths to readExternalImage unless absolute URIs are allowed", async () => {
  const stage = (file: string) =>
    createUsdLoader().load(
      new Response(`#usda 1.0
def Mesh "M" { rel material:binding=</Paint>
int[] faceVertexCounts=[3] int[] faceVertexIndices=[0,1,2] point3f[] points=[(0,0,0),(1,0,0),(0,1,0)]
texCoord2f[] primvars:st=[(0,0),(1,0),(0,1)] (interpolation="vertex") }
def Material "Paint" { token outputs:surface.connect=</Paint/S.outputs:surface>
def Shader "S" { uniform token info:id="UsdPreviewSurface" color3f inputs:diffuseColor.connect=</Paint/T.outputs:rgb> token outputs:surface }
def Shader "T" { uniform token info:id="UsdUVTexture" asset inputs:file=@${file}@ float3 outputs:rgb } }`),
      "https://host.example/stage/scene.usda",
    );
  const requests: string[] = [];
  const options = {
    decode: () => ({ width: 1, height: 1, data: Uint8Array.of(1, 2, 3, 4) }),
    readExternalImage: (path: string) => {
      requests.push(path);
      return Promise.resolve(Uint8Array.of(0));
    },
  };
  for (const file of [
    "https://evil.example/pixel.png",
    "//evil.example/pixel.png",
    "/private/pixel.png",
    "file:///etc/passwd",
  ]) {
    const refused = await instantiateTexturedUsd(
      await stage(file),
      options,
    ).catch((error: unknown) => error);
    expect(refused, file).toBeInstanceOf(FourError);
  }
  expect(requests).toEqual([]);
  const relative = await instantiateTexturedUsd(
    await stage("./textures/pixel.png"),
    options,
  );
  expect(requests).toEqual(["./textures/pixel.png"]);
  relative.dispose();
  const open = await instantiateTexturedUsd(
    await stage("https://cdn.example/pixel.png"),
    { ...options, allowAbsoluteUris: true },
  );
  expect(requests.at(-1)).toBe("https://cdn.example/pixel.png");
  open.dispose();
});
