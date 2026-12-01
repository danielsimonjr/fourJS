import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  transpileGlsl,
  transpileGlslToTsl,
} from "../../../tools/transpile-glsl.mjs";

const script = fileURLToPath(
  new URL("../../../tools/transpile-glsl.mjs", import.meta.url),
);
const shader = `uniform float unused; uniform vec3 tint; uniform sampler2D map;
  vec4 shade(vec2 p) { vec4 x = texture2D(map, p); return vec4(x.rgb * tint, x.a); }`;

it("keeps native JSON as the default and emits identical modules from Node and Bun", () => {
  const dir = mkdtempSync(join(process.cwd(), ".offline-glsl-"));
  try {
    const path = join(dir, "effect.glsl");
    writeFileSync(path, shader);
    for (const command of ["node", "bun"]) {
      const run = (...args) =>
        execFileSync(command, [script, ...args], { encoding: "utf8" });
      const json = JSON.stringify(transpileGlsl(shader), null, 2) + "\n";
      expect(run(path)).toBe(json);
      expect(run("--format=json", path)).toBe(json);
      expect(run(path, "--format", "tsl")).toBe(transpileGlslToTsl(shader));
      const invalid = spawnSync(command, [script, "--format=hlsl", path], {
        encoding: "utf8",
      });
      expect(invalid.status).not.toBe(0);
      expect(invalid.stderr).toContain("json|tsl");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("imports a reusable TSL factory with named bindings and prunes unused uniforms", () => {
  const source = transpileGlslToTsl(shader);
  expect(source).not.toContain("unused");
  expect(source.match(/tsl\.texture\(/g)).toHaveLength(1);
  expect(source).not.toMatch(/glslFn|wgslFn/);
  const dir = mkdtempSync(join(process.cwd(), ".offline-glsl-"));
  try {
    writeFileSync(join(dir, "effect.mjs"), source);
    const result = execFileSync(
      "node",
      [
        "--input-type=module",
        "-e",
        `
      import shader from "./effect.mjs";
      import {vec3,vec2,uniform} from "three/tsl";
      import {Texture,Vector3} from "three/webgpu";
      import assert from "node:assert/strict";
      const tint=uniform(new Vector3(1,.5,.25)), map=new Texture();
      assert.throws(()=>shader(),/uniform node tint/);
      assert.throws(()=>shader({uniforms:{tint}}),/Three texture map/);
      assert.throws(()=>shader({uniforms:Object.create({tint}),textures:{map}}),/uniform node tint/);
      assert(shader({uniforms:{tint},textures:{map}}).isNode);
      assert(shader({coordinates:vec2(0),uniforms:{tint:vec3(1)},textures:{map}}).isNode);
    `,
      ],
      { cwd: dir, encoding: "utf8" },
    );
    expect(result).toBe("");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("applies the same syntax and expansion checks to both targets", () => {
  for (const src of [
    "vec4 shade(vec2 p) { return vec4(unknown); }",
    "uniform float cap; vec4 shade(vec2 p) { float v = 0.; for(float i=0.;i<cap;i++){v+=i;} return vec4(v); }",
    "vec4 shade(vec2 p) { float v = 0.; for(int i=0;i<65;i++){v+=float(i);} return vec4(v); }",
  ]) {
    let message;
    try {
      transpileGlsl(src);
    } catch (error) {
      message = error.message;
    }
    expect(message).toBeTypeOf("string");
    expect(() => transpileGlslToTsl(src)).toThrow(message);
  }
});
