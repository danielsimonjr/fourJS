import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as THREE_CONSTANTS from "three/src/constants.js";

type ConstantValue = string | number | Record<string, string | number>;

/**
 * Constant-by-constant audit of the pinned `three@0.187.0` `src/constants.js`
 * against [R187-CONSTANTS.md](../../../docs/R187-CONSTANTS.md).
 *
 * The r187 side is read from the installed package at test time. Mapped fourJS
 * cells resolve to the cited identifier's declared union or `export const`
 * value, decode blend factors and equations to GL enums, and reject a
 * `no equivalent` row when a same-named native `export const` has the r187 value.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!(
  existsSync(join(repoRoot, "docs/R187-CONSTANTS.md")) &&
  existsSync(join(repoRoot, "node_modules/three/src/constants.js"))
)) {
  const parent = dirname(repoRoot);
  expect(
    parent,
    "repository root with docs and an installed three package",
  ).not.toBe(repoRoot);
  repoRoot = parent;
}

const constantsSource = readFileSync(
  join(repoRoot, "node_modules/three/src/constants.js"),
  "utf8",
);

const EXPORT_PATTERN = /export const ([A-Za-z_$][\w$]*) = ([^;]+);/g;
const sourceExports: ReadonlyArray<{ name: string; literal: string }> = [
  ...constantsSource.matchAll(EXPORT_PATTERN),
].map(([, name, literal]) => ({ name, literal }));

const values = THREE_CONSTANTS as unknown as Record<string, ConstantValue>;

function canonical(value: ConstantValue): string {
  return JSON.stringify(value);
}

interface DocRow {
  r187Value: string;
  fourJSName: string;
  fourJSValue: string;
}

const ROW_PATTERN =
  /^\|[ \t]*`([A-Za-z_$][\w$]*)`[ \t]*\|[ \t]*`([^`]*)`[ \t]*\|[ \t]*(.+?)[ \t]*\|[ \t]*(.+)[ \t]*\|$/gm;

function docRows(): Map<string, DocRow> {
  const text = readFileSync(join(repoRoot, "docs/R187-CONSTANTS.md"), "utf8");
  const rows = new Map<string, DocRow>();
  for (const [, name, r187Value, fourJSName, fourJSValue] of text.matchAll(
    ROW_PATTERN,
  )) {
    expect(rows.has(name), `duplicate row for ${name}`).toBe(false);
    rows.set(name, {
      r187Value,
      fourJSName: fourJSName.trim(),
      fourJSValue: fourJSValue.trim(),
    });
  }
  return rows;
}

function readPkgSource(reference: string): { path: string; source: string } {
  const at = reference.indexOf("#");
  expect(at, `identifier separator in ${reference}`).toBeGreaterThan(0);
  const path = join(repoRoot, reference.slice(0, at));
  return { path, source: readFileSync(path, "utf8") };
}

function quotedMembers(cell: string): string[] {
  return [...cell.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
}

function parseJsonCell(cell: string): ConstantValue {
  const raw = cell.replace(/^`|`$/g, "").trim();
  return JSON.parse(raw) as ConstantValue;
}

/** Members of `export type Name = "a" | "b" | ...`. */
function typeUnionMembers(source: string, name: string): Set<string> | null {
  const match = new RegExp(`export type ${name}\\s*=([\\s\\S]*?);`).exec(
    source,
  );
  if (!match) return null;
  return new Set([...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
}

/** Keys of `const equations = { ... } as const` used by BlendEquation. */
function constObjectKeys(source: string, objectName: string): Set<string> {
  const match = new RegExp(
    `const ${objectName}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*as const`,
  ).exec(source);
  expect(match, `${objectName} table`).not.toBeNull();
  const keys = new Set<string>();
  for (const m of match![1].matchAll(/^\s*(?:"([^"]+)"|([\w-]+))\s*:/gm)) {
    keys.add(m[1] ?? m[2]);
  }
  return keys;
}

function constObjectNumeric(
  source: string,
  objectName: string,
): Map<string, number> {
  const match = new RegExp(
    `const ${objectName}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*as const`,
  ).exec(source);
  expect(match, `${objectName} table`).not.toBeNull();
  const out = new Map<string, number>();
  for (const m of match![1].matchAll(
    /^\s*(?:"([^"]+)"|([\w-]+))\s*:\s*(0x[\da-f]+|\d+)/gim,
  )) {
    const key = m[1] ?? m[2];
    out.set(key, Number(m[3]));
  }
  return out;
}

function exportConstValue(
  source: string,
  name: string,
): string | number | null {
  const match = new RegExp(`export const ${name}\\s*=\\s*([^;\\n]+)`).exec(
    source,
  );
  if (!match) return null;
  const literal = match[1].trim();
  if (/^"[^"]*"$/.test(literal)) return literal.slice(1, -1);
  if (/^0x[\da-f]+$/i.test(literal)) return Number(literal);
  if (/^\d+$/.test(literal)) return Number(literal);
  return null;
}

function propertyUnion(source: string, property: string): Set<string> | null {
  const prop = new RegExp(`${property}\\??:\\s*([^;\\n]+)`).exec(source);
  if (!prop) return null;
  return new Set([...prop[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]));
}

function interfacePropertyUnion(
  source: string,
  iface: string,
  property: string,
): Set<string> | null {
  const match = new RegExp(
    `export interface ${iface}\\s*\\{([\\s\\S]*?)\\n\\}`,
  ).exec(source);
  if (!match) return null;
  const body = match[1];
  const prop = new RegExp(`${property}\\??:\\s*([^;\\n]+)`).exec(body);
  if (!prop) return null;
  return new Set([...prop[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
}

function interfaceFieldKeys(source: string, iface: string): Set<string> {
  const match = new RegExp(
    `export interface ${iface}\\s*\\{([\\s\\S]*?)\\n\\}`,
  ).exec(source);
  if (!match) return new Set();
  return new Set(
    [...match[1].matchAll(/^\s*([\w]+)\??\s*:/gm)].map((m) => m[1]),
  );
}

function parseLiteral(trimmed: string): string | number | null {
  if (/^"[^"]*"$/.test(trimmed)) return trimmed.slice(1, -1);
  if (/^0x[\da-f]+$/i.test(trimmed) || /^\d+$/.test(trimmed))
    return Number(trimmed);
  return null;
}

/**
 * Value bindings only. `export type Name` and `export type { Name }` are not
 * constants. `export { Name }` (no `from`) picks up a preceding `const Name`.
 * `export { Name } from "./file"` is followed by the walker, not by this
 * snippet parser.
 */
function collectLiteralBindings(source: string): Map<string, number | string> {
  const out = new Map<string, number | string>();
  const locals = new Map<string, number | string>();
  for (const match of source.matchAll(
    /^(export\s+)?const ([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/gm,
  )) {
    const exported = match[1] !== undefined;
    const name = match[2];
    const value = parseLiteral(match[3].trim());
    if (value === null) continue;
    locals.set(name, value);
    if (exported) out.set(name, value);
  }
  for (const [, specifiers] of source.matchAll(
    /^export\s+(?!type\b)\{([^}]+)\}(?!\s*from)/gm,
  )) {
    for (const spec of specifiers.split(",")) {
      const trimmed = spec.trim();
      if (!trimmed || trimmed.startsWith("type ")) continue;
      const [orig, alias] = trimmed.split(/\s+as\s+/);
      const local = orig.trim();
      const name = (alias ?? orig).trim();
      const value = locals.get(local);
      if (value !== undefined) out.set(name, value);
    }
  }
  return out;
}

function resolveTsSibling(fromFile: string, specifier: string): string | null {
  const bare = specifier.replace(/\.js$/u, "");
  for (const candidate of [`${bare}.ts`, `${bare}.mts`, `${bare}.js`]) {
    const path = join(dirname(fromFile), candidate);
    if (existsSync(path) && !statSync(path).isDirectory()) return path;
  }
  return null;
}

function followValueReexports(
  file: string,
  source: string,
  out: Map<string, number | string>,
  visiting: Set<string>,
): void {
  if (visiting.has(file)) return;
  visiting.add(file);
  for (const [, specifiers, from] of source.matchAll(
    /^export\s+(?!type\b)\{([^}]+)\}\s*from\s*["']([^"']+)["']/gm,
  )) {
    const target = resolveTsSibling(file, from);
    if (!target) continue;
    const nested = readFileSync(target, "utf8");
    const bindings = collectLiteralBindings(nested);
    followValueReexports(target, nested, bindings, visiting);
    for (const spec of specifiers.split(",")) {
      const trimmed = spec.trim();
      if (!trimmed || trimmed.startsWith("type ")) continue;
      const [orig, alias] = trimmed.split(/\s+as\s+/);
      const local = orig.trim();
      const name = (alias ?? orig).trim();
      const value = bindings.get(local);
      if (value !== undefined) out.set(name, value);
    }
  }
  visiting.delete(file);
}

const compatDir = join(repoRoot, "packages/fourjs/src/compat");
function packageExportConsts() {
  const native = new Map<string, number | string>();
  const revisions = new Map<string, number | string>();
  const packagesDir = join(repoRoot, "packages");
  for (const pkg of readdirSync(packagesDir)) {
    const src = join(packagesDir, pkg, "src");
    if (!existsSync(src)) continue;
    walkTs(src, (file, source) => {
      const bindings = collectLiteralBindings(source);
      followValueReexports(file, source, bindings, new Set());
      const revision = bindings.get("REVISION");
      if (revision !== undefined) revisions.set(file, revision);
      // The mapping table describes native representations. The opt-in
      // aliases are checked separately against both public r187 modules.
      if (!file.startsWith(compatDir + sep)) {
        for (const [name, value] of bindings) native.set(name, value);
      }
    });
  }
  return { native, revisions };
}

function walkTs(
  dir: string,
  visit: (file: string, text: string) => void,
): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walkTs(path, visit);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
      visit(path, readFileSync(path, "utf8"));
    }
  }
}

const customBlendingSource = readFileSync(
  join(repoRoot, "packages/materials/src/custom-blending.ts"),
  "utf8",
);
const blendEquations = constObjectNumeric(customBlendingSource, "equations");
const blendFactors = constObjectNumeric(customBlendingSource, "factors");
const blendEquationKeys = constObjectKeys(customBlendingSource, "equations");
const blendFactorKeys = constObjectKeys(customBlendingSource, "factors");
const customBlendOptionKeys = interfaceFieldKeys(
  customBlendingSource,
  "CustomBlendOptions",
);

const LEGACY_MIPMAP_ALIASES = new Set([
  "NearestMipMapNearestFilter",
  "NearestMipmapNearestFilter",
  "NearestMipMapLinearFilter",
  "NearestMipmapLinearFilter",
  "LinearMipMapNearestFilter",
  "LinearMipmapNearestFilter",
  "LinearMipMapLinearFilter",
  "LinearMipmapLinearFilter",
]);

describe("r187 constants.js audit", () => {
  const { native, revisions } = packageExportConsts();
  it("parses one export const per installed module export", () => {
    const runtimeNames = Object.keys(values);
    expect(sourceExports.length).toBe(runtimeNames.length);
    expect(sourceExports.map((entry) => entry.name).sort()).toEqual(
      [...runtimeNames].sort(),
    );
    expect(sourceExports[0]?.name).toBe("REVISION");
  });

  it('records REVISION as the string "187"', () => {
    expect(typeof values.REVISION).toBe("string");
    expect(values.REVISION).toBe("187");
  });

  it("has a doc row for every r187 constant and no stale row", () => {
    const rows = docRows();
    const missing = sourceExports
      .map((entry) => entry.name)
      .filter((name) => !rows.has(name));
    expect(
      missing,
      "r187 exports that docs/R187-CONSTANTS.md lacks a row for",
    ).toEqual([]);
    const stale = [...rows.keys()].filter(
      (name) => !sourceExports.some((entry) => entry.name === name),
    );
    expect(stale, "doc rows without an r187 export").toEqual([]);
    expect(rows.size).toBe(sourceExports.length);
  });

  it("records every r187 value exactly as the pinned module exports it", () => {
    const rows = docRows();
    for (const { name } of sourceExports) {
      const row = rows.get(name);
      expect(row, `row for ${name}`).toBeDefined();
      expect(row!.r187Value, `r187 value of ${name}`).toBe(
        canonical(values[name]),
      );
    }
  });

  it("resolves every mapped fourJS cell in the cited fourJS source", () => {
    const rows = docRows();
    let mappedRows = 0;
    for (const { name } of sourceExports) {
      const row = rows.get(name)!;
      if (row.fourJSName === "no equivalent") {
        expect(row.fourJSValue.length, `reason for ${name}`).toBeGreaterThan(0);
        continue;
      }
      mappedRows++;
      const match = /^`([^`]+)`$/.exec(row.fourJSName);
      expect(match, `fourJS reference format for ${name}`).not.toBeNull();
      const reference = match![1];
      const identifier = reference.slice(reference.indexOf("#") + 1);
      const { source } = readPkgSource(reference);
      expect(
        new RegExp(`\\b${identifier}\\b`).test(source),
        `${identifier} in ${reference} (row ${name})`,
      ).toBe(true);

      if (name === "CustomBlending") {
        expect(/\bfunction customBlending\b/.test(source)).toBe(true);
        for (const key of ["equation", "src", "dst", "constant"] as const) {
          expect(
            customBlendOptionKeys.has(key),
            `CustomBlendOptions.${key}`,
          ).toBe(true);
        }
        continue;
      }

      const members = quotedMembers(row.fourJSValue);
      const scalar = row.fourJSValue.replace(/^`|`$/g, "").trim();
      const numericCell = /^\d+$/.test(scalar);
      if (identifier === "WebglBufferUsage") {
        const tokens = source.match(/const usageHints = \[([^\]]+)\]/)?.[1];
        expect(tokens?.split(",").map(Number), name).toContain(values[name]);
        expect(Number(scalar)).toBe(values[name]);
        continue;
      }
      if (numericCell && members.length === 0) {
        const v = exportConstValue(source, identifier);
        expect(v, `export const ${identifier}`).not.toBeNull();
        expect(v).toBe(Number(scalar));
        continue;
      }

      expect(members.length, `quoted members for ${name}`).toBeGreaterThan(0);

      if (identifier === "BlendEquation") {
        for (const member of members) {
          expect(blendEquationKeys.has(member), `BlendEquation.${member}`).toBe(
            true,
          );
        }
        continue;
      }

      if (identifier === "BlendFactor") {
        for (const member of members) {
          expect(blendFactorKeys.has(member), `BlendFactor.${member}`).toBe(
            true,
          );
        }
        continue;
      }

      const typeMembers = typeUnionMembers(source, identifier);
      if (typeMembers && typeMembers.size > 0) {
        for (const member of members) {
          expect(
            typeMembers.has(member),
            `${member} in export type ${identifier} (row ${name})`,
          ).toBe(true);
        }
        continue;
      }

      const ifaceFields =
        identifier === "PackedInterpolationOptions"
          ? (["mode"] as const)
          : identifier === "SurfaceNormalMaps"
            ? (["normalSpace"] as const)
            : ([] as const);
      let ifaceResolved = false;
      for (const field of ifaceFields) {
        const union = interfacePropertyUnion(source, identifier, field);
        if (!union) continue;
        for (const member of members) {
          expect(
            union.has(member),
            `${identifier}.${field} includes ${member} (row ${name})`,
          ).toBe(true);
        }
        ifaceResolved = true;
        break;
      }
      if (ifaceResolved) continue;

      const propUnion = propertyUnion(source, identifier);
      if (propUnion) {
        for (const member of members) {
          expect(
            propUnion.has(member),
            `${identifier} includes ${member} (row ${name})`,
          ).toBe(true);
        }
        continue;
      }

      throw new Error(
        `Could not resolve union for ${identifier} in row ${name}`,
      );
    }
    expect(mappedRows).toBeGreaterThan(0);
  });

  it("maps blend equations and factors to the GL enums in customBlending", () => {
    const rows = docRows();
    for (const { name } of sourceExports) {
      const row = rows.get(name)!;
      if (!row.fourJSName.includes("BlendEquation")) continue;
      const members = quotedMembers(row.fourJSValue);
      expect(members, name).toHaveLength(1);
      expect(blendEquations.has(members[0]), `equation ${members[0]}`).toBe(
        true,
      );
    }
    for (const { name } of sourceExports) {
      const row = rows.get(name)!;
      if (!row.fourJSName.includes("BlendFactor")) continue;
      const members = quotedMembers(row.fourJSValue);
      expect(members, name).toHaveLength(1);
      expect(blendFactors.has(members[0]), `factor ${members[0]}`).toBe(true);
    }
  });

  it("keeps texture wrap and filter families injective aside from legacy mip aliases", () => {
    const rows = docRows();
    const byTarget = new Map<string, Map<string, string>>();
    for (const { name } of sourceExports) {
      const row = rows.get(name)!;
      if (row.fourJSName === "no equivalent") continue;
      if (!row.fourJSName.includes("MaterialTexture")) continue;
      const ref = row.fourJSName.slice(1, -1);
      const members = quotedMembers(row.fourJSValue);
      expect(members, name).toHaveLength(1);
      const member = members[0];
      let bucket = byTarget.get(ref);
      if (!bucket) {
        bucket = new Map();
        byTarget.set(ref, bucket);
      }
      const prior = bucket.get(member);
      if (prior && prior !== name) {
        expect(
          LEGACY_MIPMAP_ALIASES.has(name) && LEGACY_MIPMAP_ALIASES.has(prior),
          `injective wrap/filter map: ${prior} and ${name} both map to ${member}`,
        ).toBe(true);
      }
      bucket.set(member, name);
    }
    const wrapRef = "packages/materials/src/texture.ts#MaterialTextureWrap";
    const wrap = byTarget.get(wrapRef);
    expect(wrap?.size).toBe(3);
    const filterRef = "packages/materials/src/texture.ts#MaterialTextureFilter";
    expect(byTarget.get(filterRef)?.size).toBe(2);
    const minRef = "packages/materials/src/texture.ts#MaterialTextureMinFilter";
    expect(byTarget.get(minRef)?.size).toBe(4);
  });

  it('does not mark "no equivalent" when a same-named native export exists', () => {
    const rows = docRows();
    expect(native.get("WebGLCoordinateSystem")).toBe(
      values.WebGLCoordinateSystem,
    );
    for (const { name } of sourceExports) {
      const row = rows.get(name)!;
      if (row.fourJSName !== "no equivalent") continue;
      const found = native.get(name);
      if (found === undefined) continue;
      const r187 = values[name];
      const same =
        typeof r187 === "number" || typeof r187 === "string"
          ? found === r187
          : false;
      expect(
        same,
        `${name} is exported in fourJS as ${JSON.stringify(found)} but documented as no equivalent`,
      ).toBe(false);
    }
  });

  it("verifies WebGL and WebGPU coordinate system values against r187", () => {
    const rows = docRows();
    for (const name of ["WebGLCoordinateSystem", "WebGPUCoordinateSystem"]) {
      const row = rows.get(name)!;
      expect(row.fourJSName).toContain("matrix4.ts");
      const { source } = readPkgSource(row.fourJSName.slice(1, -1));
      const v = exportConstValue(source, name);
      expect(v).toBe(values[name]);
      expect(parseJsonCell(row.fourJSValue)).toBe(values[name]);
    }
  });

  it("maps normal-map type constants to SurfaceNormalMaps.normalSpace", () => {
    const rows = docRows();
    const tangent = rows.get("TangentSpaceNormalMap")!;
    const object = rows.get("ObjectSpaceNormalMap")!;
    expect(tangent.fourJSValue).toContain('"tangent"');
    expect(object.fourJSValue).toContain('"object"');
    const { source } = readPkgSource(tangent.fourJSName.slice(1, -1));
    const space = interfacePropertyUnion(
      source,
      "SurfaceNormalMaps",
      "normalSpace",
    );
    expect(space?.has("tangent")).toBe(true);
    expect(space?.has("object")).toBe(true);
  });

  it("decodes wrap and filter spellings to the GL enum three's id stands for", () => {
    const GL_CLAMP_TO_EDGE = 0x812f;
    const GL_REPEAT = 0x2901;
    const GL_MIRRORED_REPEAT = 0x8370;
    const GL_NEAREST = 0x2600;
    const GL_LINEAR = 0x2601;
    const GL_NEAREST_MIPMAP_NEAREST = 0x2700;
    const glMipFilter = (within: string, between: string): number =>
      GL_NEAREST_MIPMAP_NEAREST +
      Number(within === "linear") +
      2 * Number(between === "linear");

    const fourJSEnum = (spelling: string): number | undefined => {
      const table: Record<string, number> = {
        repeat: GL_REPEAT,
        "clamp-to-edge": GL_CLAMP_TO_EDGE,
        "mirrored-repeat": GL_MIRRORED_REPEAT,
        nearest: GL_NEAREST,
        linear: GL_LINEAR,
        "nearest-mipmap-nearest": glMipFilter("nearest", "nearest"),
        "nearest-mipmap-linear": glMipFilter("nearest", "linear"),
        "linear-mipmap-nearest": glMipFilter("linear", "nearest"),
        "linear-mipmap-linear": glMipFilter("linear", "linear"),
      };
      if (spelling in table) return table[spelling];
      const parts = /^(nearest|linear)-mipmap-(nearest|linear)$/.exec(spelling);
      return parts ? glMipFilter(parts[1], parts[2]) : undefined;
    };

    const THREE_ID_ENUM: Record<number, number> = {
      1000: GL_REPEAT,
      1001: GL_CLAMP_TO_EDGE,
      1002: GL_MIRRORED_REPEAT,
      1003: GL_NEAREST,
      1004: GL_NEAREST_MIPMAP_NEAREST,
      1005: glMipFilter("nearest", "linear"),
      1006: GL_LINEAR,
      1007: glMipFilter("linear", "nearest"),
      1008: glMipFilter("linear", "linear"),
    };

    const rows = docRows();
    for (const name of [
      "RepeatWrapping",
      "ClampToEdgeWrapping",
      "MirroredRepeatWrapping",
      "NearestFilter",
      "LinearFilter",
      "NearestMipmapNearestFilter",
      "NearestMipMapNearestFilter",
      "NearestMipmapLinearFilter",
      "NearestMipMapLinearFilter",
      "LinearMipmapNearestFilter",
      "LinearMipMapNearestFilter",
      "LinearMipmapLinearFilter",
      "LinearMipMapLinearFilter",
    ]) {
      const row = rows.get(name)!;
      const [spelling] = quotedMembers(row.fourJSValue);
      const r187 = values[name] as number;
      expect(fourJSEnum(spelling)).toBe(THREE_ID_ENUM[r187]);
    }
  });

  it("records mapped and no-equivalent counts that sum to 211", () => {
    const rows = docRows();
    let mapped = 0;
    for (const row of rows.values()) {
      if (row.fourJSName !== "no equivalent") mapped++;
    }
    const absent = rows.size - mapped;
    expect(mapped).toBe(156);
    expect(absent).toBe(55);
  });

  it("reserves REVISION for the pinned compatibility constants file", () => {
    expect(native.has("REVISION")).toBe(false);
    expect([...revisions]).toEqual([[join(compatDir, "constants.ts"), "187"]]);
  });

  it('documents LinearSRGBColorSpace as "linear", not three\'s "srgb-linear"', () => {
    const row = docRows().get("LinearSRGBColorSpace")!;
    const { source } = readPkgSource(row.fourJSName.slice(1, -1));
    const members = typeUnionMembers(source, "ColorSpace");
    expect(members?.has("linear")).toBe(true);
    expect(members?.has("srgb-linear")).toBe(false);
    expect(quotedMembers(row.fourJSValue)).toEqual(["linear"]);
  });

  it("does not treat export type or type-only re-exports as value constants", () => {
    const source = `
export type CullFaceNone = 0;
export type { REVISION } from "./rev.js";
export { type TimestampQuery } from "./c.js";
const Hidden = 3;
export { Hidden };
export const Visible = 4;
`;
    const bindings = collectLiteralBindings(source);
    expect(bindings.has("CullFaceNone")).toBe(false);
    expect(bindings.has("REVISION")).toBe(false);
    expect(bindings.has("TimestampQuery")).toBe(false);
    expect(bindings.get("Hidden")).toBe(3);
    expect(bindings.get("Visible")).toBe(4);
  });
});
