import { expect, it } from "vitest";
import {
  PARTICLE_FIELD_KIND,
  PARTICLE_SIMULATION_FIELD_FLOATS,
  PARTICLE_SIMULATION_HEADER_FLOATS,
  PARTICLE_SIMULATION_PARAMS_FLOATS,
  ShaderComputeNode,
  ShaderWorkgroupInfoNode,
  shaderComputeLiteral,
  writeParticleSimulationParams,
  type ComputePassDescriptor,
  type ParticleSimulationField,
} from "../src/index.js";

it("refuses invalid counts and grids without consuming the scheduled frame", () => {
  const submissions: ComputePassDescriptor[] = [];
  const frame = {
    renderer: {
      compute(pass: ComputePassDescriptor) {
        submissions.push(pass);
      },
    },
    maxWorkgroupsPerDimension: 4,
    frameId: 1,
  };
  const node = new ShaderComputeNode("let lane = instanceIndex;", [8]);
  for (const count of [-1, 1.5, 0x1_0000_0000]) {
    node.count = count;
    expect(() => node.updateBefore(frame)).toThrow(/WGSL u32/);
  }
  // 129 invocations require 17 workgroups, overflowing the 4 x 4 split grid.
  node.count = 129;
  expect(() => node.updateBefore(frame)).toThrow(/per-dimension limit/);
  node.count = null;
  for (const size of [[1, -1], [1, 1, 2.5], [5]]) {
    node.dispatchSize = size;
    expect(() => node.updateBefore(frame)).toThrow(/per-dimension limit/);
  }
  expect(submissions).toHaveLength(0);
  node.dispatchSize = null;
  node.count = 128;
  node.updateBefore(frame);
  node.updateBefore(frame);
  expect(submissions).toHaveLength(1);
  expect(submissions[0].workgroups).toEqual([4, 4, 1]);
  expect(submissions[0].shader).toContain("instanceIndex >= 128u");
});

it("retains atomic declarations on invalid flags and emits fractional f32 operands", () => {
  const array = new ShaderWorkgroupInfoNode("Workgroup", "uint", 4)
    .setName("bins")
    .toAtomic();
  expect(() => array.setAtomic(0 as never)).toThrow(/boolean/);
  expect(array.declaration()).toBe(
    "var<workgroup> bins: array<atomic<u32>, 4>;",
  );
  expect(shaderComputeLiteral(-0.25, "f32")).toBe("-0.25");
});

it("clears omitted particle field lanes and raw salts when reusing a staging subarray", () => {
  const staging = new Float32Array(PARTICLE_SIMULATION_PARAMS_FLOATS + 2).fill(
    9,
  );
  const out = staging.subarray(1, -1);
  const fields: ParticleSimulationField[] = [
    { kind: "radial" },
    { kind: "uniform" },
    { kind: "drag" },
    { kind: "wind" },
    { kind: "vortex" },
    { kind: "turbulence" },
  ];
  const last =
    PARTICLE_SIMULATION_HEADER_FLOATS +
    (fields.length - 1) * PARTICLE_SIMULATION_FIELD_FLOATS;
  const words = new Uint32Array(out.buffer, out.byteOffset, out.length);
  writeParticleSimulationParams(out, 1, 8, 0, 0, 0, {
    fields: [
      ...fields.slice(0, -1),
      {
        kind: "turbulence",
        amplitude: 2,
        saltX: 0xdeadbeef,
        saltY: 13,
        saltZ: 0xffffffff,
      },
    ],
  });
  expect(Array.from(words.slice(last + 20, last + 23))).toEqual([
    0xdeadbeef, 13, 0xffffffff,
  ]);

  writeParticleSimulationParams(out, 1, 8, 0, 0, 0, { fields });
  expect(out[12]).toBe(fields.length);
  for (const [i, field] of fields.entries()) {
    const base =
      PARTICLE_SIMULATION_HEADER_FLOATS + i * PARTICLE_SIMULATION_FIELD_FLOATS;
    expect(out[base]).toBe(PARTICLE_FIELD_KIND[field.kind]);
    expect(
      words
        .subarray(base + 1, base + PARTICLE_SIMULATION_FIELD_FLOATS)
        .every((word) => word === 0),
    ).toBe(true);
  }
  expect(staging[0]).toBe(9);
  expect(staging.at(-1)).toBe(9);
});
