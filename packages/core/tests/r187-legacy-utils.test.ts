import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { Clock } from "three/src/core/Clock.js";
import { Cache } from "three/src/loaders/Cache.js";
import { LoadingManager } from "three/src/loaders/LoadingManager.js";
import { Color } from "three/src/math/Color.js";
import { ColorManagement as ThreeColorManagement } from "three/src/math/ColorManagement.js";
import { MathUtils as ThreeMathUtils } from "three/src/math/MathUtils.js";
import { Vector3 } from "three/src/math/Vector3.js";
import { Quaternion as ThreeQuaternion } from "three/src/math/Quaternion.js";
import { ShaderChunk } from "three/src/renderers/shaders/ShaderChunk.js";
import { ShaderLib } from "three/src/renderers/shaders/ShaderLib.js";
import { UniformsLib } from "three/src/renderers/shaders/UniformsLib.js";
import { UniformsUtils as ThreeUniformsUtils } from "three/src/renderers/shaders/UniformsUtils.js";
import { WebGLUtils as ThreeWebGLUtils } from "three/src/renderers/webgl/WebGLUtils.js";
import { Source, TextureSource } from "three/src/textures/TextureSource.js";
import {
  createCanvasElement,
  error as threeError,
  getConsoleFunction,
  log as threeLog,
  setConsoleFunction,
  warn as threeWarn,
  warnOnce as threeWarnOnce,
} from "three/src/utils.js";
import * as THREE_CONSTANTS from "three/src/constants.js";

import {
  ColorManagement,
  ColorRGB,
  MathUtils,
  Quaternion,
  createMulberry32,
  sampleUuid,
  setQuaternionFromProperEuler,
} from "@fourjs/math";

import { devWarn, devWarnOnce, resetDevWarnings } from "../src/dev.js";

/**
 * Legacy-utility audit of the pinned `three@0.187.0` core bundle against
 * [R187-LEGACY-UTILS.md](../../../docs/R187-LEGACY-UTILS.md) (#1406b).
 *
 * The row set is derived from the installed package, never hand-copied: the
 * `three` route's runtime exports are read from
 * `node_modules/three/build/three.module.js` — the same bundle
 * `node tools/docs/three-parity-inventory.mjs --json` enumerates for that
 * route — the 211 `src/constants.js` bindings of the #1406a audit are
 * subtracted, the remaining exports are classified by runtime shape into
 * classes and module-level helpers, and the deprecated names are derived from
 * the `@deprecated` docblocks in the pinned `src` tree. A helper that exists
 * on only one side is a row, not a skip: mapped rows must resolve to real
 * fourJS exports and are exercised against r187 where a value or function
 * exists on both sides; `no equivalent` rows are checked against a fourJS
 * export scan that follows re-exports and ignores whether an export is a type
 * or a value.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!(
  exists(join(repoRoot, "docs/R187-LEGACY-UTILS.md")) &&
  exists(join(repoRoot, "node_modules/three/package.json"))
)) {
  const parent = dirname(repoRoot);
  expect(
    parent,
    "repository root with the audit doc and an installed three package",
  ).not.toBe(repoRoot);
  repoRoot = parent;
}

interface AuditRow {
  shape: string;
  fourJSName: string;
  fourJSValue: string;
}

interface MemberRow {
  fourJSName: string;
  check: string;
}

const ROW_PATTERN =
  /^\|[ \t]*`([A-Za-z_$][\w$]*)`[ \t]*\|[ \t]*`([^`]*)`[ \t]*\|[ \t]*(.+?)[ \t]*\|[ \t]*(.+)[ \t]*\|$/gm;

const MEMBER_ROW_PATTERN =
  /^\|[ \t]*`([A-Za-z_$][\w$]*)`[ \t]*\|[ \t]*(.+?)[ \t]*\|[ \t]*(.+)[ \t]*\|$/gm;

const DOC = "docs/R187-LEGACY-UTILS.md";

function exists(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

function docText(): string {
  return readFileSync(join(repoRoot, DOC), "utf8");
}

function section(text: string, heading: string): string {
  const start = text.indexOf(`## ${heading}`);
  expect(start, `section "${heading}" in ${DOC}`).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start + 2 + heading.length);
  const next = rest.indexOf("\n## ");
  return next === -1 ? rest : rest.slice(0, next);
}

function auditRows(): Map<string, AuditRow> {
  const rows = new Map<string, AuditRow>();
  for (const [, name, shape, fourJSName, fourJSValue] of section(
    docText(),
    "Module-level helpers",
  ).matchAll(ROW_PATTERN)) {
    expect(rows.has(name), `duplicate row for ${name}`).toBe(false);
    rows.set(name, {
      shape,
      fourJSName: fourJSName.trim(),
      fourJSValue: fourJSValue.trim(),
    });
  }
  return rows;
}

function memberRows(): Map<string, MemberRow> {
  const rows = new Map<string, MemberRow>();
  for (const [, member, fourJSName, check] of section(
    docText(),
    "MathUtils member by member",
  ).matchAll(MEMBER_ROW_PATTERN)) {
    expect(rows.has(member), `duplicate member row for ${member}`).toBe(false);
    rows.set(member, { fourJSName: fourJSName.trim(), check: check.trim() });
  }
  return rows;
}

/** The `three` route's runtime exports, from the bundle the inventory CLI reads. */
const bundlePath: string = pathToFileURL(
  join(repoRoot, "node_modules/three/build/three.module.js"),
).href;
const bundle = (await import(bundlePath)) as Record<string, unknown>;

