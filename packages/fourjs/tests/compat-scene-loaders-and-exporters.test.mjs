import { describe, expect, it } from "vitest";
import { writeModelArchive } from "@fourjs/assets";
import {
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  Scene,
  Vector3,
} from "../src/compat/three.js";
import * as CurveExtras from "../src/compat/addons/curves/CurveExtras.js";
import { USDZExporter } from "../src/compat/addons/exporters/USDZExporter.js";
import { FBXLoader } from "../src/compat/addons/loaders/FBXLoader.js";
import { ColladaLoader } from "../src/compat/addons/loaders/ColladaLoader.js";
import { KMZLoader } from "../src/compat/addons/loaders/KMZLoader.js";
import { USDLoader } from "../src/compat/addons/loaders/USDLoader.js";
import { USDZLoader } from "../src/compat/addons/loaders/USDZLoader.js";
import { ThreeMFLoader } from "../src/compat/addons/loaders/3MFLoader.js";
import { AMFLoader } from "../src/compat/addons/loaders/AMFLoader.js";
import { TDSLoader } from "../src/compat/addons/loaders/TDSLoader.js";
import { VRMLLoader } from "../src/compat/addons/loaders/VRMLLoader.js";

function findMeshes(root) {
  const meshes = [];
  root.traverse((obj) => {
    if (obj.isMesh) meshes.push(obj);
  });
  return meshes;
}

function makeMinimal3ds() {
  // Build chunks bottom-up: 0x4110 (3 vertices), 0x4120 (1 face)
  const verts = new ArrayBuffer(6 + 2 + 3 * 12);
  const vv = new DataView(verts);
  vv.setUint16(0, 0x4110, true);
  vv.setUint32(2, verts.byteLength, true);
  vv.setUint16(6, 3, true);
  const pts = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  pts.forEach((v, i) => vv.setFloat32(8 + i * 4, v, true));

  const faces = new ArrayBuffer(6 + 2 + 8);
  const fv = new DataView(faces);
  fv.setUint16(0, 0x4120, true);
  fv.setUint32(2, faces.byteLength, true);
  fv.setUint16(6, 1, true);
  fv.setUint16(8, 0, true);
  fv.setUint16(10, 1, true);
  fv.setUint16(12, 2, true);
  fv.setUint16(14, 0, true);

  const meshChunkLen = 6 + verts.byteLength + faces.byteLength;
  const objName = new TextEncoder().encode("Tri\0");
  const objChunkLen = 6 + objName.length + meshChunkLen;
  const editChunkLen = 6 + objChunkLen;
  const mainChunkLen = 6 + editChunkLen;

  const out = new Uint8Array(mainChunkLen);
  const dv = new DataView(out.buffer);
  let off = 0;
  dv.setUint16(off, 0x4d4d, true);
  dv.setUint32(off + 2, mainChunkLen, true);
  off += 6;
  dv.setUint16(off, 0x3d3d, true);
  dv.setUint32(off + 2, editChunkLen, true);
  off += 6;
  dv.setUint16(off, 0x4000, true);
  dv.setUint32(off + 2, objChunkLen, true);
  off += 6;
  out.set(objName, off);
  off += objName.length;
  dv.setUint16(off, 0x4100, true);
  dv.setUint32(off + 2, meshChunkLen, true);
  off += 6;
  out.set(new Uint8Array(verts), off);
  off += verts.byteLength;
  out.set(new Uint8Array(faces), off);
  return out.buffer;
}

const MINIMAL_COLLADA = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><up_axis>Y_UP</up_axis></asset>
  <library_geometries>
    <geometry id="tri-mesh" name="Tri">
      <mesh>
        <source id="pos">
          <float_array id="pos-arr" count="9">0 0 0 1 0 0 0 1 0</float_array>
          <technique_common><accessor source="#pos-arr" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common>
        </source>
        <vertices id="verts"><input semantic="POSITION" source="#pos"/></vertices>
        <triangles count="1"><input semantic="VERTEX" source="#verts" offset="0"/><p>0 1 2</p></triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene">
      <node id="TriNode" name="TriNode"><instance_geometry url="#tri-mesh"/></node>
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>`;

const MINIMAL_AMF = `<?xml version="1.0" encoding="utf-8"?>
<amf unit="meter">
  <object id="0">
    <mesh>
      <vertices>
        <vertex><coordinates><x>0</x><y>0</y><z>0</z></coordinates></vertex>
        <vertex><coordinates><x>1</x><y>0</y><z>0</z></coordinates></vertex>
        <vertex><coordinates><x>0</x><y>1</y><z>0</z></coordinates></vertex>
      </vertices>
      <volume><triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle></volume>
    </mesh>
  </object>
</amf>`;

const MINIMAL_3MF_MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">
      <mesh>
        <vertices>
          <vertex x="0" y="0" z="0"/>
          <vertex x="1" y="0" z="0"/>
          <vertex x="0" y="1" z="0"/>
        </vertices>
        <triangles><triangle v1="0" v2="1" v3="2"/></triangles>
      </mesh>
    </object>
  </resources>
  <build><item objectid="1"/></build>
</model>`;

const MINIMAL_VRML = `#VRML V2.0 utf8
Shape {
  geometry IndexedFaceSet {
    coord Coordinate { point [ 0 0 0, 1 0 0, 0 1 0 ] }
    coordIndex [ 0, 1, 2, -1 ]
  }
}`;

