import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import {
  ShaderComputeNode,
  ShaderComputeBuiltinNode,
  ShaderAtomicFunctionNode,
  ShaderSubgroupFunctionNode,
  ShaderBarrierNode,
  ShaderWorkgroupInfoNode,
  WgpuComputeCache,
} from "@fourjs/render-webgpu";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

// Compile a real r187 kernel offline. The device records bind-group descriptors
// for comparison against the generated WGSL, without running the kernel.
function build(kernel) {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 32, height: 32, style: {} },
  });
  renderer.hasFeature = (name) => name === "subgroups";
  renderer._bindings = { getSharedBindGroup: (g) => g };
  const builder = new T.WGSLNodeBuilder(kernel, renderer);
  builder.compute = kernel;
  builder.build();
  return builder;
}
const compact = (source) => source.replace(/\s+/g, "");

it("matches r187 atomic workgroup declarations, subgroup operands and barrier order", () => {
  withObservedMethods(
    {
      ArrayElementNode: "getScope",
      AtomicFunctionNode: "generate generateNodeType getInputType isCacheable",
      BarrierNode: "isCacheable setup",
      BufferNode: "getElementType",
      ComputeBuiltinNode: "generate generateNodeType getHash isCacheable",
      ComputeNode: "generate isCacheable setup",
      Node: "compute",
      StorageArrayElementNode: "generate setup",
      StorageBufferNode: "generate generateNodeType getHash getInputType",
      SubgroupFunctionNode: "generate generateNodeType getInputType setup",
      WorkgroupInfoNode:
        "element generate getElementType getInputType isCacheable setAtomic setName toAtomic",
    },
    () => {
      const words = new T.StorageBufferNode(
        new T.StorageBufferAttribute(new Uint32Array(8), 1),
        "uint",
        8,
      ).setName("words");
      const lanes = new T.WorkgroupInfoNode("Workgroup", "uint", 8)
        .setName("lanes")
        .toAtomic();
      const native = new ShaderWorkgroupInfoNode("Workgroup", "uint", 8)
        .setName("lanes")
        .toAtomic();
      expect(native.getInputType()).toBe(lanes.getInputType());
      expect(native.setAtomic(false).isAtomic).toBe(
        lanes.setAtomic(false).isAtomic,
      );
      expect(native.declaration()).toContain("array<u32, 8>");
      expect(native.setAtomic(true).isAtomic).toBe(lanes.toAtomic().isAtomic);

      const kernel = S.Fn(() => {
        S.atomicStore(lanes.element(S.uint(1)), S.uint(7));
        S.workgroupBarrier();
        const before = S.atomicAdd(lanes.element(S.uint(1)), S.uint(5)).toVar(
          "before",
        );
        words.element(S.localId.x).assign(S.subgroupAdd(before));
        S.storageBarrier();
      })().compute(8, [8]);

      const source = compact(build(kernel).computeShader);
      const sub = new ShaderSubgroupFunctionNode("subgroupAdd", "before");
      const id = new ShaderComputeBuiltinNode("localId", "uvec3");
      for (const part of [
        native.declaration(),
        sub.directive,
        id.parameter(),
        new ShaderComputeNode(
          "",
          kernel.workgroupSize,
        ).workgroupSizeDirective(),
      ]) {
        expect(source).toContain(compact(part));
      }
      let last = -1;
      for (const part of [
        new ShaderAtomicFunctionNode(
          "atomicStore",
          native.element(1),
          7,
        ).toStack(),
        new ShaderBarrierNode("workgroup").toStack(),
        new ShaderAtomicFunctionNode("atomicAdd", native.element(1), 5).wgsl,
        "words.value[" + id.component("x") + "]=" + sub.wgsl() + ";",
        new ShaderBarrierNode("storage").toStack(),
      ]) {
        const position = source.indexOf(compact(part));
        expect(position, part).toBeGreaterThan(last);
        last = position;
      }
    },
  );
});

it("rejects unknown workgroup element types and invalid atomic flags", () => {
  expect(
    () => new ShaderWorkgroupInfoNode("Workgroup", "constructor", 8),
  ).toThrow(/buffer type/);
  const floats = new ShaderWorkgroupInfoNode("Workgroup", "float", 8);
  expect(() => floats.setAtomic(true)).toThrow(/atomic<f32>/);
  expect(() => floats.setAtomic(1)).toThrow(/boolean/);
  expect(floats.setAtomic(false).isAtomic).toBe(false);
});

