import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Matrix4, Object3D } from "../src/compat/three.js";
import { IFFParser } from "../src/compat/addons/loaders/lwo/IFFParser.js";
import { LWO2Parser } from "../src/compat/addons/loaders/lwo/LWO2Parser.js";
import { LWO3Parser } from "../src/compat/addons/loaders/lwo/LWO3Parser.js";
import { USDAParser } from "../src/compat/addons/loaders/usd/USDAParser.js";
import { USDCParser } from "../src/compat/addons/loaders/usd/USDCParser.js";
import {
  SpecType,
  USDComposer,
} from "../src/compat/addons/loaders/usd/USDComposer.js";
import {
  ColladaParser,
  getElementsByTagName,
  parseFloats,
  parseId,
  parseInts,
  parseStrings,
} from "../src/compat/addons/loaders/collada/ColladaParser.js";
import { ColladaComposer } from "../src/compat/addons/loaders/collada/ColladaComposer.js";

const fixtureUrl = (rel) =>
  new URL(`../../assets/tests/fixtures/${rel}`, import.meta.url);

describe("compat loaders/lwo/*", () => {
  it.each([
    ["LWO2", "lwo/boxuv.lwo"],
    ["LWO3", "lwo/demo-surfaces.lwo"],
  ])(
    "delegates decoding of a %s form to the matching block parser",
    (format, path) => {
      const buffer = Uint8Array.from(readFileSync(fixtureUrl(path))).buffer;
      const parser = new IFFParser();
      const delegate =
        format === "LWO2" ? parser.lwo2Parser : parser.lwo3Parser;
      const parseBlock = vi.spyOn(delegate, "parseBlock");
      const result = parser.parse(buffer);
      expect(parseBlock).toHaveBeenCalledExactlyOnceWith(buffer);
      expect(parseBlock.mock.results[0].value).toBe(result.asset);
      expect(result.layers[0].primitives[0].positions.length).toBeGreaterThan(
        0,
      );
    },
  );

  it.each([
    ["LWO2", "lwo/demo-surfaces.lwo", (parser) => parser.lwo2Parser],
    ["LWO3", "lwo/boxuv.lwo", (parser) => parser.lwo3Parser],
  ])(
    "rejects a form with the wrong version in the %s delegate",
    (format, path, select) => {
      const buffer = Uint8Array.from(readFileSync(fixtureUrl(path))).buffer;
      const parser = new IFFParser();
      expect(() => select(parser).parseBlock(buffer)).toThrow(
        new RangeError(`Expected a ${format} form.`),
      );
    },
  );

  it("rejects truncated and unsupported forms before publishing a result", () => {
    const parser = new IFFParser();
    const bytes = Uint8Array.from(readFileSync(fixtureUrl("lwo/boxuv.lwo")));
    expect(() => parser.parse(bytes.slice(0, 6).buffer)).toThrow(
      "Truncated LightWave record.",
    );
    bytes[11] = "9".charCodeAt(0);
    expect(() => parser.parse(bytes.buffer)).toThrow("Invalid LightWave FORM.");
    expect(parser.currentFormEnd).toBe(0);
  });

  it("IFFParser, LWO2Parser, and LWO3Parser parse real LWO2 and LWO3 binary fixtures", () => {
    const boxBytes = readFileSync(fixtureUrl("lwo/boxuv.lwo"));
    const boxBuf = boxBytes.buffer.slice(
      boxBytes.byteOffset,
      boxBytes.byteOffset + boxBytes.byteLength,
    );
    const parser = new IFFParser();
    const lwo2 = parser.parse(boxBuf);
    expect(lwo2.format).toBe("LWO2");
    expect(lwo2.layers.length).toBeGreaterThan(0);
    expect(lwo2.layers[0].primitives[0].positions.length).toBeGreaterThan(0);
    expect(lwo2.materials.boxSurface).toBeDefined();

    const demoBytes = readFileSync(fixtureUrl("lwo/demo-surfaces.lwo"));
    const demoBuf = demoBytes.buffer.slice(
      demoBytes.byteOffset,
      demoBytes.byteOffset + demoBytes.byteLength,
    );
    const lwo3 = new IFFParser().parse(demoBuf);
    expect(lwo3.format).toBe("LWO3");
    expect(lwo3.layers.length).toBeGreaterThan(0);

    const lwo2Block = new LWO2Parser(parser);
    expect(lwo2Block.parseBlock("COLR", 12)).toEqual({
      type: "COLR",
      length: 12,
      format: "LWO2",
    });

    const lwo3Block = new LWO3Parser(parser);
    expect(lwo3Block.parseBlock("SURF", 24)).toEqual({
      type: "SURF",
      length: 24,
      format: "LWO3",
    });
  });
});