const constantNames = new Set(Object.keys(THREE_CONSTANTS));

/** Class declarations compile to functions spelled `class` in the r187 build. */
function isClassLike(value: unknown): boolean {
  return typeof value === "function" && /^class[\s{]/.test(String(value));
}

function runtimeKind(value: unknown): string {
  if (typeof value === "function") {
    return isClassLike(value) ? "class" : "function";
  }
  if (value !== null && typeof value === "object") {
    const proto: object | null = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) return "object";
    const ctor = (proto as { constructor?: { name?: string } }).constructor;
    return `instance of ${ctor?.name ?? "Object"}`;
  }
  throw new Error(`Unexpected export shape for the audit: ${String(value)}`);
}

interface Declaration {
  file: string;
  deprecated: boolean;
  release: string | null;
}

/**
 * Module-level declarations across the pinned `src` tree, each with the
 * `@deprecated` state (and recorded r-release) of its preceding docblock.
 */
const declarations = new Map<string, Declaration[]>();

function scanDeclarations(dir: string): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      scanDeclarations(path);
      continue;
    }
    if (!name.endsWith(".js")) continue;
    const text = readFileSync(path, "utf8");
    for (const match of text.matchAll(
      /^(?:export\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
    )) {
      const declared = match[1];
      const before = text.slice(Math.max(0, match.index - 800), match.index);
      const blockEnd = before.lastIndexOf("*/");
      const blockStart =
        blockEnd === -1 ? -1 : before.lastIndexOf("/*", blockEnd);
      const docblock =
        blockStart === -1 ? "" : before.slice(blockStart, blockEnd + 2);
      const release = /@deprecated[^*]*?r(\d{3})/.exec(docblock)?.[0] ?? null;
      const entry: Declaration = {
        file: pinnedSourcePath(path),
        deprecated: /@deprecated/.test(docblock),
        release: release === null ? null : /r(\d{3})/.exec(release)![0],
      };
      const list = declarations.get(declared) ?? [];
      list.push(entry);
      declarations.set(declared, list);
    }
  }
}

function pinnedSourcePath(path: string): string {
  const prefix = "node_modules/three/";
  const at = path.indexOf(prefix);
  return path.slice(at + prefix.length).replaceAll("\\", "/");
}

scanDeclarations(join(repoRoot, "node_modules/three/src"));

function declarationOf(name: string, file: string): Declaration {
  const list = declarations.get(name) ?? [];
  const found = list.find((entry) => entry.file === file);
  expect(
    found,
    `${file} should declare a module-level ${name} (candidates: ${list.map((d) => d.file).join(", ") || "none"})`,
  ).toBeDefined();
  return found!;
}

const helperNames = Object.keys(bundle)
  .filter((name) => !constantNames.has(name) && !isClassLike(bundle[name]))
  .sort();

const deprecatedNames = Object.keys(bundle)
  .filter((name) =>
    (declarations.get(name) ?? []).some((entry) => entry.deprecated),
  )
  .sort();

