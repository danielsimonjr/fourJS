import { createJxlLoader } from "../src/jxl.js";
import { expect, it, vi } from "vitest";
import rhino3dm from "rhino3dm";
import {
  AssetManager,
  createGltfLoader,
  type FetchResponse,
  create3dlLutLoader,
  createAmfLoader,
  createBvhLoader,
  createColladaMeshLoader,
  createColladaSceneLoader,
  createCubeLutLoader,
  createExrLoader,
  createFbxLoader,
  createGaussianSplatPlyLoader,
  createGcodeLoader,
  createIesLoader,
  createKmzLoader,
  createKsplatLoader,
  createLdrawLoader,
  createLwoLoader,
  createMaterialXLoader,
  createMd2Loader,
  createMddLoader,
  createMtlLoader,
  createNrrdLoader,
  createObjLoader,
  createPcdLoader,
  createPdbLoader,
  createPlyLoader,
  createPvrLoader,
  createRgbeLoader,
  createRhinoLoader,
  createSplatLoader,
  createSpzLoader,
  createStlLoader,
  createTdsLoader,
  createThreeMfLoader,
  createUltraHdrLoader,
  createUsdLoader,
  createVoxLoader,
  createVrmlLoader,
  createVtkLoader,
  createXyzLoader,
} from "../src/index.js";

const limit = { maximumBytes: 3 };
const loaders = [
  create3dlLutLoader(limit),
  createAmfLoader(limit),
  createBvhLoader(limit),
  createColladaMeshLoader(limit),
  createColladaSceneLoader(limit),
  createCubeLutLoader(limit),
  createExrLoader(limit),
  createFbxLoader(limit),
  createGaussianSplatPlyLoader(limit),
  createGcodeLoader(limit),
  createIesLoader(limit),
  createJxlLoader(limit),
  createKmzLoader(limit),
  createKsplatLoader(limit),
  createLdrawLoader(limit),
  createLwoLoader(limit),
  createMaterialXLoader(limit),
  createMd2Loader(limit),
  createMddLoader(limit),
  createMtlLoader(limit),
  createNrrdLoader(limit),
  createObjLoader(limit),
  createPcdLoader(limit),
  createPdbLoader(limit),
  createPlyLoader(limit),
  createPvrLoader(limit),
  createRgbeLoader(limit),
  createRhinoLoader(await rhino3dm(), limit),
  createSplatLoader(limit),
  createSpzLoader(limit),
  createStlLoader(limit),
  createTdsLoader(limit),
  createThreeMfLoader(limit),
  createUltraHdrLoader({ ...limit, decodeJpeg: vi.fn() }),
  createUsdLoader(limit),
  createVoxLoader(limit),
  createVrmlLoader(limit),
  createVtkLoader(limit),
  createXyzLoader(limit),
];

function response(chunks: Uint8Array[]) {
  let index = 0;
  const read = vi.fn(() =>
    Promise.resolve(
      index < chunks.length
        ? { done: false, value: chunks[index++] }
        : { done: true },
    ),
  );
  const cancel = vi.fn(),
    releaseLock = vi.fn();
  const wrapped: FetchResponse = {
    ok: true,
    status: 200,
    body: { getReader: () => ({ read, cancel, releaseLock }) },
    arrayBuffer: () => Promise.reject(new Error("unbounded read")),
    text: () => Promise.resolve(""),
    json: () => Promise.resolve(null),
  };
  return { wrapped, read, cancel, releaseLock };
}

it.each(loaders.map((loader) => [loader.name, loader] as const))(
  "%s preserves the one-shot size refusal and stops the stream immediately",
  async (_, loader) => {
    const source = response([
      new Uint8Array(2),
      new Uint8Array(2),
      new Uint8Array(1),
    ]);
    const oneShot = {
      ...source.wrapped,
      body: null,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)),
    };
    const getError = async (r: FetchResponse): Promise<unknown> => {
      try {
        await loader.load(r, "file");
      } catch (error) {
        return error;
      }
      throw new Error("loader accepted an oversized response");
    };
    const expected = await getError(oneShot);
    expect(await getError(source.wrapped)).toEqual(expected);
    expect(source.read).toHaveBeenCalledTimes(2);
    expect(source.cancel).toHaveBeenCalledOnce();
    expect(source.releaseLock).toHaveBeenCalledOnce();
  },
);

it("bounds external glTF resources while retaining per-URI diagnostics", async () => {
  const source = response([new Uint8Array(2), new Uint8Array(2)]);
  const loader = createGltfLoader({
    ...limit,
    fetch: () => Promise.resolve(source.wrapped),
  });
  await expect(
    loader.load(
      new Response(
        JSON.stringify({
          asset: { version: "2.0" },
          buffers: [{ uri: "mesh.bin", byteLength: 2 }],
        }),
      ),
      "scene.gltf",
    ),
  ).rejects.toMatchObject({
    context: { observed: 4, limit: 3, uri: "mesh.bin" },
  });
  expect(source.cancel).toHaveBeenCalledOnce();
  expect(source.releaseLock).toHaveBeenCalledOnce();
});

it("preserves progress and content hashes when a loader reads a managed stream", async () => {
  const enc = new TextEncoder();
  const source = response([enc.encode("0 "), enc.encode("1 2")]);
  const seen: number[] = [];
  const digest = vi.fn((bytes: ArrayBuffer) => new TextDecoder().decode(bytes));
  const manager = new AssetManager({
    fetch: () => Promise.resolve(source.wrapped),
    digest,
  });
  const asset = await manager.load(
    "model.xyz",
    createXyzLoader({ maximumBytes: 5 }),
    { expectedHash: "0 1 2", onProgress: ({ loaded }) => seen.push(loaded) },
  );
  expect(Array.from(asset.positions)).toEqual([0, 1, 2]);
  expect(seen).toEqual([0, 2, 5]);
  expect(digest).toHaveBeenCalledOnce();
  expect(source.cancel).not.toHaveBeenCalled();
  expect(source.releaseLock).toHaveBeenCalledOnce();
  manager.dispose();
});
