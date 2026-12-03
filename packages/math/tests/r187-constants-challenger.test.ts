import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as THREE_CONSTANTS from "three/src/constants.js";

/**
 * Adversarial companion to [r187-constants.test.ts](./r187-constants.test.ts).
 *
 * The audit test verifies a mapped fourJS cell by asking whether the identifier
 * and each quoted member occur *somewhere in the cited file as text*. That
 * catches a stale or deleted row, but it cannot tell a member of the cited
 * union from a member of some other union in the same file, and it cannot see
 * that a whole family of fourJS spellings has been renamed consistently. These
 * tests close those gaps:
 *
 * 1. a quoted fourJS member must belong to the *declared* member set of the
 *    cited identifier;
 * 2. distinct r187 constants that cite one fourJS identifier may collapse onto
 *    one fourJS spelling only where three itself aliases the two names;
 * 3. wrap and filter spellings must decode to the same native GL enum as the
 *    r187 number they map from, so a renamed filter family cannot ride on
 *    member-set membership alone;
 * 4. a row recorded as "no equivalent" may not name an identifier fourJS
 *    actually exports.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!isFile(join(repoRoot, "docs/R187-CONSTANTS.md"))) {
  const parent = dirname(repoRoot);
  expect(parent, "repository root with docs/R187-CONSTANTS.md").not.toBe(
    repoRoot,
  );
  repoRoot = parent;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

interface DocRow {
  name: string;
  r187Value: string;
  fourJSName: string;
  fourJSValue: string;
}

const ROW_PATTERN =
  /^\|[ \t]*`([A-Za-z_$][\w$]*)`[ \t]*\|[ \t]*`([^`]*)`[ \t]*\|[ \t]*(.+?)[ \t]*\|[ \t]*(.+)[ \t]*\|$/gm;

function docRows(): DocRow[] {
  const text = readFileSync(join(repoRoot, "docs/R187-CONSTANTS.md"), "utf8");
  return [...text.matchAll(ROW_PATTERN)].map(
    ([, name, r187Value, fourJSName, fourJSValue]) => ({
      name,
      r187Value,
      fourJSName: fourJSName.trim(),
      fourJSValue: fourJSValue.trim(),
    }),
  );
}

const mappedRows = (): DocRow[] =>
  docRows().filter((row) => row.fourJSName !== "no equivalent");

const noEquivalentRows = (): DocRow[] =>
  docRows().filter((row) => row.fourJSName === "no equivalent");

/** Every `packages/<pkg>/src/**\/*.ts` file under the repository root. */
function packageSources(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const packages = join(repoRoot, "packages");
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts"))
        out.push({ path, text: stripComments(readFileSync(path, "utf8")) });
    }
  };
  for (const entry of readdirSync(packages, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const src = join(packages, entry.name, "src");
    if (isDirectory(src)) walk(src);
  }
  return out;
}

/** Strips comments so a member named only in prose cannot count as a member. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

function objectLiteralKeys(source: string, name: string): Set<string> | null {
  const match = new RegExp(
    `(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*\\{`,
  ).exec(source);
  if (!match) return null;
  let depth = 0;
  let index = match.index + match[0].length - 1;
  const start = index;
  for (; index < source.length; index++) {
    const char = source[index];
    if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  return new Set(
    [
      ...source
        .slice(start, index)
        .matchAll(
          /(?:^|[{,\s])(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$]*))\s*:/g,
        ),
    ].map(([, double, single, bare]) => double ?? single ?? bare),
  );
}

interface Declaration {
  kind: "type" | "interface" | "const";
  body: string;
}

function declaration(source: string, name: string): Declaration | null {
  const match = new RegExp(
    `export\\s+(type|interface|const)\\s+${name}\\b`,
  ).exec(source);
  if (!match) return null;
  const kind = match[1] as Declaration["kind"];
  const start = match.index + match[0].length;
  if (kind === "interface") {
    const open = source.indexOf("{", start);
    let depth = 0;
    let close = open;
    for (let i = open; i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") {
        depth--;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    return { kind, body: source.slice(open, close + 1) };
  }
  const eq = source.indexOf("=", start);
  let depth = 0;
  let end = eq;
  for (let i = eq; i < source.length; i++) {
    const char = source[i];
    if ("([{<".includes(char)) depth++;
    else if (")]}>".includes(char)) depth--;
    else if (char === ";" && depth === 0) {
      end = i;
      break;
    }
  }
  return { kind, body: source.slice(eq, end) };
}

/**
 * The declared member set of `name`: a union's string literals, an interface's
 * property names and inline literal-union values, a `keyof typeof` object's
 * keys, plus the members of every type identifier the declaration references.
 *
 * A cell that cites a *property* (`#blendMode`) rather than a type resolves to
 * that property's own literal union, which is the set the row is claiming.
 */
