import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { liveTextureCount, textureMemoryBytes } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { KTX2Exporter } from "../src/compat/addons/exporters/KTX2Exporter.js";
import { GLTFLoader } from "../src/compat/addons/loaders/GLTFLoader.js";
import {
  DRACOLoader,
  DRACO_GLTF_CONFIG,
} from "../src/compat/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "../src/compat/addons/loaders/KTX2Loader.js";
import { PVRLoader } from "../src/compat/addons/loaders/PVRLoader.js";
import { SVGLoader } from "../src/compat/addons/loaders/SVGLoader.js";

const pvrRecording = recorded(
  new URL("../../assets/tests/pvr.test.ts", import.meta.url),
);
const memory = () => [liveTextureCount(), textureMemoryBytes()];

function makePvrFile(words, size) {
  const bytes = new Uint8Array(size);
  words.forEach((w, i) => new DataView(bytes.buffer).setUint32(4 * i, w, true));
  return bytes;
}

describe("PVRLoader compat add-on", () => {
  it.each([
    [0, 2, false, F.RGB_PVRTC_2BPPV1_Format],
    [1, 2, true, F.RGBA_PVRTC_2BPPV1_Format],
    [2, 4, false, F.RGB_PVRTC_4BPPV1_Format],
    [3, 4, true, F.RGBA_PVRTC_4BPPV1_Format],
  ])(
    "matches recorded r187 PVRLoader output for PVRTC1 code %i (v2 2D and v3 cubemap)",
    (code, bits, alpha, expectedFormat) => {
      const loader = new PVRLoader();
      const flatSize = bits === 2 ? 128 + 32 + 32 : 256 + 64 + 32;
      const cubeSize = 6 * (bits === 2 ? 256 + 64 + 32 : 512 + 128 + 32);
      const flat = makePvrFile(
        [
          52,
          16,
          32,
          2,
          bits === 2 ? 24 : 25,
          flatSize,
          bits,
          0,
          0,
          0,
          alpha ? 0xff000000 : 0,
          0x21525650,
          1,
        ],
        52 + flatSize,
      );
      const cube = makePvrFile(
        [0x03525650, 0, code, 0, 0, 0, 32, 32, 1, 1, 6, 3, 3],
        55 + cubeSize,
      );
      for (const bytes of [flat, cube]) {
        for (let i = 52; i < bytes.length; i++)
          bytes[i] = (i * 7 + Math.floor(i / 32)) & 255;
        const kind = bytes === flat ? "image" : "cubemap";
        const ref = pvrRecording(`code ${code} ${kind}`);
        const parsed = loader.parse(bytes.buffer, true);
        expect(parsed.format).toBe(expectedFormat);
        expect(parsed.width).toBe(ref.width);
        expect(parsed.height).toBe(ref.height);
        expect(parsed.isCubemap).toBe(ref.isCubemap);
        expect(parsed.mipmapCount).toBe(ref.mipmapCount);
        expect(parsed.mipmaps).toEqual(ref.mipmaps);

        const baseOnly = loader.parse(bytes.buffer, false);
        expect(baseOnly.mipmapCount).toBe(1);
        expect(baseOnly.mipmaps).toHaveLength(ref.isCubemap ? 6 : 1);
      }
    },
  );

  it("loads PVR v3 cubemap over fetch via loadAsync and rejects malformed input", async () => {
    const cubeSize = 6 * (512 + 128 + 32);
    const cube = makePvrFile(
      [0x03525650, 0, 3, 0, 1, 0, 32, 32, 1, 1, 6, 3, 0],
      52 + cubeSize,
    );
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(cube));
    try {
      const texture = await new PVRLoader().loadAsync(
        "https://example.test/sky.pvr",
      );
      expect(texture).toBeInstanceOf(F.CompressedTexture);
      expect(texture.isCubeTexture).toBe(true);
      expect(texture.mapping).toBe(F.CubeReflectionMapping);
      expect(texture.format).toBe(F.RGBA_PVRTC_4BPPV1_Format);
      expect(texture.colorSpace).toBe(F.SRGBColorSpace);
      expect(texture.image).toHaveLength(6);
      expect(texture.image[0].mipmaps).toHaveLength(3);
      texture.dispose();
    } finally {
      fetchSpy.mockRestore();
    }
    expect(() => new PVRLoader().parse(new ArrayBuffer(12))).toThrow();
  });
});

