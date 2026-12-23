import { expect, it } from "vitest";
import { createGltfLoader } from "../src/gltf.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 loading geometry from a resource directory independent of the document URL", async () => {
  const model = "https://models.example/assets/chair.gltf";
  const path = "https://cdn.example/v2/";
  const mesh = path + "meshes/chair.bin";
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const document = {
    asset: { version: "2.0" },
    buffers: [{ uri: "meshes/chair.bin", byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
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
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const seen = [];
  function fetchResource(request) {
    const url = typeof request === "string" ? request : request.url;
    seen.push(url);
    if (url === model) return Promise.resolve(Response.json(document));
    if (url === mesh) return Promise.resolve(new Response(positions.buffer));
    throw new Error(url);
  }
  const reference = recording("GLTFLoader requests and positions");
  const native = await createGltfLoader({
    fetch: fetchResource,
    resourcePath: path,
  }).load(await fetchResource(model), model);
  expect(reference.urls).toEqual([model, mesh]);
  expect(seen).toEqual(reference.urls);
  expect(native.meshes[0].primitives[0].positions).toEqual(reference.positions);
  native.dispose();
});