function declaredMembers(
  source: string,
  name: string,
  seen = new Set<string>(),
): Set<string> | null {
  if (seen.has(name)) return null;
  seen.add(name);
  const decl = declaration(source, name);
  if (!decl) {
    const union = new RegExp(
      `\\b${name}\\??\\s*:\\s*((?:"[^"]*"|'[^']*')(?:\\s*\\|\\s*(?:"[^"]*"|'[^']*'))*)`,
      "g",
    );
    let widest: string | null = null;
    for (const match of source.matchAll(union))
      if (!widest || match[1].length > widest.length) widest = match[1];
    return widest
      ? new Set([...widest.matchAll(/"([^"]*)"/g)].map(([, v]) => v))
      : null;
  }
  const members = new Set<string>();
  const keyof = /keyof\s+typeof\s+([A-Za-z_$][\w$]*)/.exec(decl.body);
  if (keyof) {
    const keys = objectLiteralKeys(source, keyof[1]);
    if (keys) for (const key of keys) members.add(key);
  }
  for (const match of decl.body.matchAll(
    /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g,
  ))
    members.add(match[1] ?? match[2]);
  if (decl.kind === "interface")
    for (const match of decl.body.matchAll(/(\w+)\??\s*:\s*([^;\n]+)/g)) {
      members.add(match[1]);
      if (/^"[^"]*"(\s*\|\s*"[^"]*")*$/.test(match[2].trim()))
        for (const quoted of match[2].matchAll(/"([^"]*)"/g))
          members.add(quoted[1]);
    }
  if (decl.kind === "type")
    for (const match of decl.body.matchAll(/\b([A-Z][\w$]*)\b/g)) {
      const nested = declaredMembers(source, match[1], seen);
      if (nested) for (const member of nested) members.add(member);
    }
  return members;
}

/** The fourJS source text a `packages/<pkg>/src/<file>.ts#<Identifier>` cell cites. */
function citiedSource(reference: string): {
  source: string;
  identifier: string;
} {
  const at = reference.indexOf("#");
  expect(at, `identifier separator in ${reference}`).toBeGreaterThan(0);
  return {
    source: stripComments(
      readFileSync(join(repoRoot, reference.slice(0, at)), "utf8"),
    ),
    identifier: reference.slice(at + 1),
  };
}

