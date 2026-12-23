import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

// The generated module targets a Three.js installation. This stand-in for the
// three package records each TSL call as a node.
const threeModule = `
  const node = (op, ...args) => new Proxy({ isNode: true, op, args }, {
    get: (target, key) => key in target || typeof key === "symbol" || !/^[xyzw]+$/.test(key)
      ? target[key] : node(key, target),
  });
  export const uv = () => node("uv"), time = node("time");
  export const uniform = (value) => node("uniform", value);
  export const vec2 = (...args) => node("vec2", ...args);
  export const vec3 = (...args) => node("vec3", ...args);
  export const vec4 = (...args) => node("vec4", ...args);
  export const mul = (...args) => node("mul", ...args);
  export const texture = (...args) => node("texture", ...args);
  export class Texture { isTexture = true; }
`;

it("imports a reusable TSL factory with named bindings and prunes unused uniforms", () => {
  const source = transpileGlslToTsl(shader);
  expect(source).not.toContain("unused");
  expect(source.match(/tsl\.texture\(/g)).toHaveLength(1);
  expect(source).not.toMatch(/glslFn|wgslFn/);
  const dir = mkdtempSync(join(process.cwd(), ".offline-glsl-"));
  try {
    writeFileSync(join(dir, "effect.mjs"), source);
    const three = join(dir, "node_modules", "three");
    mkdirSync(three, { recursive: true });
    writeFileSync(
      join(three, "package.json"),
      JSON.stringify({ type: "module", exports: { "./tsl": "./tsl.js" } }),
    );
    writeFileSync(join(three, "tsl.js"), threeModule);
    const result = execFileSync(
      "node",
      [
        "--input-type=module",
        "-e",
        `
      import shader from "./effect.mjs";
      import * as tsl from "three/tsl";
      import assert from "node:assert/strict";
      const {vec3,vec2,uniform,Texture}=tsl;
      const tint=uniform([1,.5,.25]), map=new Texture();
      assert.throws(()=>shader(),/uniform node tint/);
      assert.throws(()=>shader({uniforms:{tint}}),/Three texture map/);
      assert.throws(()=>shader({uniforms:Object.create({tint}),textures:{map}}),/uniform node tint/);
      const output=shader({uniforms:{tint},textures:{map}});
      assert(output.isNode);
      const [product,alpha]=output.args;
      assert.deepEqual([output.op,product.op,alpha.op],["vec4","mul","w"]);
      const [rgb,color]=product.args;
      assert.deepEqual([rgb.op,color.op,color.args[0]],["xyz","vec3",tint]);
      assert.deepEqual([rgb.args[0].op,rgb.args[0].args[0],rgb.args[0].args[1].op],["texture",map,"uv"]);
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