describe("DRACOLoader and GLTFLoader.setDRACOLoader", () => {
  let dracoModule;

  function dracoFixture(name) {
    return readFileSync(
      new URL(`../../assets/tests/fixtures/draco/${name}`, import.meta.url),
    );
  }

  beforeAll(async () => {
    const factory = runInNewContext(
      dracoFixture("draco_wasm_wrapper.js.txt").toString("utf8") +
        "\nDracoDecoderModule",
      { WebAssembly, Int8Array, Uint8Array, console },
    );
    dracoModule = await factory({
      wasmBinary: dracoFixture("draco_decoder.wasm"),
    });
  });

  it("exposes DRACO_GLTF_CONFIG and decodes standalone triangle mesh and point cloud", async () => {
    expect(DRACO_GLTF_CONFIG).toBeTypeOf("object");
    const loader = new DRACOLoader()
      .setDecoderPath("/draco/")
      .setWorkerLimit(2)
      .setDecoderConfig({ createModule: async () => dracoModule });
    expect(loader.preload()).toBe(loader);
    loader.debug();

    const triBytes = dracoFixture("triangle.drc");
    const triBuf = triBytes.buffer.slice(
      triBytes.byteOffset,
      triBytes.byteOffset + triBytes.byteLength,
    );
    const geometry = await loader.decodeGeometry(triBuf);
    expect(geometry).toBeInstanceOf(F.BufferGeometry);
    expect(geometry.getAttribute("position").count).toBe(3);
    expect(geometry.getAttribute("normal").count).toBe(3);
    expect(geometry.getAttribute("uv").count).toBe(3);
    expect(geometry.getAttribute("color").count).toBe(3);
    expect(geometry.getIndex().count).toBe(3);
    geometry.dispose();

    const ptsBytes = dracoFixture("points.drc");
    const ptsBuf = ptsBytes.buffer.slice(
      ptsBytes.byteOffset,
      ptsBytes.byteOffset + ptsBytes.byteLength,
    );
    const ptsGeometry = await new Promise((resolve, reject) => {
      loader.parse(ptsBuf, resolve, reject);
    });
    expect(ptsGeometry.getAttribute("position").count).toBe(3);
    expect(ptsGeometry.getIndex()).toBeNull();
    ptsGeometry.dispose();

    loader.dispose();
    await expect(loader.decodeGeometry(triBuf)).rejects.toThrow(/disposed/);
  });

  it("refuses decoding without a configured decoder module", async () => {
    const triBytes = dracoFixture("triangle.drc");
    const triBuf = triBytes.buffer.slice(
      triBytes.byteOffset,
      triBytes.byteOffset + triBytes.byteLength,
    );
    const loader = new DRACOLoader();
    await expect(loader.decodeGeometry(triBuf)).rejects.toThrow(
      /module|decoder/i,
    );
  });

  it("wires DRACOLoader into GLTFLoader.setDRACOLoader for KHR_draco_mesh_compression", async () => {
    const bytes = dracoFixture("normalized.drc");
    const doc = {
      asset: { version: "2.0" },
      extensionsUsed: ["KHR_draco_mesh_compression"],
      extensionsRequired: ["KHR_draco_mesh_compression"],
      buffers: [
        {
          byteLength: bytes.length,
          uri:
            "data:application/octet-stream;base64," +
            Buffer.from(bytes).toString("base64"),
        },
      ],
      bufferViews: [{ buffer: 0, byteLength: bytes.length }],
      accessors: [
        {
          componentType: 5126,
          count: 3,
          type: "VEC3",
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
        { componentType: 5121, normalized: true, count: 3, type: "VEC2" },
        { componentType: 5123, count: 3, type: "SCALAR" },
      ],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0, TEXCOORD_0: 1 },
              indices: 2,
              extensions: {
                KHR_draco_mesh_compression: {
                  bufferView: 0,
                  attributes: { POSITION: 0, TEXCOORD_0: 3 },
                },
              },
            },
          ],
        },
      ],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    };
    const draco = new DRACOLoader().setDecoderConfig({ module: dracoModule });
    const gltf = await new GLTFLoader()
      .setDRACOLoader(draco)
      .parseAsync(doc, "");
    try {
      const mesh = gltf.scene.children[0];
      expect(mesh).toBeInstanceOf(F.Mesh);
      expect(mesh.geometry.getAttribute("position").count).toBe(3);
      expect(mesh.geometry.getAttribute("uv").count).toBe(3);
      expect(mesh.geometry.getIndex().count).toBe(3);
    } finally {
      gltf.dispose();
      draco.dispose();
    }
  });
});