/** Exported names of one fourJS package, following re-exports, ignoring export type. */
function packageExports(pkg: string): Set<string> {
  const names = new Set<string>();
  const visited = new Set<string>();
  const queue = [join(repoRoot, "packages", pkg, "src", "index.ts")];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (visited.has(file) || !exists(file)) continue;
    visited.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(
      /export\s+(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function|const|class|interface|type|enum|let|var)\s+([A-Za-z_$][\w$]*)/g,
    )) {
      names.add(match[1]);
    }
    for (const match of source.matchAll(
      /export\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/g,
    )) {
      for (const spec of match[1].split(",")) {
        const trimmed = spec.trim();
        if (!trimmed) continue;
        const [orig, alias] = trimmed.split(/\s+as\s+/);
        names.add((alias ?? orig).trim());
      }
      if (match[2]) {
        const target = resolveSibling(file, match[2]);
        if (target) queue.push(target);
      }
    }
    for (const match of source.matchAll(
      /export\s+\*\s+from\s*["']([^"']+)["']/g,
    )) {
      const target = resolveSibling(file, match[1]);
      if (target) queue.push(target);
    }
  }
  return names;
}

function resolveSibling(fromFile: string, specifier: string): string | null {
  const bare = specifier.replace(/\.js$/u, "");
  for (const candidate of [`${bare}.ts`, `${bare}.tsx`, `${bare}.js`]) {
    const path = join(dirname(fromFile), candidate);
    if (exists(path) && !statSync(path).isDirectory()) return path;
  }
  return null;
}

const packageExportCache = new Map<string, Set<string>>();
function exportsOf(pkg: string): Set<string> {
  let names = packageExportCache.get(pkg);
  if (!names) {
    names = packageExports(pkg);
    packageExportCache.set(pkg, names);
  }
  return names;
}

const allFourJSExports = new Map<string, string[]>();
function fourJSExporters(name: string): string[] {
  const cached = allFourJSExports.get(name);
  if (cached) return cached;
  const found: string[] = [];
  for (const pkg of readdirSync(join(repoRoot, "packages")).sort()) {
    if (!exists(join(repoRoot, "packages", pkg, "src", "index.ts"))) continue;
    if (exportsOf(pkg).has(name)) found.push(pkg);
  }
  allFourJSExports.set(name, found);
  return found;
}