describe("compat loaders/usd/*", () => {
  it("USDAParser, USDCParser, and USDComposer parse real USDA/USDC fixtures and compose meshes", () => {
    const usdaText = readFileSync(fixtureUrl("usd/quad.usda"), "utf8");
    const usdaParser = new USDAParser();
    const usdaLayer = usdaParser.parseText(usdaText);
    expect(usdaLayer.prims.size).toBeGreaterThan(0);
    const usdaFromBytes = usdaParser.parseData(
      new TextEncoder().encode(usdaText),
    );
    expect(usdaFromBytes.prims.size).toBe(usdaLayer.prims.size);
    const usdaFromBuf = usdaParser.parseData(
      new TextEncoder().encode(usdaText).buffer,
    );
    expect(usdaFromBuf.prims.size).toBe(usdaLayer.prims.size);

    const usdcBytes = new Uint8Array(readFileSync(fixtureUrl("usd/quad.usdc")));
    const usdcParser = new USDCParser();
    const usdcLayer = usdcParser.parseData(usdcBytes);
    expect(usdcLayer.prims.size).toBeGreaterThan(0);
    expect(
      usdcParser.parseData(
        usdcBytes.buffer.slice(
          usdcBytes.byteOffset,
          usdcBytes.byteOffset + usdcBytes.byteLength,
        ),
      ).prims.size,
    ).toBe(usdcLayer.prims.size);

    expect(SpecType.Prim).toBeDefined();
    expect(SpecType.Attribute).toBeDefined();

    const transformedUsda = usdaParser.parseText(`#usda 1.0
def Xform "Root" {
  matrix4d xformOp:transform = ((1,0,0,0),(0,1,0,0),(0,0,1,0),(3,4,5,1))
  def Mesh "Tri" {
    int[] faceVertexCounts = [3]
    int[] faceVertexIndices = [0, 1, 2]
    point3f[] points = [(0,0,0), (1,0,0), (0,1,0)]
  }
}`);
    const composer = new USDComposer();
    const group = composer.compose(usdaLayer);
    expect(group.isGroup).toBe(true);
    let meshCount = 0;
    group.traverse((obj) => {
      if (obj.isMesh) meshCount++;
    });
    expect(meshCount).toBeGreaterThan(0);

    const xformGroup = composer.compose(transformedUsda);
    expect(xformGroup.children[0].position.x).toBeCloseTo(3, 5);
    expect(xformGroup.children[0].children[0].isMesh).toBe(true);

    const obj = new Object3D();
    composer.applyTransform(obj, new Matrix4().makeTranslation(1, 2, 3));
    expect(obj.position.x).toBeCloseTo(1, 5);
    expect(obj.position.y).toBeCloseTo(2, 5);
    expect(obj.position.z).toBeCloseTo(3, 5);
  });
});

