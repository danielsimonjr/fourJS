import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import { MathUtils as ThreeMathUtils } from "three/src/math/MathUtils.js";
import { Quaternion as ThreeQuaternion } from "three/src/math/Quaternion.js";
import * as THREE_CONSTANTS from "three/src/constants.js";

import {
  ColorManagement,
  MathUtils,
  Quaternion,
  setQuaternionFromProperEuler,
} from "@fourjs/math";

/**
 * Adversarial companion to `r187-legacy-utils.test.ts` (#1406b).
 *
 * The audit's own suite proves a row *resolves*: the named identifier is
 * declared in the named file and the package export scan sees it. That is a
 * presence proof, not an identity proof — it passes when a mapped cell names a
 * different live export, when a member cell points at the wrong function, and
 * when a `no equivalent` reason degrades to one character. It also samples each
 * r187 `MathUtils` member once at a symmetric input, so `inverseLerp` with its
 * arguments reversed, `isPowerOfTwo` without its `value > 0` guard,
 * `pingpong`'s declared default length, and `denormalize`'s `-1` floor all
 * survive it.
 *
 * Every case below was checked against a temporary mutation of the
 * implementation or of the doc, and fails there.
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

function exists(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

const DOC = "docs/R187-LEGACY-UTILS.md";

function section(heading: string): string {
  const text = readFileSync(join(repoRoot, DOC), "utf8");
  const start = text.indexOf(`## ${heading}`);
  expect(start, `section "${heading}" in ${DOC}`).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start + 2 + heading.length);
  const next = rest.indexOf("\n## ");
  return next === -1 ? rest : rest.slice(0, next);
}

interface Row {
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

function rows(): Map<string, Row> {
  const found = new Map<string, Row>();
  for (const [, name, shape, fourJSName, fourJSValue] of section(
    "Module-level helpers",
  ).matchAll(ROW_PATTERN)) {
    found.set(name, {
      shape,
      fourJSName: fourJSName.trim(),
      fourJSValue: fourJSValue.trim(),
    });
  }
  return found;
}

function memberRows(): Map<string, MemberRow> {
  const found = new Map<string, MemberRow>();
  for (const [, member, fourJSName, check] of section(
    "MathUtils member by member",
  ).matchAll(MEMBER_ROW_PATTERN)) {
    found.set(member, { fourJSName: fourJSName.trim(), check: check.trim() });
  }
  return found;
}

interface Reference {
  file: string;
  identifier: string;
}

function parseReference(cell: string): Reference {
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

/** How `file` declares `identifier`: as a runtime value, a type, or not at all. */
function declarationKind(
  file: string,
  identifier: string,
): "value" | "type" | "missing" {
  const text = readFileSync(file, "utf8");
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (
    new RegExp(
      `export\\s+(?:declare\\s+)?(?:async\\s+)?(?:function|class|const|let|var|enum)\\s+${escaped}\\b`,
    ).test(text)
  ) {
    return "value";
  }
  if (
    new RegExp(
      `export\\s+(?:declare\\s+)?(?:type|interface)\\s+${escaped}\\b`,
    ).test(text)
  ) {
    return "type";
  }
  return "missing";
}

const bundle = (await import(
  pathToFileURL(join(repoRoot, "node_modules/three/build/three.module.js")).href
)) as Record<string, unknown>;

const constantNames = new Set(Object.keys(THREE_CONSTANTS));