function parseReference(cell: string): { file: string; identifier: string } {
  const match = /^`([^`]+)`$/.exec(cell);
  expect(match, `fourJS reference format in ${cell}`).not.toBeNull();
  const reference = match![1];
  const at = reference.indexOf("#");
  expect(at, `identifier separator in ${reference}`).toBeGreaterThan(0);
  return {
    file: join(repoRoot, reference.slice(0, at)),
    identifier: reference.slice(at + 1),
  };
}

function declaresIdentifier(file: string, identifier: string): boolean {
  const text = readFileSync(file, "utf8");
  return new RegExp(
    `(?:function|class|const|interface|type|enum)\\s+${identifier}\\b`,
  ).test(text);
}

function packageOf(referenceCell: string): string {
  return referenceCell
    .slice(1, referenceCell.indexOf("/src"))
    .replace(/^packages\//, "");
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type ConsoleHook = Parameters<typeof setConsoleFunction>[0];

describe("r187 legacy utility audit", () => {
  it("derives the helper and deprecated row sets from the installed bundle", () => {
    expect(helperNames).toHaveLength(16);
    expect(helperNames).toEqual(
      [
        "Cache",
        "ColorManagement",
        "DefaultLoadingManager",
        "MathUtils",
        "ShaderChunk",
        "ShaderLib",
        "UniformsLib",
        "UniformsUtils",
        "WebGLUtils",
        "createCanvasElement",
        "error",
        "getConsoleFunction",
        "log",
        "setConsoleFunction",
        "warn",
        "warnOnce",
      ].sort(),
    );
    const deprecatedOutsideConstants = deprecatedNames.filter(
      (name) => !constantNames.has(name),
    );
    expect(deprecatedOutsideConstants).toEqual(["Clock", "Source"]);
    expect(deprecatedNames.filter((name) => constantNames.has(name))).toEqual([
      "PCFSoftShadowMap",
    ]);
  });

  it("has a doc row for every derived name and no stale row", () => {
    const rows = auditRows();
    expect([...rows.keys()].sort()).toEqual(
      [...helperNames, "Clock", "Source"].sort(),
    );
  });

  it("records the derived runtime shape and declaring module for every row", () => {
    const rows = auditRows();
    for (const name of [...helperNames, "Clock", "Source"]) {
      const row = rows.get(name)!;
      const kind = runtimeKind(bundle[name]);
      const declaration = declarationOf(name, row.shape.split(" · ")[1] ?? "");
      const expected = declaration.deprecated
        ? `${kind} · ${declaration.file} · deprecated ${declaration.release}`
        : `${kind} · ${declaration.file}`;
      expect(row.shape, `r187 shape of ${name}`).toBe(expected);
    }
  });

  it("maps exactly twelve rows and records a reason on every no-equivalent row", () => {
    const rows = auditRows();
    const mapped = [...rows.entries()]
      .filter(([, row]) => row.fourJSName !== "no equivalent")
      .map(([name]) => name);
    expect(mapped.sort()).toEqual(
      [
        "Clock",
        "createCanvasElement",
        "error",
        "getConsoleFunction",
        "setConsoleFunction",
        "log",
        "ColorManagement",
        "MathUtils",
        "Source",
        "UniformsUtils",
        "warn",
        "warnOnce",
      ].sort(),
    );
    for (const [name, row] of rows) {
      if (row.fourJSName === "no equivalent") {
        expect(row.fourJSValue.length, `reason for ${name}`).toBeGreaterThan(0);
      }
    }
  });

  it("resolves every mapped fourJS cell to a real fourJS export", () => {
    const rows = auditRows();
    for (const [name, row] of rows) {
      if (row.fourJSName === "no equivalent") continue;
      const { file, identifier } = parseReference(row.fourJSName);
      expect(
        declaresIdentifier(file, identifier),
        `${identifier} declared in ${row.fourJSName} (row ${name})`,
      ).toBe(true);
      expect(
        exportsOf(packageOf(row.fourJSName)).has(identifier),
        `${identifier} exported from @fourjs/${packageOf(row.fourJSName)} (row ${name})`,
      ).toBe(true);
    }
  });

  it('rejects a "no equivalent" row when the fourJS export scan finds the name', () => {
    const rows = auditRows();
    for (const [name, row] of rows) {
      if (row.fourJSName !== "no equivalent") continue;
      expect(
        fourJSExporters(name),
        `${name} is exported by fourJS but documented as no equivalent`,
      ).toEqual([]);
    }
  });

  it("never exports the deprecated Source alias it maps to TextureSource", () => {
    expect(fourJSExporters("Source")).toEqual([]);
    const row = auditRows().get("Source")!;
    expect(parseReference(row.fourJSName).identifier).toBe("TextureSource");
  });

  it("cross-checks the one deprecated constant against the #1406a table", () => {
    const line = readFileSync(join(repoRoot, "docs/R187-CONSTANTS.md"), "utf8")
      .split("\n")
      .find((entry) => entry.startsWith("| `PCFSoftShadowMap`"));
    expect(line, "PCFSoftShadowMap row in R187-CONSTANTS.md").toBeDefined();
    expect(line).toContain("Deprecated since r186");
  });

  it("agrees with r187 MathUtils on every mapped member at fixed inputs", () => {
    expect(MathUtils.DEG2RAD).toBe(ThreeMathUtils.DEG2RAD);
    expect(MathUtils.RAD2DEG).toBe(ThreeMathUtils.RAD2DEG);
    expect(MathUtils.clamp(7, 0, 5)).toBe(ThreeMathUtils.clamp(7, 0, 5));
    expect(MathUtils.clamp(-3, 0, 5)).toBe(ThreeMathUtils.clamp(-3, 0, 5));
    expect(MathUtils.euclideanModulo(-1, 4)).toBe(
      ThreeMathUtils.euclideanModulo(-1, 4),
    );
    expect(MathUtils.mapLinear(3, 0, 10, -5, 5)).toBe(
      ThreeMathUtils.mapLinear(3, 0, 10, -5, 5),
    );
    expect(MathUtils.inverseLerp(4, 8, 6)).toBe(
      ThreeMathUtils.inverseLerp(4, 8, 6),
    );
    expect(MathUtils.inverseLerp(4, 4, 6)).toBe(
      ThreeMathUtils.inverseLerp(4, 4, 6),
    );
    expect(MathUtils.lerp(4, 8, 0.25)).toBe(ThreeMathUtils.lerp(4, 8, 0.25));
    expect(MathUtils.damp(10, 2, 3, 0.5)).toBe(
      ThreeMathUtils.damp(10, 2, 3, 0.5),
    );
    expect(MathUtils.pingpong(3.5, 2)).toBe(ThreeMathUtils.pingpong(3.5, 2));
    expect(MathUtils.smoothstep(0.4, 0, 1)).toBe(
      ThreeMathUtils.smoothstep(0.4, 0, 1),
    );
    expect(MathUtils.smootherstep(0.6, 0, 1)).toBe(
      ThreeMathUtils.smootherstep(0.6, 0, 1),
    );
    expect(MathUtils.degToRad(90)).toBe(ThreeMathUtils.degToRad(90));
    expect(MathUtils.radToDeg(Math.PI / 2)).toBe(
      ThreeMathUtils.radToDeg(Math.PI / 2),
    );
    expect(MathUtils.isPowerOfTwo(1024)).toBe(
      ThreeMathUtils.isPowerOfTwo(1024),
    );
    expect(MathUtils.isPowerOfTwo(96)).toBe(ThreeMathUtils.isPowerOfTwo(96));
    expect(MathUtils.ceilPowerOfTwo(1000)).toBe(
      ThreeMathUtils.ceilPowerOfTwo(1000),
    );
    expect(MathUtils.floorPowerOfTwo(1000)).toBe(
      ThreeMathUtils.floorPowerOfTwo(1000),
    );

    const byte = new Uint8Array(1);
    const float = new Float32Array(1);
    expect(MathUtils.normalize(3, byte)).toBe(
      ThreeMathUtils.normalize(3, byte),
    );
    expect(MathUtils.normalize(0.5, float)).toBe(
      ThreeMathUtils.normalize(0.5, float),
    );
    expect(MathUtils.denormalize(200, byte)).toBe(
      ThreeMathUtils.denormalize(200, byte),
    );
    expect(MathUtils.denormalize(0.25, float)).toBe(
      ThreeMathUtils.denormalize(0.25, float),
    );

    expect("randInt" in MathUtils).toBe(false);
    expect("randFloat" in MathUtils).toBe(false);
    expect("randFloatSpread" in MathUtils).toBe(false);
    expect(fourJSExporters("randInt")).toEqual([]);
    expect(fourJSExporters("randFloat")).toEqual([]);
    expect(fourJSExporters("randFloatSpread")).toEqual([]);
  });

  it("compares the r187 global random stream bit-for-bit with a fourJS Mulberry32 stream", () => {
    const stream = createMulberry32(1234567);
    expect(ThreeMathUtils.seededRandom(1234567)).toBe(stream.nextFloat01());
    for (let index = 0; index < 8; index++) {
      expect(ThreeMathUtils.seededRandom()).toBe(stream.nextFloat01());
    }
  });

  it("compares setQuaternionFromProperEuler for all six proper orders", () => {
    const angles = [0.3, 0.8, 1.1];
    const orders = ["XYX", "YZY", "ZXZ", "XZX", "YXY", "ZYZ"] as const;
    for (const order of orders) {
      const reference = new ThreeQuaternion();
      ThreeMathUtils.setQuaternionFromProperEuler(
        reference,
        angles[0],
        angles[1],
        angles[2],
        order,
      );
      const four = new Quaternion();
      setQuaternionFromProperEuler(
        four,
        angles[0],
        angles[1],
        angles[2],
        order,
      );
      expect([four.x, four.y, four.z, four.w], `order ${order}`).toEqual([
        reference.x,
        reference.y,
        reference.z,
        reference.w,
      ]);
    }
  });

  it("compares UUID generation: v4 shape on both sides, determinism only in fourJS", () => {
    expect(UUID_PATTERN.test(ThreeMathUtils.generateUUID())).toBe(true);
    expect(UUID_PATTERN.test(ThreeMathUtils.generateUUID())).toBe(true);
    expect(ThreeMathUtils.generateUUID()).not.toBe(
      ThreeMathUtils.generateUUID(),
    );
    const seeded = sampleUuid(createMulberry32(7));
    expect(UUID_PATTERN.test(seeded)).toBe(true);
    expect(sampleUuid(createMulberry32(7))).toBe(seeded);
  });

  it("carries all eight ColorManagement members over and agrees on the colour spaces", () => {
    /**
     * `@types/three@0.187.0` predates r187's `getToneMappingMode`; the member
     * exists at runtime, so it is read through a structural widening rather
     * than an `any` escape.
     */
    const threeWithToneMapping =
      ThreeColorManagement as typeof ThreeColorManagement & {
        getToneMappingMode(colorSpace: string): "standard" | "extended";
      };
    const four = new ColorManagement();
    for (const member of [
      "convert",
      "colorSpaceToWorking",
      "workingToColorSpace",
      "define",
      "getPrimaries",
      "getTransfer",
      "getToneMappingMode",
      "getLuminanceCoefficients",
    ] as const) {
      expect(typeof four[member], `ColorManagement.${member}`).toBe("function");
    }
    expect(ThreeColorManagement.workingColorSpace).toBe("srgb-linear");
    expect(four.workingColorSpace).toBe("linear");
    for (const [threeSpace, fourSpace] of [
      ["srgb", "srgb"],
      ["srgb-linear", "linear"],
    ] as const) {
      expect(
        ThreeColorManagement.getTransfer(threeSpace),
        `getTransfer(${threeSpace})`,
      ).toBe(four.getTransfer(fourSpace));
      expect(
        [...ThreeColorManagement.getPrimaries(threeSpace)],
        `getPrimaries(${threeSpace})`,
      ).toEqual([...four.getPrimaries(fourSpace)]);
      const coefficients = new Vector3();
      ThreeColorManagement.getLuminanceCoefficients(coefficients, threeSpace);
      expect(
        [coefficients.x, coefficients.y, coefficients.z],
        `getLuminanceCoefficients(${threeSpace})`,
      ).toEqual([...four.getLuminanceCoefficients(fourSpace)]);
      expect(
        threeWithToneMapping.getToneMappingMode(threeSpace),
        `getToneMappingMode(${threeSpace})`,
      ).toBe(four.getToneMappingMode(fourSpace));
    }
    expect(ThreeColorManagement.getTransfer("")).toBe("linear");
    expect(four.getTransfer("")).toBe("linear");
    expect(four.getTransfer("display-p3")).toBe("srgb");
  });

  it("compares sRGB decode and encode conversions exactly against r187", () => {
    const four = new ColorManagement();
    const grid = [0, 0.001, 0.04045, 0.0405, 0.5, 1];
    for (const value of grid) {
      const reference = new Color(value, value, value);
      ThreeColorManagement.colorSpaceToWorking(reference, "srgb");
      const decoded: ColorRGB = four.colorSpaceToWorking(
        [value, value, value],
        "srgb",
      );
      expect([reference.r, reference.g, reference.b]).toEqual(decoded);
    }
    for (const value of grid) {
      const reference = new Color(value, value, value);
      ThreeColorManagement.workingToColorSpace(reference, "srgb");
      const encoded: ColorRGB = four.workingToColorSpace(
        [value, value, value],
        "srgb",
      );
      expect([reference.r, reference.g, reference.b]).toEqual(encoded);
    }
  });

  it("routes r187 console helpers and fourJS dev warnings through comparable sinks", () => {
    const rows = auditRows();
    expect(parseReference(rows.get("warn")!.fourJSName).identifier).toBe(
      "devWarn",
    );
    expect(parseReference(rows.get("warnOnce")!.fourJSName).identifier).toBe(
      "devWarnOnce",
    );
    expect(getConsoleFunction()).toBeNull();
    const captured: string[] = [];
    const hook: ConsoleHook = (type, message, ...params) => {
      captured.push([type, message, ...params].join(" "));
    };
    setConsoleFunction(hook);
    expect(getConsoleFunction()).toBe(hook);
    threeWarn("parity: warn", "detail");
    threeWarnOnce("parity: once", "same");
    threeWarnOnce("parity: once", "same");
    threeLog("parity: log");
    threeError("parity: error");
    setConsoleFunction(() => {});
    expect(captured).toEqual([
      "warn THREE.parity: warn detail",
      "warn THREE.parity: once same",
      "log THREE.parity: log",
      "error THREE.parity: error",
    ]);

    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    devWarn("parity warn");
    expect(devWarnOnce("parity-key", "parity once")).toBe(true);
    expect(devWarnOnce("parity-key", "parity once")).toBe(false);
    expect(consoleWarn.mock.calls).toEqual([
      ["[fourJS] parity warn"],
      ["[fourJS] parity once"],
    ]);
    resetDevWarnings();
    expect(devWarnOnce("parity-key", "parity once")).toBe(true);
    expect(consoleWarn.mock.calls).toHaveLength(3);
    consoleWarn.mockRestore();
  });

  it("probes r187 utility behavior and limits on native equivalents", () => {
    expect(typeof ThreeWebGLUtils).toBe("function");
    expect(typeof createCanvasElement).toBe("function");

    expect(Cache.enabled).toBe(false);
    Cache.add("parity-key", 42);
    const disabled: unknown = Cache.get("parity-key");
    expect(disabled).toBeUndefined();
    Cache.enabled = true;
    Cache.add("parity-key", 42);
    const enabled: unknown = Cache.get("parity-key");
    expect(enabled).toBe(42);
    Cache.remove("parity-key");
    const removed: unknown = Cache.get("parity-key");
    expect(removed).toBeUndefined();
    Cache.add("parity-other", 7);
    Cache.clear();
    const cleared: unknown = Cache.get("parity-other");
    expect(cleared).toBeUndefined();
    Cache.enabled = false;

    const events: string[] = [];
    const manager = new LoadingManager();
    manager.onStart = (url, loaded, total) =>
      events.push(`onStart ${url} ${loaded}/${total}`);
    manager.onProgress = (url, loaded, total) =>
      events.push(`onProgress ${url} ${loaded}/${total}`);
    manager.onLoad = () => events.push("onLoad");
    manager.itemStart("a");
    manager.itemStart("b");
    manager.itemEnd("a");
    manager.itemEnd("b");
    expect(events).toEqual([
      "onStart a 0/1",
      "onProgress a 1/2",
      "onProgress b 2/2",
      "onLoad",
    ]);

    const uniforms = { u: { value: 7 } };
    const cloned = ThreeUniformsUtils.clone(uniforms);
    expect(cloned.u.value).toBe(7);
    expect(cloned.u).not.toBe(uniforms.u);
    const merged = ThreeUniformsUtils.merge([
      { a: { value: 1 } },
      { b: { value: 2 } },
    ]);
    expect(merged.a.value).toBe(1);
    expect(merged.b.value).toBe(2);

    expect(UniformsLib.common).toBeDefined();
    expect(typeof ShaderChunk.common).toBe("string");
    expect(ShaderChunk.common.length).toBeGreaterThan(0);
    expect(ShaderLib.basic).toBeDefined();
    expect(ShaderLib.basic.uniforms).toBeDefined();
    expect(typeof ShaderLib.basic.vertexShader).toBe("string");
  });

  it("records the deprecation warnings of the deprecated Clock and Source names", () => {
    const captured: string[] = [];
    const hook: ConsoleHook = (type, message) => {
      captured.push(`${type} ${message}`);
    };
    setConsoleFunction(hook);

    const clock = new Clock();
    expect(clock.autoStart).toBe(true);
    expect(typeof clock.getDelta()).toBe("number");
    expect(
      captured.some(
        (entry) => entry.includes("Clock") && entry.includes("deprecated"),
      ),
      captured.join(" | "),
    ).toBe(true);

    captured.length = 0;
    const source = new Source(null);
    expect(source.isSource).toBe(true);
    expect(source instanceof TextureSource).toBe(true);
    expect(
      captured.some(
        (entry) => entry.includes("Source") && entry.includes("TextureSource"),
      ),
      captured.join(" | "),
    ).toBe(true);
    setConsoleFunction(() => {});
  });

  it("parses every MathUtils member row against the runtime member set", () => {
    const members = Object.getOwnPropertyNames(ThreeMathUtils).sort();
    expect([...memberRows().keys()].sort()).toEqual(members);
  });

  it("resolves every mapped MathUtils member row to a real fourJS export", () => {
    const rows = memberRows();
    for (const [member, row] of rows) {
      expect(row.check.length, `check text for ${member}`).toBeGreaterThan(0);
      if (row.fourJSName === "no equivalent") {
        expect(member in MathUtils, `${member} in fourJS MathUtils`).toBe(
          false,
        );
        continue;
      }
      const { file, identifier } = parseReference(row.fourJSName);
      expect(
        declaresIdentifier(file, identifier),
        `${identifier} declared in ${row.fourJSName} (member ${member})`,
      ).toBe(true);
      expect(
        exportsOf(packageOf(row.fourJSName)).has(identifier),
        `${identifier} exported from @fourjs/${packageOf(row.fourJSName)} (member ${member})`,
      ).toBe(true);
      if (identifier === "MathUtils") {
        expect(member in MathUtils, `MathUtils.${member}`).toBe(true);
      }
    }
  });
});
