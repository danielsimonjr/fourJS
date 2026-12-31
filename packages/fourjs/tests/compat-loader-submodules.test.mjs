import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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