describe("compat loaders/collada/*", () => {
  it("ColladaParser helpers, ColladaParser, and ColladaComposer parse and compose a real COLLADA fixture", () => {
    expect(parseFloats("1.5 -2.25 3")).toEqual([1.5, -2.25, 3]);
    expect(parseInts("1 2 3")).toEqual([1, 2, 3]);
    expect(parseStrings("  a   b\tc  ")).toEqual(["a", "b", "c"]);
    expect(parseId("#mesh_0")).toBe("mesh_0");
    expect(parseId("plain")).toBe("plain");
    expect(parseFloats("")).toEqual([]);
    expect(parseInts("")).toEqual([]);
    expect(parseStrings("")).toEqual([]);

    const tree = {
      tagName: "root",
      children: [
        {
          tagName: "node",
          id: "n1",
          children: [{ tagName: "node", id: "n2", children: [] }],
        },
        { tagName: "light", id: "l1", children: [] },
      ],
    };
    expect(getElementsByTagName(tree, "node").map((n) => n.id)).toEqual([
      "n1",
      "n2",
    ]);

    const daeText = readFileSync(fixtureUrl("collada-robot-arm.dae"), "utf8");
    const parser = new ColladaParser();
    const parsed = parser.parse(daeText);
    expect(parsed.scene).toBeDefined();
    expect(parsed.scene.nodes.length).toBeGreaterThan(0);
    expect(parser.hasNode(parsed.scene.nodes[0].id)).toBe(true);
    expect(parser.generateId("node")).toContain("node");

    const composer = new ColladaComposer();
    const result = composer.compose(parsed);
    expect(result.scene.isScene).toBe(true);
    expect(result.scene.children.length).toBeGreaterThan(0);
    expect(Array.isArray(result.animations)).toBe(true);

    const meshDae = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><up_axis>Y_UP</up_axis></asset>
  <library_geometries>
    <geometry id="tri-mesh" name="Tri">
      <mesh>
        <source id="tri-pos">
          <float_array id="tri-pos-arr" count="9">0 0 0 1 0 0 0 1 0</float_array>
          <technique_common><accessor source="#tri-pos-arr" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common>
        </source>
        <source id="tri-nrm">
          <float_array id="tri-nrm-arr" count="9">0 0 1 0 0 1 0 0 1</float_array>
          <technique_common><accessor source="#tri-nrm-arr" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common>
        </source>
        <source id="tri-uv">
          <float_array id="tri-uv-arr" count="6">0 0 1 0 0 1</float_array>
          <technique_common><accessor source="#tri-uv-arr" count="3" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common>
        </source>
        <vertices id="tri-verts"><input semantic="POSITION" source="#tri-pos"/></vertices>
        <triangles count="1">
          <input semantic="VERTEX" source="#tri-verts" offset="0"/>
          <input semantic="NORMAL" source="#tri-nrm" offset="0"/>
          <input semantic="TEXCOORD" source="#tri-uv" offset="0" set="0"/>
          <p>0 1 2</p>
        </triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="Scene">
      <node id="TriNode" name="TriNode">
        <instance_geometry url="#tri-mesh"/>
      </node>
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>`;
    const parsedMesh = parser.parse(meshDae);
    const composedMesh = composer.compose(parsedMesh.scene);
    let daeMeshes = 0;
    composedMesh.scene.traverse((o) => {
      if (o.isMesh) daeMeshes++;
    });
    expect(daeMeshes).toBe(1);

    expect(composer.parseId("#arm")).toBe("arm");
    expect(composer.isEmpty({})).toBe(true);
    expect(composer.isEmpty({ a: 1 })).toBe(false);
    expect(composer.interpolate(0, 10, 0.5)).toBeCloseTo(5, 5);
  });
});

function parseCollada(libraries, nodes, asset = "") {
  return new ColladaParser().parse(`
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>${asset}</asset>
  ${libraries}
  <library_visual_scenes><visual_scene id="Scene">${nodes}</visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>`);
}

function geometryLibrary(primitive) {
  return `<library_geometries><geometry id="shape"><mesh>
  <source id="positions">
    <float_array id="positions-array" count="9">0 0 0 1 0 0 0 1 0</float_array>
    <technique_common><accessor source="#positions-array" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common>
  </source>
  <vertices id="vertices"><input semantic="POSITION" source="#positions"/></vertices>
  <${primitive} count="1" material="surface"><input semantic="VERTEX" source="#vertices" offset="0"/><p>${primitive === "lines" ? "0 1" : "0 1 2"}</p></${primitive}>
</mesh></geometry></library_geometries>`;
}

describe("loader composer regressions", () => {
  it("keeps a surface named __proto__ as an own material entry", () => {
    const bytes = new ArrayBuffer(32);
    const view = new DataView(bytes);
    const data = new Uint8Array(bytes);
    data.set(new TextEncoder().encode("FORM"), 0);
    view.setUint32(4, 24);
    data.set(new TextEncoder().encode("LWO2SURF"), 8);
    view.setUint32(16, 12);
    data.set(new TextEncoder().encode("__proto__"), 20);
    const materials = new IFFParser().parse(bytes).materials;
    expect(Object.getPrototypeOf(materials)).toBe(Object.prototype);
    expect(Object.keys(materials)).toEqual(["__proto__"]);
    expect(materials["__proto__"].color).toEqual([1, 1, 1]);
  });

  it("binds COLLADA clip tracks to their authored scene node and time range", async () => {
    const { AnimationMixer } = await import("../src/compat/animation.js");
    const parsed = parseCollada(
      "",
      '<node id="box" name="Box"><translate sid="translate">0 0 0</translate></node>',
    );
    const result = new ColladaComposer().compose({
      ...parsed.scene,
      animations: [
        {
          id: "move",
          name: "Move",
          start: 1,
          end: 3,
          tracks: [
            {
              target: "box/translate.X",
              times: new Float64Array([1, 3]),
              values: new Float32Array([0, 2]),
              width: 1,
              interpolation: ["LINEAR", "LINEAR"],
            },
          ],
        },
      ],
    });
    const clip = result.animations[0];
    expect(clip.duration).toBe(2);
    expect(clip.tracks.length).toBeGreaterThan(0);
    const mixer = new AnimationMixer(result.scene);
    mixer.clipAction(clip).play();
    mixer.update(1);
    expect(result.scene.children[0].position.x).toBeCloseTo(1);
    expect(parsed.scene.nodes[0].matrix[12]).toBeCloseTo(0);
  });

  it("submits a COLLADA lines draw with line topology", () => {
    const parsed = parseCollada(
      geometryLibrary("lines"),
      '<node id="lines"><instance_geometry url="#shape"/></node>',
    );
    const draw = new ColladaComposer().compose(parsed).scene.children[0]
      .children[0];
    expect(draw.geometry.native.mode).toBe("lines");
    expect(draw.geometry.getAttribute("position").count).toBe(2);
  });

  it("resolves the material symbol separately on each COLLADA instance", () => {
    const effects = [
      ["red", "1 0 0 1"],
      ["blue", "0 0 1 1"],
    ]
      .map(
        ([id, rgb]) =>
          `<effect id="${id}-effect"><profile_COMMON><technique sid="main"><lambert><diffuse><color>${rgb}</color></diffuse></lambert></technique></profile_COMMON></effect>`,
      )
      .join("");
    const materials = ["red", "blue"]
      .map(
        (id) =>
          `<material id="${id}"><instance_effect url="#${id}-effect"/></material>`,
      )
      .join("");
    const nodes = ["red", "blue"]
      .map(
        (id) =>
          `<node id="${id}"><instance_geometry url="#shape"><bind_material><technique_common><instance_material symbol="surface" target="#${id}"/></technique_common></bind_material></instance_geometry></node>`,
      )
      .join("");
    const parsed = parseCollada(
      geometryLibrary("triangles") +
        "<library_effects>" +
        effects +
        "</library_effects><library_materials>" +
        materials +
        "</library_materials>",
      nodes,
    );
    const scene = new ColladaComposer().compose(parsed).scene;
    const [red, blue] = scene.children.map(
      (node) => node.children[0].material.color,
    );
    expect([red.r, red.g, red.b]).toEqual([1, 0, 0]);
    expect([blue.r, blue.g, blue.b]).toEqual([0, 0, 1]);
  });

  it("maps COLLADA Z-up centimetres to Y-up metres", () => {
    const parsed = parseCollada(
      "",
      '<node id="box"><translate>0 0 100</translate></node>',
      '<unit meter="0.01"/><up_axis>Z_UP</up_axis>',
    );
    const scene = new ColladaComposer().compose(parsed).scene;
    scene.updateMatrixWorld(true);
    const position = scene.children[0].matrixWorld.elements;
    expect(position[13]).toBeCloseTo(1);
    expect(position[14]).toBeCloseTo(0);
  });

  it("creates a COLLADA node's authored camera and light instances", () => {
    const xml = readFileSync(
      new URL("./fixtures/collada/cameras-lights.dae", import.meta.url),
      "utf8",
    );
    const result = new ColladaComposer().compose(
      new ColladaParser().parse(xml),
    );
    const cameras = [];
    const lights = [];
    result.scene.traverse((node) => {
      if (node.isCamera) cameras.push(node);
      if (node.isLight) lights.push(node);
    });
    expect(cameras.length).toBeGreaterThan(0);
    expect(lights.length).toBeGreaterThan(0);
    expect(cameras[0].name).not.toBe("");
  });

  it("accepts array-like descendant collections", () => {
    const node = { nodeName: "node" };
    expect(
      getElementsByTagName({ children: { 0: node, length: 1 } }, "node"),
    ).toEqual([node]);
  });

  it("composes USD transform ops in their authored order", () => {
    const layer = new USDAParser().parseText(`#usda 1.0
def Xform "Moved" {
  double3 xformOp:translate = (3, 0, 0)
  uniform token[] xformOpOrder = ["xformOp:translate"]
}`);
    const moved = new USDComposer().compose(layer).children[0];
    expect(moved.position.x).toBe(3);
  });

  it("skips authored USD hole faces without losing later faces", () => {
    const layer = new USDAParser().parseText(`#usda 1.0
def Mesh "Holes" {
  int[] faceVertexCounts = [3, 3]
  int[] faceVertexIndices = [0, 1, 2, 1, 3, 2]
  int[] holeIndices = [0]
  point3f[] points = [(0,0,0), (1,0,0), (0,1,0), (1,1,0)]
}`);
    const mesh = new USDComposer().compose(layer).children[0];
    expect(
      mesh.geometry.index?.count ??
        mesh.geometry.getAttribute("position").count,
    ).toBe(3);
  });

  it("rejects USD indices outside the point buffer", () => {
    const layer = new USDAParser().parseText(`#usda 1.0
def Mesh "Invalid" {
  int[] faceVertexCounts = [3]
  int[] faceVertexIndices = [0, 1, 99]
  point3f[] points = [(0,0,0), (1,0,0), (0,1,0)]
}`);
    expect(() => new USDComposer().compose(layer)).toThrow(/topology|index/i);
  });
});