const MINIMAL_USDA = `#usda 1.0
(
  upAxis = "Y"
)
def Mesh "Tri"
{
  int[] faceVertexCounts = [3]
  int[] faceVertexIndices = [0, 1, 2]
  point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]
}`;

const MINIMAL_FBX = `; FBX 7.4.0 project file
FBXHeaderExtension:  {
  FBXVersion: 7400
}
Objects:  {
  Geometry: 100, "Geometry::Tri", "Mesh" {
    Vertices: *9 { a: 0,0,0,1,0,0,0,1,0 }
    PolygonVertexIndex: *3 { a: 0,1,-3 }
  }
  Model: 200, "Model::TriNode", "Mesh" {
    Version: 232
  }
}
Connections:  {
  C: "OO",100,200
  C: "OO",200,0
}`;

describe("CurveExtras add-on (14 curves)", () => {
  it("evaluates all 14 r187 curves with finite points and positive arc lengths", () => {
    const ctors = [
      CurveExtras.GrannyKnot,
      CurveExtras.HeartCurve,
      CurveExtras.VivianiCurve,
      CurveExtras.KnotCurve,
      CurveExtras.HelixCurve,
      CurveExtras.TrefoilKnot,
      CurveExtras.TorusKnot,
      CurveExtras.CinquefoilKnot,
      CurveExtras.TrefoilPolynomialKnot,
      CurveExtras.FigureEightPolynomialKnot,
      CurveExtras.DecoratedTorusKnot4a,
      CurveExtras.DecoratedTorusKnot4b,
      CurveExtras.DecoratedTorusKnot5a,
      CurveExtras.DecoratedTorusKnot5c,
    ];
    for (const Ctor of ctors) {
      expect(typeof Ctor).toBe("function");
      const curve = new Ctor();
      expect(curve.isCurve).toBe(true);
      const p0 = curve.getPoint(0, new Vector3());
      const pHalf = curve.getPoint(0.5, new Vector3());
      expect(Number.isFinite(p0.x + p0.y + p0.z)).toBe(true);
      expect(Number.isFinite(pHalf.x + pHalf.y + pHalf.z)).toBe(true);
      expect(curve.getLength()).toBeGreaterThan(0);
      const copy = curve.clone();
      expect(copy).toBeInstanceOf(Ctor);
    }
    const helix = new CurveExtras.HelixCurve();
    const h0 = helix.getPoint(0, new Vector3());
    expect(h0.x).toBeCloseTo(30, 5);
    expect(h0.y).toBeCloseTo(-10, 5);
    expect(h0.z).toBeCloseTo(0, 5);
  });
});

describe("USDZExporter, USDLoader, and USDZLoader", () => {
  it("exports a compat scene to USDZ and round-trips through USDZLoader and USDLoader", async () => {
    const scene = new Scene();
    const geom = new BoxGeometry(1, 2, 3);
    const mat = new MeshStandardMaterial({ color: 0xcc4422, roughness: 0.4 });
    const mesh = new Mesh(geom, mat);
    mesh.name = "Crate";
    scene.add(mesh);

    const exporter = new USDZExporter();
    const bytes = await exporter.parseAsync(scene);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.byteLength).toBeGreaterThan(64);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const usdzGroup = await new USDZLoader().parseAsync(bytes.buffer);
    expect(findMeshes(usdzGroup).length).toBeGreaterThanOrEqual(1);

    const usdaGroup = await new USDLoader().parseAsync(MINIMAL_USDA);
    const usdaMeshes = findMeshes(usdaGroup);
    expect(usdaMeshes).toHaveLength(1);
    expect(usdaMeshes[0].geometry.getAttribute("position").count).toBe(3);

    geom.dispose();
    mat.dispose();
    mesh.dispose();
  });
});

describe("Scene format compat loaders (FBX, Collada, KMZ, 3MF, AMF, TDS, VRML)", () => {
  it("loads FBX, Collada, KMZ, 3MF, AMF, TDS, and VRML into compat Groups", async () => {
    const fbxGroup = await new FBXLoader().parseAsync(MINIMAL_FBX);
    expect(findMeshes(fbxGroup).length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(fbxGroup.animations)).toBe(true);

    const collada = await new ColladaLoader().parseAsync(MINIMAL_COLLADA);
    expect(findMeshes(collada.scene)).toHaveLength(1);

    const kmzBytes = writeModelArchive([
      { name: "model.dae", data: new TextEncoder().encode(MINIMAL_COLLADA) },
    ]);
    const kmz = await new KMZLoader().parseAsync(kmzBytes.buffer);
    expect(findMeshes(kmz.scene)).toHaveLength(1);

    const amfGroup = await new AMFLoader().parseAsync(MINIMAL_AMF);
    expect(findMeshes(amfGroup)).toHaveLength(1);

    const threeMfRels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;
    const threeMfBytes = writeModelArchive([
      {
        name: "_rels/.rels",
        data: new TextEncoder().encode(threeMfRels),
      },
      {
        name: "3D/3dmodel.model",
        data: new TextEncoder().encode(MINIMAL_3MF_MODEL),
      },
    ]);
    const threeMfGroup = await new ThreeMFLoader().parseAsync(
      threeMfBytes.buffer,
    );
    expect(findMeshes(threeMfGroup)).toHaveLength(1);

    const vrmlGroup = new VRMLLoader().parse(MINIMAL_VRML);
    expect(findMeshes(vrmlGroup)).toHaveLength(1);

    const tdsGroup = new TDSLoader().parse(makeMinimal3ds());
    expect(findMeshes(tdsGroup)).toHaveLength(1);
  });
});
