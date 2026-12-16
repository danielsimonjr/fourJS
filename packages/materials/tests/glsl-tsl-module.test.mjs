import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Transpiler from "three/addons/transpiler/Transpiler.js";
import GLSLDecoder from "three/addons/transpiler/GLSLDecoder.js";
import TSLEncoder from "three/addons/transpiler/TSLEncoder.js";
import WGSLEncoder from "three/addons/transpiler/WGSLEncoder.js";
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

for (const command of ["node", "bun"]) {
  it.each(["default", "json", "tsl", "invalid"])(
    command + " GLSL CLI handles %s format",
    (format) => {
      const dir = mkdtempSync(join(process.cwd(), ".offline-glsl-"));
      try {
        const path = join(dir, "effect.glsl");
        writeFileSync(path, shader);
        if (format === "invalid") {
          const invalid = spawnSync(command, [script, "--format=hlsl", path], {
            encoding: "utf8",
          });
          expect(invalid.status).not.toBe(0);
          expect(invalid.stderr).toContain("json|tsl");
          return;
        }
        const args =
          format === "tsl"
            ? [path, "--format", "tsl"]
            : format === "json"
              ? ["--format=json", path]
              : [path];
        const expected =
          format === "tsl"
            ? transpileGlslToTsl(shader)
            : JSON.stringify(transpileGlsl(shader), null, 2) + "\n";
        expect(
          execFileSync(command, [script, ...args], { encoding: "utf8" }),
        ).toBe(expected);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
}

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
    "#version 300 es\nvec4 shade(vec2 p) { return vec4(p,0.,1.); }",
    "vec4 shade(vec2 p) { return glslFn(p); }",
    "vec4 shade(vec2 p) { return wgslFn(p); }",
    "uniform samplerCube env; vec4 shade(vec2 p) { return texture(env, vec3(p,1.)); }",
    "void shift(inout vec2 v){v+=vec2(1.);} vec4 shade(vec2 p){shift(p.xx); return vec4(p,0.,1.);}",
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

it("reproduces the r187 out-parameter divergence from the pinned encoders", () => {
  // Challenger (C-Team relay, #1385): the fixture claims r187's TSL encoder
  // lowers out/inout to by-value Fn parameters and its WGSL encoder emits
  // pointer signatures with no pointer call sites. Both claims are asserted
  // here directly against the pinned three@0.187.0, so a fixture edit or an
  // upstream bump cannot silently keep a stale "divergence" paragraph.
  const glsl = readFileSync(
    fileURLToPath(
      new URL(
        "../../../tests/browser/fixtures/transpiler-outparams.glsl",
        import.meta.url,
      ),
    ),
    "utf8",
  );
  const tsl = new Transpiler(new GLSLDecoder(), new TSLEncoder()).parse(glsl);
  // By value: each output parameter is copied into a mutable local, so the
  // helper's writes stop at that local and never reach the caller.
  expect(tsl).toContain("const x = x_immutable.toVar();");
  expect(tsl).toContain("const z = z_immutable.toVar();");
  expect(tsl).not.toMatch(/ptr<|&\s*[A-Za-z_]/);
  for (const helper of ["plant", "grow", "split"]) {
    const body = tsl.split("export const " + helper)[1];
    expect(body).toBeTypeOf("string");
    const calls = body.split("shade")[0];
    // The encoder never emits a write to the caller's variable name.
    expect(calls).not.toMatch(/\b(y|z|halves)\.assign\(/);
  }
  const wgsl = new Transpiler(new GLSLDecoder(), new WGSLEncoder({})).parse(
    glsl,
  );
  // Pointer parameters with no pointer call sites: every call passes the local
  // by value, which WGSL rejects, so this output cannot compile as written.
  expect(wgsl.match(/ptr<function, f32>/g)).toHaveLength(4);
  expect(wgsl).not.toMatch(/\(\s*&/);
  expect(wgsl).toContain("plant( y )");
  expect(wgsl).toContain("grow( z, 0.25 )");
  expect(wgsl).toContain("split( uv, halves.x, halves.y )");
});
