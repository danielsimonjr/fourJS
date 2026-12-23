import { ComputePass } from "fourJS";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/storage-image-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.storageImageProbe = async () => {
  const r187 = recorded.inOrder("images");
  registerWebgpuNodeMaterialPipeline();
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const rows = [];
  try {
    for (const [dimension, mipLevel] of [
      ["2d", 0],
      ["2d", 1],
      ["3d", 0],
      ["3d", 1],
      ["array", 1],
    ]) {
      const volume = dimension === "3d",
        array = dimension === "array",
        width = 5,
        height = 3,
        depth = array ? 3 : volume ? 2 : 1,
        count = width * height * depth;
      const image = native.createStorageTexture({
        width: width << mipLevel,
        height: height << mipLevel,
        mipLevelCount: mipLevel + 1,
        ...(volume && { depth: depth << mipLevel }),
        // Mips reduce volume depth but leave the layer count unchanged.
        ...(array && { layers: depth }),
      });
      const coords = array ? "id.xy,id.z" : volume ? "id" : "id.xy";
      const textureType = array
        ? "texture_storage_2d_array"
        : volume
          ? "texture_storage_3d"
          : "texture_storage_2d";
      const output = native.createComputeBuffer({ size: count * 16 });
      const writer = new ComputePass({
        workgroups: [width, height, depth],
        bindings: [
          mipLevel
            ? { texture: image, mipLevel, access: "write-only" }
            : { texture: image, mipLevel },
        ],
        shader: `
        @group(0) @binding(0) var image: ${textureType}<rgba8unorm,write>;
        @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id:vec3u) {
          let index = id.x+5u*id.y+15u*id.z;
          textureStore(image,${coords},vec4f(f32(index+1u),f32(id.y*31u),f32(id.z*103u),255.0)/255.0);
        }`,
      });
      const reader = new ComputePass({
        workgroups: [width, height, depth],
        bindings: [{ texture: image, access: "read-only", mipLevel }, output],
        shader: `
        @group(0) @binding(0) var image: ${textureType}<rgba8unorm,read>;
        @group(0) @binding(1) var<storage,read_write> result:array<vec4u>;
        @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id:vec3u) {
          result[id.x+5u*id.y+15u*id.z] = vec4u(round(textureLoad(image,${coords})*255.0));
        }`,
      });
      const graph = new NodeMaterialBuilder();
      graph.output.color = mipLevel
        ? graph
            .loadTexel(
              "image",
              volume ? [3, 3, 0] : array ? [3, 3, depth - 1] : [3, 3],
              mipLevel,
              dimension,
            )
            .offset(volume ? [1, -1, 1] : [1, -1])
        : graph.loadTexel(
            "image",
            depth > 1 ? [4, 2, depth - 1] : [4, 2],
            mipLevel,
            dimension,
          );
      const material = graph.build({ textures: { image } }),
        geometry = planeGeometry({ width: 2, height: 2 }),
        rt = new RenderTarget({ width: 1, height: 1 });
      const scene = new Scene();
      scene.add(new Mesh(geometry, material));
      resolveWorldTransforms(scene);
      const camera = new OrthographicCamera({
        left: -1,
        right: 1,
        bottom: -1,
        top: 1,
        near: 0.1,
        far: 10,
      });
      camera.position.z = 2;
      try {
        await native.prepareCompute([writer, reader]);
        native.computeBatch([writer, reader]);
        const expectedWords = r187("words");
        const direct = [];
        for (let slice = 0; slice < depth; slice++)
          direct.push(
            ...new Uint8Array(
              await native.readStorageTexture(image, slice, mipLevel),
            ),
          );
        native.render(scene, [createFullscreenViewport(camera)], undefined, rt);
        rows.push({
          depth,
          mipLevel,
          untouchedBase:
            mipLevel === 0 ||
            new Uint8Array(await native.readStorageTexture(image)).every(
              (byte) => byte === 0,
            ),
          direct,
          actual: Array.from(
            new Uint32Array(await native.readComputeBuffer(output)),
          ),
          expected: expectedWords,
          pixel: Array.from(new Uint8Array(await native.readPixels(rt))),
        });
      } finally {
        rt.dispose();
        geometry.dispose();
        material.dispose();
        image.dispose();
        output.dispose();
      }
    }
  } finally {
    native.dispose();
  }
  return rows;
};
document.body.dataset.storageImage = "ready";

window.storageIntegerProbe = async function () {
  const r187 = recorded.inOrder("integers");
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const image = native.createStorageTexture({
    width: 3,
    height: 2,
    format: "r32uint",
  });
  const observed = native.createComputeBuffer({ size: 24 });
  const pass = new ComputePass({
    bindings: [{ texture: image, access: "read-write" }, observed],
    workgroups: [1, 2, 1],
    shader: `
    @group(0) @binding(0) var image:texture_storage_2d<r32uint,read_write>;
    @group(0) @binding(1) var<storage,read_write> result:array<u32>;
    @compute @workgroup_size(3) fn computeMain(@builtin(global_invocation_id) id:vec3u){
      let next=textureLoad(image,id.xy).x*3u+0x81000001u+id.x+3u*id.y;
      textureStore(image,id.xy,vec4u(next,0u,0u,0u));
      textureBarrier();
      result[id.x+3u*id.y]=textureLoad(image,vec2u((id.x+1u)%3u,id.y)).x;
    }`,
  });
  const results = [];
  try {
    const byteFormats = [];
    for (const [format, color] of [
      ["rgba8uint", "vec4u(255, 128, 1, 0)"],
      ["rgba8sint", "vec4i(-128, -1, 0, 127)"],
    ]) {
      const bytes = native.createStorageTexture({
        width: 1,
        height: 1,
        format,
      });
      try {
        native.compute({
          workgroups: [1, 1, 1],
          bindings: [{ texture: bytes }],
          shader: `@group(0) @binding(0) var image:texture_storage_2d<${format},write>;
          @compute @workgroup_size(1) fn computeMain(){textureStore(image,vec2u(0),${color});}`,
        });
        byteFormats.push(
          Array.from(new Uint8Array(await native.readStorageTexture(bytes))),
        );
      } finally {
        bytes.dispose();
      }
    }
    for (let i = 0; i < 3; i++) {
      native.compute(pass);
      results.push({
        actual: Array.from(
          new Uint32Array(await native.readStorageTexture(image)),
        ),
        neighbors: Array.from(
          new Uint32Array(await native.readComputeBuffer(observed)),
        ),
        expected: r187("words"),
      });
    }
    return { results, byteFormats };
  } finally {
    image.dispose();
    observed.dispose();
    native.dispose();
  }
};