/** A cell's quoted member spellings, in order. */
function claimedMembers(row: DocRow): string[] {
  return [...row.fourJSValue.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(
    ([, member]) => member,
  );
}

function referenceOf(row: DocRow): string {
  const match = /^`([^`]+)`$/.exec(row.fourJSName);
  expect(match, `fourJS reference format for ${row.name}`).not.toBeNull();
  return match![1];
}

describe("r187 constants audit — adversarial", () => {
  it("attributes every quoted fourJS member to the cited identifier's own union", () => {
    const offenders: string[] = [];
    for (const row of mappedRows()) {
      const members = claimedMembers(row);
      if (members.length === 0) continue;
      const reference = referenceOf(row);
      const { source, identifier } = citiedSource(reference);
      const declared = declaredMembers(source, identifier);
      if (!declared) {
        offenders.push(`${row.name}: ${reference} declares no member set`);
        continue;
      }
      for (const member of members)
        if (!declared.has(member))
          offenders.push(
            `${row.name}: ${reference} does not declare "${member}"`,
          );
    }
    expect(offenders, "fourJS cells citing a member of another union").toEqual(
      [],
    );
  });

  it("collapses two r187 names onto one fourJS spelling only where three aliases them", () => {
    // three's own aliases: the depth/stencil/compare functions share GL's
    // comparison enums, and three keeps the historical `MipMap` spelling
    // beside `Mipmap`. BC1 has 1-bit alpha, so three's RGB and RGBA DXT1
    // constants select one format. Outside those families a shared fourJS
    // spelling would mean a row is describing a constant it does not own.
    const aliasedFamilies: readonly string[][] = [
      ["NeverDepth", "NeverStencilFunc", "NeverCompare"],
      ["AlwaysDepth", "AlwaysStencilFunc", "AlwaysCompare"],
      ["LessDepth", "LessStencilFunc", "LessCompare"],
      ["LessEqualDepth", "LessEqualStencilFunc", "LessEqualCompare"],
      ["EqualDepth", "EqualStencilFunc", "EqualCompare"],
      ["GreaterDepth", "GreaterStencilFunc", "GreaterCompare"],
      ["GreaterEqualDepth", "GreaterEqualStencilFunc", "GreaterEqualCompare"],
      ["NotEqualDepth", "NotEqualStencilFunc", "NotEqualCompare"],
      ["NearestMipmapNearestFilter", "NearestMipMapNearestFilter"],
      ["NearestMipmapLinearFilter", "NearestMipMapLinearFilter"],
      ["LinearMipmapNearestFilter", "LinearMipMapNearestFilter"],
      ["LinearMipmapLinearFilter", "LinearMipMapLinearFilter"],
      ["RGB_S3TC_DXT1_Format", "RGBA_S3TC_DXT1_Format"],
    ];
    const aliased = (a: string, b: string): boolean =>
      aliasedFamilies.some(
        (family) => family.includes(a) && family.includes(b),
      );

    const byReference = new Map<string, DocRow[]>();
    for (const row of mappedRows()) {
      const reference = referenceOf(row);
      const list = byReference.get(reference) ?? [];
      list.push(row);
      byReference.set(reference, list);
    }
    const collisions: string[] = [];
    for (const [reference, list] of byReference)
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          if (a.fourJSValue !== b.fourJSValue) continue;
          if (aliased(a.name, b.name)) continue;
          collisions.push(
            `${reference}: ${a.name} (${a.r187Value}) and ${b.name} ` +
              `(${b.r187Value}) both claim ${a.fourJSValue}`,
          );
        }
    expect(
      collisions,
      "distinct r187 constants collapsed onto one fourJS member",
    ).toEqual([]);
  });

  it("decodes wrap and filter spellings to the native enum three's id stands for", () => {
    // three renumbers the GL wrap and filter enums into its own 1000-range ids,
    // so the r187 number is an index, not the enum. Decode both sides to GL and
    // compare: a consistent rename of a whole spelling family still passes a
    // text check, and only decoding catches it.
    const GL_CLAMP_TO_EDGE = 0x812f;
    const GL_REPEAT = 0x2901;
    const GL_MIRRORED_REPEAT = 0x8370;
    const GL_NEAREST = 0x2600;
    const GL_LINEAR = 0x2601;
    // The four GL mip filters are consecutive: bit 0 selects linear texel
    // filtering, bit 1 linear interpolation between levels.
    const GL_NEAREST_MIPMAP_NEAREST = 0x2700;
    const glMipFilter = (within: string, between: string): number =>
      GL_NEAREST_MIPMAP_NEAREST +
      Number(within === "linear") +
      2 * Number(between === "linear");

    /** three's own id for each wrap and filter constant, and the enum it means. */
    const threeIds: Record<string, number> = {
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

    /** Decodes a fourJS spelling to its GL enum, or `undefined`. */
    const fourJSEnum = (spelling: string): number | undefined => {
      if (spelling in threeIds) return threeIds[spelling];
      const parts = /^(nearest|linear)-mipmap-(nearest|linear)$/.exec(spelling);
      return parts ? glMipFilter(parts[1], parts[2]) : undefined;
    };

    const rows = new Map(docRows().map((row) => [row.name, row]));
    const values = THREE_CONSTANTS as unknown as Record<string, number>;

    // three's ids, in the order constants.js declares them (1000 onward).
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

    const offenders: string[] = [];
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
      const row = rows.get(name);
      expect(row, `row for ${name}`).toBeDefined();
      const [claimed] = claimedMembers(row!);
      expect(claimed, `fourJS spelling for ${name}`).toBeTypeOf("string");
      const expected = THREE_ID_ENUM[values[name]];
      expect(expected, `three id ${values[name]} decodes`).toBeDefined();
      const decoded = fourJSEnum(claimed);
      if (decoded !== expected)
        offenders.push(
          `${name}: r187 ${values[name]} means ${expected}, ${claimed} means ${decoded}`,
        );
    }
    expect(offenders, "wrap/filter spellings that disagree with r187").toEqual(
      [],
    );
  });

  it("pins the one mapped row that quotes no member", () => {
    // `CustomBlending` names a descriptor rather than a union member, so the
    // audit test's member loop is vacuous for it. Pin what it actually claims.
    const unquoted = mappedRows().filter(
      (row) => claimedMembers(row).length === 0,
    );
    expect(unquoted.map((row) => row.name)).toEqual(["CustomBlending"]);
    const row = unquoted[0];
    expect(referenceOf(row)).toBe(
      "packages/materials/src/custom-blending.ts#CustomBlendState",
    );
    const { source, identifier } = citiedSource(referenceOf(row));
    expect(
      new RegExp(`export\\s+type\\s+${identifier}\\b`).test(source),
      `${identifier} is exported`,
    ).toBe(true);
    expect(
      /export\s+function\s+customBlending\b/.test(source),
      "customBlending constructs the descriptor",
    ).toBe(true);
    const options = declaredMembers(source, "CustomBlendOptions");
    expect(options, "CustomBlendOptions property names").not.toBeNull();
    for (const key of ["equation", "src", "dst", "constant"])
      expect(options!.has(key), `CustomBlendOptions.${key}`).toBe(true);
  });

  it("does not record a no-equivalent row for a name fourJS actually exports", () => {
    const sources = packageSources();
    expect(sources.length, "package sources discovered").toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const row of noEquivalentRows()) {
      const exported = new RegExp(
        `export\\s+(?:const|let|type|interface|class|function|enum)\\s+${row.name}\\b`,
      );
      for (const { path, text } of sources)
        if (exported.test(text))
          offenders.push(
            `${row.name} is "no equivalent" but ${relative(repoRoot, path)} exports it`,
          );
    }
    expect(
      offenders,
      'no-equivalent rows hiding a fourJS export ("a constant that exists on ' +
        'one side is a row, not a skip")',
    ).toEqual([]);
  });

  it("leaves REVISION out of the fourJS surface", () => {
    const offenders = packageSources()
      .filter(({ text }) => /export\s+const\s+REVISION\b/.test(text))
      .map(({ path }) => relative(repoRoot, path));
    expect(offenders, "packages exporting a REVISION constant").toEqual([]);
  });

  it("spells the linear sRGB colour space the way the divergence paragraph says", () => {
    // The table's prose claims `LinearSRGBColorSpace` ("srgb-linear") is spelled
    // `"linear"` in fourJS. Check that against the declared union, not the prose:
    // a rename of the fourJS member would otherwise leave both the row and the
    // paragraph agreeing with each other and disagreeing with the code.
    const row = docRows().find(
      (candidate) => candidate.name === "LinearSRGBColorSpace",
    );
    expect(row, "row for LinearSRGBColorSpace").toBeDefined();
    const reference = referenceOf(row!);
    const { source, identifier } = citiedSource(reference);
    const declared = declaredMembers(source, identifier);
    expect(declared, `${identifier} member set`).not.toBeNull();
    for (const member of claimedMembers(row!))
      expect(declared!.has(member), `${identifier} declares "${member}"`).toBe(
        true,
      );
    // The r187 value is *not* a fourJS member: that is the documented divergence.
    const r187Value = row!.r187Value.replace(/^"|"$/g, "");
    expect(
      declared!.has(r187Value),
      `${identifier} must not declare three's "${r187Value}" spelling`,
    ).toBe(false);
    // And `"srgb"` is the other member, so the union really is the pair.
    expect(declared!.has("srgb"), `${identifier} declares "srgb"`).toBe(true);
  });

  it("does not claim fourJS has no object-space normal switch", () => {
    // Both rows say "normal maps are tangent-space; there is no object-space
    // switch". `SurfaceNormalMaps.normalSpace` and `ShaderNormalMapOptions`
    // both take `"object"`, so the reason is false for the constant the row is
    // really about: three's `ObjectSpaceNormalMap` is fourJS's
    // `normalSpace: "object"`. A no-equivalent row may say fourJS spells it
    // differently; it may not say the capability is missing.
    const rows = new Map(docRows().map((row) => [row.name, row]));
    for (const name of ["TangentSpaceNormalMap", "ObjectSpaceNormalMap"]) {
      const row = rows.get(name);
      expect(row, `row for ${name}`).toBeDefined();
      expect(
        row!.fourJSValue,
        `${name}'s no-equivalent reason claims there is no object-space switch`,
      ).not.toMatch(/no object-space switch/i);
    }
    const surface = stripComments(
      readFileSync(
        join(repoRoot, "packages/materials/src/graph-surface-normal.ts"),
        "utf8",
      ),
    );
    const normalSpace = /\bnormalSpace\?\s*:\s*([^;]+);/.exec(surface);
    expect(normalSpace, "SurfaceNormalMaps.normalSpace").not.toBeNull();
    expect(normalSpace![1], "normalSpace accepts object space").toMatch(
      /"object"/,
    );
    const mapType = /\bnormalMapType\?\s*:\s*([^;]+);/.exec(surface);
    expect(mapType, "ShaderNormalMapOptions.normalMapType").not.toBeNull();
    expect(mapType![1], "normalMapType accepts object space").toMatch(
      /"object"/,
    );
  });

  it("accounts for every r187 export in exactly one row", () => {
    // Ledger shape: 211 rows, one per export, and the mapped / no-equivalent
    // split has to add up — a row that is neither would silently drop a name.
    const rows = docRows();
    const exports = [
      ...readFileSync(
        join(repoRoot, "node_modules/three/src/constants.js"),
        "utf8",
      ).matchAll(/export const ([A-Za-z_$][\w$]*) = /g),
    ].map(([, name]) => name);
    expect(rows.length, "doc rows").toBe(exports.length);
    expect(new Set(rows.map((row) => row.name)).size, "distinct doc rows").toBe(
      exports.length,
    );
    const mapped = mappedRows();
    const absent = noEquivalentRows();
    expect(mapped.length + absent.length, "mapped + no-equivalent").toBe(
      exports.length,
    );
    // Neither class may be empty, and every no-equivalent row must say why.
    expect(mapped.length, "mapped rows").toBe(133);
    expect(absent.length, "no-equivalent rows").toBe(78);
    for (const row of absent)
      expect(row.fourJSValue.length, `reason for ${row.name}`).toBeGreaterThan(
        8,
      );
  });
});