it("binds 2D and 3D storage images at r187's selected mip and access mode", () => {
  withObservedMethods(
    {
      BarrierNode: "isCacheable setup",
      ComputeBuiltinNode: "generate generateNodeType getHash isCacheable",
      ComputeNode: "generate isCacheable setup",
      Node: "computeKernel",
      StorageTexture3DNode: "generateUV getDefaultUV setUpdateMatrix",
      StorageTextureNode:
        "clone generate generateSnippet generateStore getInputType getTransformedUV setAccess setMipLevel setup store toReadOnly toReadWrite toWriteOnly",
      TextureNode: "load setSampler",
    },
    () => {
      for (const inPlace of [false, true])
        for (const volume of [false, true]) {
          const texture = volume
            ? new T.Storage3DTexture(8, 8, 4)
            : new T.StorageTexture(8, 8);
          const src = volume
            ? new T.StorageTexture3DNode(texture)
            : new T.StorageTextureNode(texture);
          src.setMipLevel(1);
          const dst = inPlace
            ? src
            : volume
              ? new T.StorageTexture3DNode(new T.Storage3DTexture(4, 4, 2))
              : new T.StorageTextureNode(new T.StorageTexture(4, 4));
          if (inPlace) src.toReadWrite();
          else {
            src.toReadOnly();
            dst.toWriteOnly();
          }
          const kernel = S.Fn(() => {
            const coords = volume ? S.globalId : S.globalId.xy;
            const px = src.load(coords);
            dst.store(coords, px.add(0.25));
            S.textureBarrier();
          })().computeKernel([4, 4, 1]);

          const builder = build(kernel);
          const source = compact(builder.computeShader);
          const id = new ShaderComputeBuiltinNode("globalId", "uvec3");
          expect(source).toContain(compact(id.parameter()));
          expect(source).toContain(
            compact(new ShaderBarrierNode("texture").toStack()),
          );
          const gpu = createRecordingGpu();
          const cache = new WgpuComputeCache({
            ...gpu.device,
            features: { has: (name) => name === "texture-formats-tier2" },
          });
          const image = (size) =>
            cache.createStorageTexture(
              {
                width: size,
                height: size,
                ...(volume ? { depth: size / 2 } : {}),
                mipLevelCount: 2,
              },
              true,
            );
          const input = image(8);
          const bindings = inPlace
            ? [{ texture: input, access: "read-write", mipLevel: 1 }]
            : [
                { texture: image(4), access: "write-only", mipLevel: 0 },
                { texture: input, access: "read-only", mipLevel: 1 },
              ];
          expect(
            cache.dispatch({
              shader: builder.computeShader,
              bindings,
              workgroups: [1, 1, 1],
            }),
          ).toBe(true);
          const layouts = gpu
            .callsOf("device.createBindGroupLayout")
            .find((call) => call.args[0].entries[0]?.storageTexture)
            .args[0].entries;
          const views = gpu
            .callsOf("texture.createView")
            .map((call) => call.args[1])
            .filter((view) => view?.baseMipLevel !== undefined);
          const [{ bindings: actual }] = builder.getBindings();
          expect(layouts).toHaveLength(actual.length);
          const modes = {
            "read-only": ["readOnly", "read"],
            "write-only": ["writeOnly", "write"],
            "read-write": ["readWrite", "read_write"],
          };
          for (const { binding, storageTexture } of layouts) {
            const { access, viewDimension, format } = storageTexture;
            const [expectedAccess, qualifier] = modes[access];
            const { name, mipLevel } = actual[binding];
            expect(actual[binding].access).toBe(expectedAccess);
            expect(views[binding]).toEqual({
              dimension: viewDimension,
              baseMipLevel: mipLevel,
              mipLevelCount: 1,
            });
            expect(source).toContain(
              "@binding(" +
                binding +
                ")@group(0)var" +
                name +
                ":texture_storage_" +
                viewDimension +
                "<" +
                format +
                "," +
                qualifier +
                ">;",
            );
            if (access !== "write-only")
              expect(source).toContain(
                "textureLoad(" +
                  name +
                  "," +
                  (volume ? "vec3<i32>(globalId)" : "vec2<i32>(globalId.xy)") +
                  ")",
              );
            if (access !== "read-only")
              expect(source).toContain(
                "textureStore(" +
                  name +
                  "," +
                  (volume ? "globalId" : "globalId.xy") +
                  ",",
              );
          }
          cache.dispose();
        }
    },
  );
});
