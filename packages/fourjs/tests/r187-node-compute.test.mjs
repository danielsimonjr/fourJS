import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// The recorded kernels are WGSL that r187 WGSLNodeBuilder compiled offline. The
// device records bind-group descriptors for comparison against that source,
// without running the kernel.
const compact = (source) => source.replace(/\s+/g, "");

it("matches r187 atomic workgroup declarations, subgroup operands and barrier order", () => {
  const native = new ShaderWorkgroupInfoNode("Workgroup", "uint", 8)
    .setName("lanes")
    .toAtomic();
  expect(native.getInputType()).toBe("WorkgroupArray");
  expect(native.setAtomic(false).isAtomic).toBe(false);
  expect(native.declaration()).toContain("array<u32, 8>");
  expect(native.setAtomic(true).isAtomic).toBe(true);

  const source = compact(reference("atomic kernel"));
  const sub = new ShaderSubgroupFunctionNode("subgroupAdd", "before");
  const id = new ShaderComputeBuiltinNode("localId", "uvec3");
  for (const part of [
    native.declaration(),
    sub.directive,
    id.parameter(),
    new ShaderComputeNode("", [8, 1, 1]).workgroupSizeDirective(),
  ]) {
    expect(source).toContain(compact(part));
  }
  let last = -1;
  for (const part of [
    new ShaderAtomicFunctionNode("atomicStore", native.element(1), 7).toStack(),
    new ShaderBarrierNode("workgroup").toStack(),
    new ShaderAtomicFunctionNode("atomicAdd", native.element(1), 5).wgsl,
    "words.value[" + id.component("x") + "]=" + sub.wgsl() + ";",
    new ShaderBarrierNode("storage").toStack(),
  ]) {
    const position = source.indexOf(compact(part));
    expect(position, part).toBeGreaterThan(last);
    last = position;
  }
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
  for (const inPlace of [false, true])
    for (const volume of [false, true]) {
      // The kernel copies mip 1 of an 8 texel image into itself or into mip 0
      // of a 4 texel image. `actual` lists the bindings r187 declares.
      const { shader, actual } = reference(
        (volume ? "3D " : "2D ") + (inPlace ? "in place" : "copy"),
      );
      const source = compact(shader);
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
          shader,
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
});
