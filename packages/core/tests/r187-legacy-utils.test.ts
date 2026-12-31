import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { recorded } from "../../../tools/reference/recorded.mjs";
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
 * Legacy-utility audit of the `three@0.187.0` core bundle against
 * [R187-LEGACY-UTILS.md](../../../docs/R187-LEGACY-UTILS.md) (#1406b).
 *
 * The recorded row set was derived from that package, never hand-copied: the
 * `three` route's runtime exports come from `build/three.module.js` — the same
 * bundle `node tools/docs/three-parity-inventory.mjs --json` enumerates for
 * that route — without the 211 `src/constants.js` bindings of the #1406a
 * audit and without classes. The deprecated names come from the `@deprecated`
 * docblocks in its `src` tree. A helper that exists on only one side is a row,
 * not a skip: mapped rows must resolve to real fourJS exports and are
 * exercised against recorded r187 results where a value or function
 * exists on both sides; `no equivalent` rows are checked against a fourJS
 * export scan that follows re-exports and ignores whether an export is a type
 * or a value.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!exists(join(repoRoot, "docs/R187-LEGACY-UTILS.md"))) {
  const parent = dirname(repoRoot);
  expect(parent, "repository root with the audit doc").not.toBe(repoRoot);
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

const recording = recorded(import.meta.url);

/**
 * Runtime kind, declaring module and `@deprecated` state of each audited r187
 * export. Two names have more than one module-level declaration in `src`.
 */
const { helpers, deprecated } =
  recording<Record<"helpers" | "deprecated", Record<string, string[]>>>(
    "exports",
  );
const shapes = { ...helpers, ...deprecated };
const helperNames = Object.keys(helpers);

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

describe("r187 legacy utility audit", () => {
  it("has a doc row for every derived name and no stale row", () => {
    const rows = auditRows();
    expect([...rows.keys()].sort()).toEqual(
      [...helperNames, "Clock", "Source"].sort(),
    );
  });

  it("records the derived runtime shape and declaring module for every row", () => {
    const rows = auditRows();
    for (const name of [...helperNames, "Clock", "Source"]) {
      expect(shapes[name], `r187 shape of ${name}`).toContain(
        rows.get(name)!.shape,
      );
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
    const r187 = recording.inOrder("MathUtils on every mapped member at fixed");

    expect(MathUtils.DEG2RAD).toBe(r187("DEG2RAD"));
    expect(MathUtils.RAD2DEG).toBe(r187("RAD2DEG"));
    expect(MathUtils.clamp(7, 0, 5)).toBe(5);
    expect(MathUtils.clamp(-3, 0, 5)).toBe(0);
    expect(MathUtils.euclideanModulo(-1, 4)).toBe(3);
    expect(MathUtils.mapLinear(3, 0, 10, -5, 5)).toBe(-2);
    expect(MathUtils.inverseLerp(4, 8, 6)).toBe(0.5);
    expect(MathUtils.inverseLerp(4, 4, 6)).toBe(0);
    expect(MathUtils.lerp(4, 8, 0.25)).toBe(5);
    expect(MathUtils.damp(10, 2, 3, 0.5)).toBe(r187("damp"));
    expect(MathUtils.pingpong(3.5, 2)).toBe(0.5);
    expect(MathUtils.smoothstep(0.4, 0, 1)).toBe(r187("smoothstep"));
    expect(MathUtils.smootherstep(0.6, 0, 1)).toBe(r187("smootherstep"));
    expect(MathUtils.degToRad(90)).toBe(r187("degToRad"));
    expect(MathUtils.radToDeg(Math.PI / 2)).toBe(90);
    expect(MathUtils.isPowerOfTwo(1024)).toBe(true);
    expect(MathUtils.isPowerOfTwo(96)).toBe(false);
    expect(MathUtils.ceilPowerOfTwo(1000)).toBe(1024);
    expect(MathUtils.floorPowerOfTwo(1000)).toBe(512);

    const byte = new Uint8Array(1);
    const float = new Float32Array(1);
    expect(MathUtils.normalize(3, byte)).toBe(765);
    expect(MathUtils.normalize(0.5, float)).toBe(0.5);
    expect(MathUtils.denormalize(200, byte)).toBe(r187("denormalize"));
    expect(MathUtils.denormalize(0.25, float)).toBe(0.25);

    expect("randInt" in MathUtils).toBe(false);
    expect("randFloat" in MathUtils).toBe(false);
    expect("randFloatSpread" in MathUtils).toBe(false);
    expect(fourJSExporters("randInt")).toEqual([]);
    expect(fourJSExporters("randFloat")).toEqual([]);
    expect(fourJSExporters("randFloatSpread")).toEqual([]);
  });

  it("compares the r187 global random stream bit-for-bit with a fourJS Mulberry32 stream", () => {
    const r187 = recording.inOrder("global random stream bit-for-bit with");

    const stream = createMulberry32(1234567);
    expect(stream.nextFloat01()).toBe(r187("seededRandom"));
    for (let index = 0; index < 8; index++) {
      expect(stream.nextFloat01()).toBe(r187("ThreeMathUtils.seededRandom"));
    }
  });

  it("compares setQuaternionFromProperEuler for all six proper orders", () => {
    const r187 = recording.inOrder("setQuaternionFromProperEuler for all six");

    const angles = [0.3, 0.8, 1.1];
    const orders = ["XYX", "YZY", "ZXZ", "XZX", "YXY", "ZYZ"] as const;
    for (const order of orders) {
      const four = new Quaternion();
      setQuaternionFromProperEuler(
        four,
        angles[0],
        angles[1],
        angles[2],
        order,
      );
      expect([four.x, four.y, four.z, four.w], `order ${order}`).toEqual(
        r187("reference"),
      );
    }
  });

  it("generates v4-shaped UUIDs like r187, but deterministically", () => {
    const seeded = sampleUuid(createMulberry32(7));
    expect(UUID_PATTERN.test(seeded)).toBe(true);
    expect(sampleUuid(createMulberry32(7))).toBe(seeded);
  });

  it("carries all eight ColorManagement members over and agrees on the colour spaces", () => {
    const r187 = recording.inOrder("carries all eight ColorManagement members");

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
    // r187 names the same space "srgb-linear".
    expect(four.workingColorSpace).toBe("linear");
    for (const [threeSpace, fourSpace] of [
      ["srgb", "srgb"],
      ["srgb-linear", "linear"],
    ] as const) {
      expect(four.getTransfer(fourSpace), `getTransfer(${threeSpace})`).toBe(
        r187("getTransfer"),
      );
      expect(
        [...four.getPrimaries(fourSpace)],
        `getPrimaries(${threeSpace})`,
      ).toEqual(r187("value"));
      expect(
        [...four.getLuminanceCoefficients(fourSpace)],
        `getLuminanceCoefficients(${threeSpace})`,
      ).toEqual(r187("coefficients"));
      expect(
        four.getToneMappingMode(fourSpace),
        `getToneMappingMode(${threeSpace})`,
      ).toBe(r187("getToneMappingMode"));
    }
    // r187 also reports "linear" for an unnamed space.
    expect(four.getTransfer("")).toBe("linear");
    expect(four.getTransfer("display-p3")).toBe("srgb");
  });

  function float64Order(value: number): bigint {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    const bits = view.getBigUint64(0);
    const magnitude = bits & BigInt("0x7fffffffffffffff");
    return bits >> BigInt(63) === BigInt(1) ? -magnitude : magnitude;
  }

  /** Different Math.pow (libm) implementations can differ by one Float64 ULP. */
  function expectWithinOneUlp(
    actual: readonly number[],
    expected: unknown,
  ): void {
    expect(Array.isArray(expected)).toBe(true);
    const reference = expected as readonly number[];
    expect(actual).toHaveLength(reference.length);
    actual.forEach((value, index) => {
      const other = reference[index];
      expect(typeof other).toBe("number");
      expect(Number.isFinite(value)).toBe(true);
      expect(Number.isFinite(other)).toBe(true);
      if (value === 0 && other === 0) expect(value).toBe(other);
      const a = float64Order(value);
      const b = float64Order(other);
      const distance = a > b ? a - b : b - a;
      expect(
        distance <= BigInt(1),
        "component " +
          index +
          ": " +
          value +
          " differs from " +
          other +
          " by " +
          distance +
          " ULP",
      ).toBe(true);
    });
  }

  it("compares sRGB decode and encode conversions within one ULP against r187", () => {
    const r187 = recording.inOrder(
      "sRGB decode and encode conversions exactly",
    );

    const four = new ColorManagement();
    const grid = [0, 0.001, 0.04045, 0.0405, 0.5, 1];
    for (const value of grid) {
      const decoded: ColorRGB = four.colorSpaceToWorking(
        [value, value, value],
        "srgb",
      );
      expectWithinOneUlp(decoded, r187("reference"));
    }
    for (const value of grid) {
      const encoded: ColorRGB = four.workingToColorSpace(
        [value, value, value],
        "srgb",
      );
      expectWithinOneUlp(encoded, r187("reference 2"));
    }
  });

  it("maps the r187 console helpers to fourJS dev warnings, which warn once per key", () => {
    const rows = auditRows();
    expect(parseReference(rows.get("warn")!.fourJSName).identifier).toBe(
      "devWarn",
    );
    expect(parseReference(rows.get("warnOnce")!.fourJSName).identifier).toBe(
      "devWarnOnce",
    );
    // r187 forwards ("warn", "THREE.parity: warn", ...params) to its console
    // function, and warnOnce drops the repeated message.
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

  it("parses every MathUtils member row against the r187 member set", () => {
    const names = recording<string[]>("MathUtils members").sort();
    expect([...memberRows().keys()].sort()).toEqual(names);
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
