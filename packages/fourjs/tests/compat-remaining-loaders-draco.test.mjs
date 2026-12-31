import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeFloat16 } from "@fourjs/core";
import { probeJpeg } from "@fourjs/assets";
import {
  BoxGeometry,
  FloatType,
  HalfFloatType,
  Mesh,
  MeshStandardMaterial,
} from "../src/compat/three.js";
import { DRACOExporter } from "../src/compat/addons/exporters/DRACOExporter.js";
import { DRACOLoader } from "../src/compat/addons/loaders/DRACOLoader.js";
import { Rhino3dmLoader } from "../src/compat/addons/loaders/3DMLoader.js";
import { LDrawLoader } from "../src/compat/addons/loaders/LDrawLoader.js";
import { LWOLoader } from "../src/compat/addons/loaders/LWOLoader.js";
import { MaterialXLoader } from "../src/compat/addons/loaders/MaterialXLoader.js";
import { NRRDLoader } from "../src/compat/addons/loaders/NRRDLoader.js";
import { UltraHDRLoader } from "../src/compat/addons/loaders/UltraHDRLoader.js";
import { JXLLoader } from "../src/compat/addons/loaders/JXLLoader.js";
import { SPLATLoader } from "../src/compat/addons/loaders/SPLATLoader.js";
import { KSPLATLoader } from "../src/compat/addons/loaders/KSPLATLoader.js";
import { SPZLoader } from "../src/compat/addons/loaders/SPZLoader.js";
import { GaussianSplatPLYLoader } from "../src/compat/addons/loaders/GaussianSplatPLYLoader.js";
import { rhinoFixture } from "../../assets/tests/rhino-fixture.ts";

const assetFixture = (rel) =>
  new Uint8Array(
    readFileSync(
      new URL("../../assets/tests/fixtures/" + rel, import.meta.url),
    ),
  );