describe("KTX2Loader and GLTFLoader.setKTX2Loader", () => {
  function ktx2Fixture(name) {
    const raw = readFileSync(
      new URL(`../../assets/tests/fixtures/ktx2-raw/${name}`, import.meta.url),
    );
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  }

  it("round-trips KTX2Exporter 2D RGBA8/Float and 3D Data3DTexture without leaks", async () => {
    const before = memory();
    const exporter = new KTX2Exporter();
    const loader = new KTX2Loader()
      .setTranscoderPath("/basis/")
      .setWorkerLimit(2);
    await loader.init();

    const src2d = new F.DataTexture(
      new Uint8Array([
        255, 0, 128, 255, 10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255,
      ]),
      2,
      2,
      F.RGBAFormat,
      F.UnsignedByteType,
    );
    src2d.colorSpace = F.SRGBColorSpace;
    const bytes2d = await exporter.parse(src2d);
    const loaded2d = await loader.parse(
      bytes2d.buffer.slice(
        bytes2d.byteOffset,
        bytes2d.byteOffset + bytes2d.byteLength,
      ),
    );
    expect(loaded2d).toBeInstanceOf(F.DataTexture);
    expect(loaded2d.image.width).toBe(2);
    expect(loaded2d.image.height).toBe(2);
    expect(loaded2d.colorSpace).toBe(F.SRGBColorSpace);
    expect(Array.from(loaded2d.image.data)).toEqual(
      Array.from(src2d.image.data),
    );

    const src3d = new F.Data3DTexture(
      new Float32Array(2 * 2 * 2 * 4).fill(0.75),
      2,
      2,
      2,
    );
    src3d.type = F.FloatType;
    src3d.format = F.RGBAFormat;
    const bytes3d = await exporter.parse(src3d);
    const loaded3d = await loader.parse(
      bytes3d.buffer.slice(
        bytes3d.byteOffset,
        bytes3d.byteOffset + bytes3d.byteLength,
      ),
    );
    expect(loaded3d).toBeInstanceOf(F.Data3DTexture);
    expect(loaded3d.image.width).toBe(2);
    expect(loaded3d.image.height).toBe(2);
    expect(loaded3d.image.depth).toBe(2);
    expect(loaded3d.type).toBe(F.FloatType);
    expect(loaded3d.image.data[0]).toBeCloseTo(0.75);

    src2d.dispose();
    loaded2d.dispose();
    src3d.dispose();
    loaded3d.dispose();
    loader.dispose();
    expect(memory()).toEqual(before);
  });

  it("decodes precompressed ASTC KTX2 mip chains and detects WebGL/WebGPU support", async () => {
    const loader = new KTX2Loader();
    const fakeRenderer = {
      native: {
        capabilities: {
          compressedTextureFormats: [
            "astc-6x6-unorm",
            "astc-4x4-unorm",
            "bc7-rgba-unorm",
          ],
        },
      },
    };
    expect(loader.detectSupport(fakeRenderer)).toBe(loader);
    await expect(loader.detectSupportAsync(fakeRenderer)).resolves.toBe(loader);

    const astc = await loader.parse(ktx2Fixture("astc-6x6-mips.ktx2"));
    expect(astc).toBeInstanceOf(F.CompressedTexture);
    expect(astc.image.width).toBe(12);
    expect(astc.image.height).toBe(12);
    expect(astc.mipmaps).toHaveLength(3);
    expect(astc.format).toBe(F.RGBA_ASTC_6x6_Format);
    astc.dispose();
    loader.dispose();
  });

  it("transcodes Basis Universal KTX2 and wires KTX2Loader into GLTFLoader.setKTX2Loader", async () => {
    // Minimal valid KTX2 header with vkFormat=0 and DFD indicating BasisLZ/ETC1S.
    const ktx2 = new Uint8Array(256);
    const dv = new DataView(ktx2.buffer);
    ktx2.set(
      [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a],
      0,
    );
    dv.setUint32(12, 0, true); // vkFormat = 0 (Basis)
    dv.setUint32(16, 1, true); // typeSize = 1
    dv.setUint32(20, 4, true); // pixelWidth
    dv.setUint32(24, 4, true); // pixelHeight
    dv.setUint32(28, 0, true); // pixelDepth
    dv.setUint32(32, 0, true); // layerCount
    dv.setUint32(36, 1, true); // faceCount
    dv.setUint32(40, 1, true); // levelCount
    dv.setUint32(44, 1, true); // supercompression = BasisLZ
    // DFD at offset 104, byteLength 44 (totalSize 44, basic descriptor model=163 ETC1S, transfer=2 sRGB)
    dv.setUint32(48, 104, true);
    dv.setUint32(52, 44, true);
    // level[0]: offset 160, length 16, uncompressed 0 (BasisLZ)
    dv.setBigUint64(80, 160n, true);
    dv.setBigUint64(88, 16n, true);
    dv.setBigUint64(96, 0n, true);
    // DFD block
    dv.setUint32(104, 44, true);
    dv.setUint16(108, 0, true); // vendorId
    dv.setUint16(110, 0, true); // descriptorType = basic
    dv.setUint16(112, 2, true); // versionNumber
    dv.setUint16(114, 40, true); // descriptorBlockSize (24 + 16*1 sample)
    ktx2[116] = 163; // colorModel = ETC1S
    ktx2[117] = 1; // colorPrimaries = BT709
    ktx2[118] = 2; // transferFunction = sRGB
    ktx2[119] = 0; // flags
    ktx2[120] = 3; // texelBlockDimension0 = 4-1
    ktx2[121] = 3; // texelBlockDimension1 = 4-1
    ktx2[124] = 8; // bytesPlane0

    const bare = new KTX2Loader();
    await expect(bare.parse(ktx2.buffer)).rejects.toThrow(/transcoder/i);

    const transcoder = vi.fn((_buf, req) => {
      if (req?.supportedFormats?.includes("bc7-rgba-unorm")) {
        return {
          width: 4,
          height: 4,
          format: "bc7-rgba-unorm",
          colorSpace: "srgb",
          levels: [new Uint8Array(16).fill(0x55)],
        };
      }
      return {
        width: 4,
        height: 4,
        format: "rgba8unorm",
        colorSpace: "srgb",
        data: new Uint8Array(4 * 4 * 4).fill(200),
      };
    });
    const loader = new KTX2Loader()
      .setBasisTranscoder(transcoder)
      .setTranscoderConfig({ basisOrientation: "trust" })
      .detectSupport({
        native: {
          capabilities: { compressedTextureFormats: ["bc7-rgba-unorm"] },
        },
      });
    const compressed = await loader.parse(ktx2.buffer);
    expect(compressed).toBeInstanceOf(F.CompressedTexture);
    expect(compressed.format).toBe(F.RGBA_BPTC_Format);
    expect(compressed.colorSpace).toBe(F.SRGBColorSpace);
    compressed.dispose();

    // Wire into GLTFLoader for KHR_texture_basisu
    const gltfDoc = {
      asset: { version: "2.0" },
      extensionsUsed: ["KHR_texture_basisu"],
      extensionsRequired: ["KHR_texture_basisu"],
      buffers: [
        {
          byteLength: 36 + ktx2.byteLength,
          uri:
            "data:application/octet-stream;base64," +
            Buffer.concat([
              Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer),
              Buffer.from(ktx2),
            ]).toString("base64"),
        },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: ktx2.byteLength },
      ],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: "VEC3",
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
      ],
      images: [{ bufferView: 1, mimeType: "image/ktx2" }],
      textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }],
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    };
    const gltf = await new GLTFLoader()
      .setKTX2Loader(loader)
      .parseAsync(gltfDoc, "");
    try {
      const mat = gltf.scene.children[0].material;
      expect(mat.map).toBeInstanceOf(F.CompressedTexture);
      expect(mat.map.format).toBe(F.RGBA_BPTC_Format);
    } finally {
      gltf.dispose();
      loader.dispose();
    }
  });
});