function isClassLike(value: unknown): boolean {
  return typeof value === "function" && /^class[\s{]/.test(String(value));
}

describe("r187 legacy utility audit — challenger", () => {
  /**
   * `inverseLerp(start, end, value)` is symmetric at the audit's only sample:
   * `(6 - 8) / (4 - 8)` and `(6 - 4) / (8 - 4)` are both `0.5`, so reversing
   * the subtraction passes. `isPowerOfTwo` is sampled at `1024` and `96` only,
   * so dropping its `value > 0` prefix (which makes `0` a power of two) passes.
   * `pingpong` is always called with an explicit length, so its declared
   * default is never read.
   */
  it("agrees with r187 on the MathUtils inputs the audit leaves symmetric or unsampled", () => {
    const divergences: string[] = [];
    const check = (label: string, three: unknown, four: unknown) => {
      if (!Object.is(three, four)) {
        divergences.push(
          `${label}: r187 ${String(three)} vs fourJS ${String(four)}`,
        );
      }
    };

    for (const [start, end, value] of [
      [0, 8, 2],
      [-4, 4, 1],
      [8, 0, 2],
      [4, -4, 1],
      [0, 0, 5],
      [1, 4, 2],
    ] as const) {
      check(
        `inverseLerp(${start},${end},${value})`,
        ThreeMathUtils.inverseLerp(start, end, value),
        MathUtils.inverseLerp(start, end, value),
      );
    }

    for (const value of [
      0,
      -1,
      -2,
      -1024,
      0.5,
      1,
      2,
      1024,
      2 ** 31,
      2 ** 40 + 1,
    ]) {
      check(
        `isPowerOfTwo(${value})`,
        ThreeMathUtils.isPowerOfTwo(value),
        MathUtils.isPowerOfTwo(value),
      );
    }

    for (const value of [3.5, 0, -1, 1, 2]) {
      check(
        `pingpong(${value})`,
        ThreeMathUtils.pingpong(value),
        MathUtils.pingpong(value),
      );
    }

    for (const [value, min, max] of [
      [0.5, 0.5, 0.5],
      [2, 0, 1],
      [-2, 0, 1],
      [0.75, 0.25, 1],
    ] as const) {
      for (const fn of ["smoothstep", "smootherstep"] as const) {
        check(
          `${fn}(${value},${min},${max})`,
          ThreeMathUtils[fn](value, min, max),
          MathUtils[fn](value, min, max),
        );
      }
    }

    for (const [low, high, value] of [
      [0, 1, 3],
      [1, 4, -1],
      [-4, -1, 2],
    ] as const) {
      check(
        `mapLinear(${value},${low},${high},${high},${low})`,
        ThreeMathUtils.mapLinear(value, low, high, high, low),
        MathUtils.mapLinear(value, low, high, high, low),
      );
    }

    expect(divergences).toEqual([]);
  });

  /**
   * `denormalize` keeps r187's `Math.max(value / scale, -1)` floor, which only
   * shows below `-1`; the audit samples `0.25` and `200` with `Float32Array`
   * (short-circuited) and `Uint8Array`. It never exercises `Uint16`, `Uint32`
   * or the signed arrays at all, so the scale table is untested per type.
   */
  it("agrees with r187 normalize/denormalize on every supported array type", () => {
    type ComponentArray =
      | Float32Array
      | Uint32Array
      | Uint16Array
      | Uint8Array
      | Uint8ClampedArray
      | Int32Array
      | Int16Array
      | Int8Array;
    const factories: Array<() => ComponentArray> = [
      () => new Float32Array(1),
      () => new Uint8Array(1),
      () => new Uint8ClampedArray(1),
      () => new Uint16Array(1),
      () => new Uint32Array(1),
      () => new Int8Array(1),
      () => new Int16Array(1),
      () => new Int32Array(1),
    ];
    const divergences: string[] = [];
    for (const make of factories) {
      const threeArray = make();
      const fourArray = make();
      for (const value of [-4, -1, -0.5, 0, 0.25, 0.5, 0.9, 1, 3]) {
        const threeNormalized = ThreeMathUtils.normalize(value, threeArray);
        const fourNormalized = MathUtils.normalize(value, fourArray);
        if (!Object.is(threeNormalized, fourNormalized)) {
          divergences.push(
            `normalize(${value}, ${threeArray.constructor.name}): r187 ${threeNormalized} vs fourJS ${fourNormalized}`,
          );
        }
        const threeDenormalized = ThreeMathUtils.denormalize(value, threeArray);
        const fourDenormalized = MathUtils.denormalize(value, fourArray);
        if (!Object.is(threeDenormalized, fourDenormalized)) {
          divergences.push(
            `denormalize(${value}, ${threeArray.constructor.name}): r187 ${threeDenormalized} vs fourJS ${fourDenormalized}`,
          );
        }
      }
    }
    expect(divergences).toEqual([]);
  });

  /**
   * A member row's fourJS cell is checked only for "declared and exported", so
   * a cell repointed at any other `packages/math` function — `clamp` at
   * `createMulberry32`, say — still resolves and still passes, though the row
   * still claims `MathUtils` carries the member.
   *
   * Three members legitimately map away from `MathUtils` (`generateUUID`,
   * `seededRandom`, `setQuaternionFromProperEuler`) and say so in their check
   * text. The invariant is therefore: a row carrying the plain
   * exact-agreement boilerplate must resolve to `MathUtils` itself, and every
   * row that resolves elsewhere must describe its divergence in the check
   * column rather than repeat the boilerplate.
   */
  it("requires the exact-agreement member rows to resolve to MathUtils itself", () => {
    const boilerplate = /^exact (value equality|agreement)/;
    const wrong: string[] = [];
    for (const [member, row] of memberRows()) {
      if (row.fourJSName === "no equivalent") continue;
      const reference = parseReference(row.fourJSName);
      const kind = declarationKind(reference.file, reference.identifier);
      const isBoilerplate = boilerplate.test(row.check);
      if (isBoilerplate && reference.identifier !== "MathUtils") {
        wrong.push(
          `${member}: "${row.check}" but resolves to ${reference.identifier}`,
        );
      }
      if (isBoilerplate && !(member in MathUtils)) {
        wrong.push(`${member}: no MathUtils.${member} to compare`);
      }
      if (kind === "missing") {
        wrong.push(`${member}: ${reference.identifier} not declared`);
      }
    }
    expect(
      wrong,
      "member rows that do not resolve to the named member",
    ).toEqual([]);
  });

  /**
   * The namespace rows are the ones where "maps to a real fourJS export" is a
   * claim about a *table of members*. Repointing `MathUtils` at
   * `ColorManagement` keeps the mapped-row count at six, keeps the reference
   * resolvable and keeps it exported; only a member-overlap check sees it.
   *
   * `ColorManagement` is the other shape: r187 exports a module singleton and
   * fourJS a class, so the row's own prose says "becomes a fourJS **class**".
   * The overlap check runs against an instance, which is where the members
   * actually live, and asserts the class claim in the cell matches.
   */
  it("points each mapped namespace row at a surface that carries r187's members", () => {
    const audit = rows();
    const mathRow = audit.get("MathUtils");
    expect(mathRow, "MathUtils row").toBeDefined();
    if (mathRow && mathRow.fourJSName !== "no equivalent") {
      const reference = parseReference(mathRow.fourJSName);
      expect(reference.identifier, "MathUtils identifier").toBe("MathUtils");
      const r187Members = Object.getOwnPropertyNames(
        bundle.MathUtils as object,
      ).filter((member) => !member.startsWith("_"));
      const carried = r187Members.filter((member) => member in MathUtils);
      const missing = r187Members.filter((member) => !(member in MathUtils));
      const table = memberRows();
      // Every r187 member fourJS does not carry must still have a member row
      // that explains why, and no member fourJS does carry may be called a
      // no-equivalent. This is what catches a namespace row repointed at a
      // different namespace: `ColorManagement` carries none of the 24, so all
      // 24 would have to read "no equivalent" — a doc edit the audit's
      // mapped-row count check never looks at.
      const unexplained = missing.filter((member) => !table.has(member));
      const mislabelled = carried.filter(
        (member) => table.get(member)?.fourJSName === "no equivalent",
      );
      expect(unexplained, "r187 MathUtils members with no member row").toEqual(
        [],
      );
      expect(
        mislabelled,
        "MathUtils members fourJS carries but doc declines",
      ).toEqual([]);
      expect(carried.length, "MathUtils members fourJS carries").toBe(
        r187Members.length - missing.length,
      );
    }

    const colorRow = audit.get("ColorManagement");
    expect(colorRow, "ColorManagement row").toBeDefined();
    if (colorRow && colorRow.fourJSName !== "no equivalent") {
      const reference = parseReference(colorRow.fourJSName);
      expect(reference.identifier, "ColorManagement identifier").toBe(
        "ColorManagement",
      );
      expect(colorRow.fourJSValue, "class claim").toMatch(/\bclass\b/i);
      const instance = new ColorManagement() as unknown as Record<
        string,
        unknown
      >;
      // The eight members the row enumerates must exist with r187's types.
      const documented = [
        "convert",
        "colorSpaceToWorking",
        "workingToColorSpace",
        "define",
        "getPrimaries",
        "getTransfer",
        "getToneMappingMode",
        "getLuminanceCoefficients",
      ];
      const r187 = bundle.ColorManagement as Record<string, unknown>;
      const lost = documented.filter(
        (member) =>
          typeof instance[member] !== "function" ||
          typeof r187[member] !== "function",
      );
      expect(lost, "documented ColorManagement members").toEqual([]);
    }
  });

  /**
   * r187's `ColorManagement` also exposes a mutable `spaces` registry, and the
   * row claims "all eight members carry over" while listing only the eight
   * functions. fourJS keeps the registry private behind `define`/`getSpace`,
   * which is a legitimate divergence — but the row's "three representational
   * divergences" list does not record it, so a reader comparing the two
   * surfaces cannot tell the registry is gone. This is the one assertion in
   * this file that fails against the current doc.
   */
  it("records every r187 ColorManagement member it does not carry", () => {
    const colorRow = rows().get("ColorManagement");
    expect(colorRow, "ColorManagement row").toBeDefined();
    if (!colorRow || colorRow.fourJSName === "no equivalent") return;
    const instance = new ColorManagement() as unknown as Record<
      string,
      unknown
    >;
    const r187 = bundle.ColorManagement as Record<string, unknown>;
    const unmentioned = Object.getOwnPropertyNames(r187)
      .filter((member) => !member.startsWith("_"))
      .filter(
        (member) =>
          !(member in instance) &&
          !new RegExp(`\\b${member}\\b`).test(colorRow.fourJSValue),
      );
    expect(
      unmentioned,
      "r187 ColorManagement members neither carried nor recorded as a divergence",
    ).toEqual([]);
  });

  /**
   * A deprecated-class row that maps to a fourJS *type* must say so, and one
   * that maps to a fourJS *value* must not claim a type alias. The audit reads
   * neither the declaration kind nor the prose, so `Clock` repointed at
   * `createTimeState` passes there while the cell still reads "the `Clock`
   * **type alias** of `TimeState` … no runtime surface".
   */
  it("keeps each mapped row's runtime claim consistent with its fourJS declaration kind", () => {
    const inconsistent: string[] = [];
    for (const [name, row] of rows()) {
      if (row.fourJSName === "no equivalent") continue;
      if (typeof bundle[name] === "undefined") continue;
      const reference = parseReference(row.fourJSName);
      const kind = declarationKind(reference.file, reference.identifier);
      const claimsTypeOnly = /type alias|no runtime surface|interface/i.test(
        row.fourJSValue,
      );
      if (kind === "type" && !claimsTypeOnly) {
        inconsistent.push(
          `${name}: type-only ${reference.identifier}, prose claims runtime`,
        );
      }
      if (kind === "value" && claimsTypeOnly) {
        inconsistent.push(
          `${name}: runtime value ${reference.identifier}, prose claims type-only`,
        );
      }
    }
    expect(inconsistent).toEqual([]);
  });

  /**
   * The audit asserts a `no equivalent` reason is non-empty, which one
   * character satisfies. The doc's own contract is "a documented
   * no-equivalent reason", so the cell must read as prose.
   */
  it("writes a readable reason on every no-equivalent row", () => {
    const thin: string[] = [];
    for (const [name, row] of rows()) {
      if (row.fourJSName !== "no equivalent") continue;
      const words = row.fourJSValue.match(/[A-Za-z]{2,}/g) ?? [];
      if (words.length < 5) {
        thin.push(`${name}: ${JSON.stringify(row.fourJSValue)}`);
      }
    }
    expect(thin, "no-equivalent cells that are not an explanation").toEqual([]);
  });

  /**
   * The doc's stated counts are the claims a reviewer reads ("16 module-level
   * helpers", "18 rows", "6 map", "24 members", "21 map"). The audit derives
   * the sets but never cross-checks these numbers against the prose, so an edit
   * that changes a row without updating the summary passes.
   */
  it("states counts in the prose that match the derived row sets", () => {
    const prose = readFileSync(join(repoRoot, DOC), "utf8");
    const helperCount = Object.keys(bundle).filter(
      (name) => !constantNames.has(name) && !isClassLike(bundle[name]),
    ).length;

    const found = rows();
    const mapped = [...found.values()].filter(
      (row) => row.fourJSName !== "no equivalent",
    );
    const members = Object.getOwnPropertyNames(ThreeMathUtils);
    const memberTable = memberRows();
    const mappedMembers = [...memberTable.values()].filter(
      (row) => row.fourJSName !== "no equivalent",
    );

    expect(prose, "helper count").toMatch(
      new RegExp(`\\*\\*${helperCount} module-level helpers\\*\\*`),
    );
    expect(prose, "row total").toMatch(
      new RegExp(`for \\*\\*${found.size} rows\\*\\*`),
    );
    expect(prose, "mapped row count").toMatch(
      new RegExp(`\\*\\*${mapped.length}\\*\\* map to a real fourJS export`),
    );
    expect(prose, "no-equivalent row count").toMatch(
      new RegExp(`\\*\\*${found.size - mapped.length}\\*\\* record a`),
    );
    expect(prose, "member total").toMatch(
      new RegExp(`so its ${members.length} members get their`),
    );
    expect(prose, "mapped member count").toMatch(
      new RegExp(`\\*\\*${mappedMembers.length}\\*\\*`),
    );
    expect(prose, "no-equivalent member count").toMatch(
      new RegExp(
        `\\*\\*${memberTable.size - mappedMembers.length}\\*\\* are documented no-equivalents`,
      ),
    );
  });

  /**
   * `setQuaternionFromProperEuler` is compared at one angle triple over all six
   * orders. Triples whose second angle is `0` or `π` hit the degenerate branch
   * order-specific implementations disagree on, and negative angles check the
   * sign convention.
   */
  it("compares setQuaternionFromProperEuler on degenerate and negative angles", () => {
    const orders = ["XYX", "YZY", "ZXZ", "XZX", "YXY", "ZYZ"] as const;
    const triples: Array<[number, number, number]> = [
      [0.3, 0.8, 1.1],
      [0.2, 0, -0.4],
      [-0.7, Math.PI, 0.5],
      [0, 0, 0],
      [Math.PI / 3, -Math.PI / 2, Math.PI / 5],
    ];
    const mismatches: string[] = [];
    for (const order of orders) {
      for (const [a, b, c] of triples) {
        const reference = new ThreeQuaternion();
        ThreeMathUtils.setQuaternionFromProperEuler(reference, a, b, c, order);
        const four = new Quaternion();
        setQuaternionFromProperEuler(four, a, b, c, order);
        const referenceComponents = [
          reference.x,
          reference.y,
          reference.z,
          reference.w,
        ];
        const fourComponents = [four.x, four.y, four.z, four.w];
        if (
          !referenceComponents.every(
            (component, index) => component === fourComponents[index],
          )
        ) {
          mismatches.push(
            `${order} ${a},${b},${c}: r187 ${referenceComponents.join(",")} vs fourJS ${fourComponents.join(",")}`,
          );
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});