describe("compat DRACOExporter and remaining native-backed loaders", () => {
  it("exports and round-trips Draco geometry through DRACOExporter and DRACOLoader", async () => {
    const draco3d = await import("draco3d");
    const encoderModule = await draco3d.default.createEncoderModule({});
    const decoderModule = await draco3d.default.createDecoderModule({});
    const mesh = new Mesh(new BoxGeometry(1, 2, 3), new MeshStandardMaterial());
    const exporter = new DRACOExporter(encoderModule);
    const encoded = exporter.parse(mesh, {
      encodeSpeed: 5,
      decodeSpeed: 5,
      quantization: [14, 10, 12, 8, 10],
    });
    expect(encoded).toBeInstanceOf(Int8Array);
    expect(encoded.byteLength).toBeGreaterThan(16);

    const encodedAsync = await exporter.parseAsync(mesh);
    expect(encodedAsync).toBeInstanceOf(Int8Array);
    expect(encodedAsync.byteLength).toBeGreaterThan(16);

    const loader = new DRACOLoader().setDecoderConfig({
      module: decoderModule,
    });
    const decoded = await loader.decodeGeometry(
      encoded.buffer.slice(
        encoded.byteOffset,
        encoded.byteOffset + encoded.byteLength,
      ),
    );
    expect(decoded.getAttribute("position").count).toBeGreaterThanOrEqual(8);
    expect(decoded.getIndex()).not.toBeNull();
    decoded.dispose();
    loader.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("loads OpenNURBS .3dm scenes via Rhino3dmLoader", async () => {
    const bytes = rhinoFixture("cached");
    const loader = new Rhino3dmLoader()
      .setLibraryPath("/rhino/")
      .setWorkerLimit(2)
      .setSubdivisionLevel(1);
    loader.debug();
    const group = await loader.parseAsync(bytes);
    const names = [];
    group.traverse((obj) => {
      if (obj.name) names.push(obj.name);
    });
    expect(names).toContain("Design");
    expect(names).toContain("Quad");
    expect(names).toContain("Cloud");
    expect(names).toContain("Curve");

    const viaDecode = await loader.decodeObjects(bytes);
    expect(viaDecode.children.length).toBeGreaterThan(0);

    const viaCallback = await new Promise((resolve, reject) =>
      loader.parse(bytes, resolve, reject),
    );
    expect(viaCallback.children.length).toBeGreaterThan(0);
    loader.dispose();
  });

  it("loads embedded MPD/LDR models and color metadata via LDrawLoader", async () => {
    const mpd = [
      "0 FILE root.ldr",
      "0 Assembly",
      "0 STEP",
      "1 71 0 0 0 1 0 0 0 1 0 0 0 1 PART.dat",
      "0 FILE part.dat",
      "0 !LDRAW_ORG Part",
      "0 BFC CERTIFY CCW",
      "4 16 0 0 0 1 0 0 1 1 0 0 1 0",
      "2 24 0 0 0 1 0 0",
    ].join("\n");
    const loader = new LDrawLoader()
      .setPartsLibraryPath("/ldraw/")
      .setFileMap({ "PART.dat": "part.dat" });
    const customMat = loader.parseColorMetaDirective(
      "0 !COLOUR Custom CODE 71 VALUE #FF0000 EDGE #0000FF ALPHA 255",
    );
    expect(customMat).not.toBeNull();
    expect(loader.getMaterial("71")).toBeDefined();
    expect(loader.getMainMaterial()).toBeDefined();
    expect(loader.getMainEdgeMaterial()).toBeDefined();

    const group = await loader.parseAsync(mpd);
    let meshCount = 0;
    group.traverse((obj) => {
      if (obj.isMesh) meshCount++;
    });
    expect(meshCount).toBeGreaterThanOrEqual(1);
    loader.computeBuildingSteps(group);
    expect(typeof group.userData.numBuildingSteps).toBe("number");
    loader.clearMaterials();
    expect(loader.materials).toHaveLength(0);
    loader.addDefaultMaterials();
    expect(loader.materials.length).toBeGreaterThan(0);
  });

  it("loads LightWave LWO3 fixtures via LWOLoader", async () => {
    const bytes = assetFixture("lwo/boxuv.lwo");
    const loader = new LWOLoader();
    const result = await loader.parse(bytes.buffer, "", "boxuv");
    expect(result.meshes.length).toBeGreaterThanOrEqual(1);
    expect(result.materials.length).toBeGreaterThanOrEqual(1);
    expect(result.meshes[0].geometry.getAttribute("uv")).toBeDefined();
  });

  it("loads MaterialX surfaces via MaterialXLoader", async () => {
    const xml = `<materialx version="1.39">
      <surfacematerial name="paint"><input name="surfaceshader" nodename="lacquer"/></surfacematerial>
      <standard_surface name="lacquer">
        <input name="base_color" value="0.2, 0.4, 0.6"/>
        <input name="specular_roughness" value="0.25"/>
        <input name="metalness" value="0.5"/>
        <input name="coat" value="0.75"/>
      </standard_surface>
    </materialx>`;
    const loader = new MaterialXLoader();
    const result = await loader.parse(xml);
    expect(result.materials.paint).toBeDefined();
    expect(result.materials.paint.roughness).toBeCloseTo(0.25, 4);
    expect(result.materials.paint.metalness).toBeCloseTo(0.5, 4);
    expect(result.materials.paint.clearcoat).toBeCloseTo(0.75, 4);

    const fromBuf = await loader.parseBuffer(
      new TextEncoder().encode(xml).buffer,
    );
    expect(fromBuf.materials.paint).toBeDefined();
    loader.dispose();
  });

  it("loads NRRD scalar volumes and extracts slices via NRRDLoader", async () => {
    const nrrd = [
      "NRRD0005",
      "type: short",
      "dimension: 3",
      "sizes: 2 2 2",
      "space: scanner-xyz",
      "space origin: (4,-2,1)",
      "space directions: (0,2,0) (-3,0,0) (0,0,4)",
      "encoding: text",
      "",
      "0 1 2 3 4 5 6 7",
    ].join("\n");
    const loader = new NRRDLoader().setSegmentation(false);
    const vol = await loader.parse(new TextEncoder().encode(nrrd).buffer);
    expect([vol.xLength, vol.yLength, vol.zLength]).toEqual([2, 2, 2]);
    expect(vol.min).toBe(0);
    expect(vol.max).toBe(7);
    const slice = vol.extractSlice("z", 1);
    expect(slice.iLength).toBe(2);
    expect(slice.jLength).toBe(2);
    expect(Array.from(slice.data)).toEqual([4, 5, 6, 7]);
  });

  it("decodes Ultra HDR gain-map JPEGs via UltraHDRLoader and JPEG XL via JXLLoader", async () => {
    const uhdrBytes = assetFixture("ultrahdr/patches.jpg");
    const jpegDecode = (buf) => {
      const size = probeJpeg(buf);
      return {
        ...size,
        data: assetFixture(
          size.width === 32 ? "ultrahdr/base.rgba" : "ultrahdr/gain.rgba",
        ),
      };
    };
    const uhdr = new UltraHDRLoader()
      .setDataType(FloatType)
      .setJpegDecoder(jpegDecode);
    const uhdrInfo = await uhdr.parse(uhdrBytes.buffer);
    expect(uhdrInfo.width).toBe(32);
    expect(uhdrInfo.height).toBe(16);
    expect(uhdrInfo.data).toBeInstanceOf(Float32Array);
    expect(uhdrInfo.type).toBe(FloatType);

    const uhdrHalf = new UltraHDRLoader()
      .setDataType(HalfFloatType)
      .setJpegDecoder(jpegDecode);
    const uhdrHalfInfo = await uhdrHalf.parse(uhdrBytes.buffer);
    expect(uhdrHalfInfo.data).toBeInstanceOf(Uint16Array);

    const jxlBytes = assetFixture("jxl/linear-rgba.jxl");
    const jxl = new JXLLoader();
    const jxlTex = await jxl.parseAsync(jxlBytes.buffer);
    expect(jxlTex.image.width).toBe(2);
    expect(jxlTex.image.height).toBe(2);
    expect(Array.from(jxlTex.image.data, decodeFloat16)).toEqual([
      0.125, 0.5, 2, 1, 1, 0.75, 0.375, 1, 4, 0.25, 0.5, 1, 0.5, 2, 1, 0.5,
    ]);
    jxlTex.dispose();
  });

  it("loads SPLAT, KSPLAT (matching r187 recorded attributes), SPZ, and GaussianSplatPLY", async () => {
    // 1. SPLAT (32-byte record)
    const splatBuf = new ArrayBuffer(32);
    const sv = new DataView(splatBuf);
    sv.setFloat32(0, 1, true);
    sv.setFloat32(4, 2, true);
    sv.setFloat32(8, 3, true);
    sv.setFloat32(12, 0.5, true);
    sv.setFloat32(16, 0.5, true);
    sv.setFloat32(20, 0.5, true);
    new Uint8Array(splatBuf, 24, 8).set([
      255, 128, 64, 200, 255, 128, 128, 128,
    ]);
    const splatGeom = await new SPLATLoader().parse(splatBuf);
    expect(Array.from(splatGeom.getAttribute("position").array)).toEqual([
      1, 2, 3,
    ]);
    expect(splatGeom.getAttribute("covA").itemSize).toBe(3);
    expect(splatGeom.getAttribute("covB").itemSize).toBe(3);
    expect(splatGeom.userData.covariance.length).toBe(6);
    expect(Array.from(splatGeom.getAttribute("color").array)).toEqual([
      255, 128, 64, 200,
    ]);
    splatGeom.dispose();

    // 2. KSPLAT against recorded r187 level-0 reference
    const ksplatBytes = assetFixture("ksplat/level-0.ksplat");
    const ksplatRef = JSON.parse(
      readFileSync(
        new URL(
          "../../assets/tests/fixtures/ksplat/level-0.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const ksplatGeom = await new KSPLATLoader().parse(ksplatBytes.buffer);
    expect(
      Array.from(ksplatGeom.getAttribute("position").array, (v) => v + 0),
    ).toEqual(ksplatRef.position);
    expect(Array.from(ksplatGeom.userData.covariance)).toEqual(
      ksplatRef.covariance,
    );
    expect(Array.from(ksplatGeom.getAttribute("color").array)).toEqual(
      ksplatRef.color,
    );
    expect(ksplatGeom.userData.sphericalHarmonics1).toBeInstanceOf(Uint8Array);
    expect(ksplatGeom.userData.sphericalHarmonics2).toBeInstanceOf(Uint8Array);
    ksplatGeom.dispose();

    // 3. SPZ (v2 gzipped)
    const header = new Uint8Array(16);
    const hv = new DataView(header.buffer);
    hv.setUint32(0, 0x5053474e, true);
    hv.setUint32(4, 2, true);
    hv.setUint32(8, 1, true);
    header[12] = 1;
    header[13] = 4;
    const rawSpz = new Uint8Array([
      ...header,
      240,
      255,
      255,
      32,
      0,
      0,
      48,
      0,
      0,
      240,
      0,
      128,
      255,
      160,
      160,
      160,
      128,
      128,
      128,
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
      9,
    ]);
    const gzSpz = await new Response(
      new Blob([rawSpz]).stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer();
    const spzLoader = new SPZLoader();
    const spzGeom = await spzLoader.parse(gzSpz);
    expect(Array.from(spzGeom.getAttribute("position").array)).toEqual([
      -1, 2, 3,
    ]);
    expect(spzGeom.getAttribute("color").array[3]).toBe(240);
    const spzRawGeom = await spzLoader.parseRawSPZ(rawSpz.buffer);
    expect(Array.from(spzRawGeom.getAttribute("position").array)).toEqual([
      -1, 2, 3,
    ]);
    spzGeom.dispose();
    spzRawGeom.dispose();

    // 4. GaussianSplatPLY (minimal binary_little_endian 1-splat PLY)
    const plyHeader = [
      "ply",
      "format binary_little_endian 1.0",
      "element vertex 1",
      "property float x",
      "property float y",
      "property float z",
      "property float f_dc_0",
      "property float f_dc_1",
      "property float f_dc_2",
      "property float opacity",
      "property float scale_0",
      "property float scale_1",
      "property float scale_2",
      "property float rot_0",
      "property float rot_1",
      "property float rot_2",
      "property float rot_3",
      "end_header\n",
    ].join("\n");
    const hdrBytes = new TextEncoder().encode(plyHeader);
    const body = new Float32Array([4, 5, 6, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
    const plyBytes = new Uint8Array(hdrBytes.length + body.byteLength);
    plyBytes.set(hdrBytes, 0);
    plyBytes.set(new Uint8Array(body.buffer), hdrBytes.length);
    const plyGeom = await new GaussianSplatPLYLoader().parse(plyBytes.buffer);
    expect(Array.from(plyGeom.getAttribute("position").array)).toEqual([
      4, 5, 6,
    ]);
    plyGeom.dispose();
  });
});