describe("SVGLoader compat add-on", () => {
  it("parses SVG shapes, transforms, fill rules, styles and builds shapes, strokes and materials", () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <g transform="translate(10, 20)" fill="#ff0000" fill-opacity="0.5">
          <rect x="0" y="0" width="40" height="30" stroke="#00ff00" stroke-width="4" stroke-linejoin="round" stroke-linecap="square" />
        </g>
        <path fill="#0000ff" fill-rule="evenodd" d="M 0 0 L 20 0 L 20 20 L 0 20 Z M 5 5 L 15 5 L 15 15 L 5 15 Z" />
      </svg>
    `;
    const loader = new SVGLoader();
    const { paths } = loader.parse(svg);
    expect(paths).toHaveLength(2);

    expect(paths[0]).toBeInstanceOf(F.ShapePath);
    expect(paths[0].color.getHex()).toBe(0xff0000);
    expect(paths[0].userData.style.fillOpacity).toBe(0.5);
    expect(paths[0].userData.style.strokeWidth).toBe(4);
    expect(paths[0].userData.style.strokeLineJoin).toBe("round");
    expect(paths[0].userData.style.strokeLineCap).toBe("square");

    const rectShapes = SVGLoader.createShapes(paths[0]);
    expect(rectShapes).toHaveLength(1);
    const rectPts = rectShapes[0].getPoints();
    expect(Math.min(...rectPts.map((p) => p.x))).toBeCloseTo(10);
    expect(Math.max(...rectPts.map((p) => p.x))).toBeCloseTo(50);

    const donutShapes = SVGLoader.createShapes(paths[1]);
    expect(donutShapes).toHaveLength(1);
    expect(donutShapes[0].holes).toHaveLength(1);

    const fillMat = SVGLoader.createFillMaterial(paths[0].userData.style);
    expect(fillMat).toBeInstanceOf(F.MeshBasicMaterial);
    expect(fillMat.color.getHex()).toBe(0xff0000);
    expect(fillMat.opacity).toBeCloseTo(0.5);
    expect(fillMat.transparent).toBe(true);
    expect(fillMat.side).toBe(F.DoubleSide);
    expect(fillMat.depthWrite).toBe(false);
    fillMat.dispose();

    const strokeStyle = SVGLoader.getStrokeStyle(
      4,
      "#00ff00",
      "round",
      "square",
      4,
    );
    const strokeMat = SVGLoader.createStrokeMaterial(strokeStyle);
    expect(strokeMat).toBeInstanceOf(F.MeshBasicMaterial);
    expect(strokeMat.color.getHex()).toBe(0x00ff00);
    strokeMat.dispose();

    const strokeGeom = SVGLoader.pointsToStroke(
      [new F.Vector2(0, 0), new F.Vector2(10, 0), new F.Vector2(10, 10)],
      strokeStyle,
      12,
      0.001,
    );
    expect(strokeGeom).toBeInstanceOf(F.BufferGeometry);
    expect(strokeGeom.getAttribute("position").count).toBeGreaterThan(0);
    expect(strokeGeom.getAttribute("normal").count).toBe(
      strokeGeom.getAttribute("position").count,
    );
    expect(strokeGeom.getAttribute("uv").count).toBe(
      strokeGeom.getAttribute("position").count,
    );
    strokeGeom.dispose();

    const verts = [];
    const norms = [];
    const uvs = [];
    const written = SVGLoader.pointsToStrokeWithBuffers(
      [new F.Vector2(0, 0), new F.Vector2(10, 0)],
      strokeStyle,
      12,
      0.001,
      verts,
      norms,
      uvs,
      0,
    );
    expect(written).toBeGreaterThan(0);
    expect(verts.length).toBe(written * 3);
    expect(norms.length).toBe(written * 3);
    expect(uvs.length).toBe(written * 2);

    expect(
      SVGLoader.pointsToStroke([new F.Vector2(0, 0)], strokeStyle),
    ).toBeNull();
  });

  it("refuses hostile DOCTYPE/ENTITY declarations per security policy (§96)", () => {
    const hostile =
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg><rect width="10" height="10"/></svg>';
    expect(() => new SVGLoader().parse(hostile)).toThrow();
  });
});
