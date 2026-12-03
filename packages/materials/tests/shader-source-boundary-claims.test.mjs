import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  transpileGlsl,
  transpileGlslToTsl,
} from "../../../tools/transpile-glsl.mjs";

/**
 * Adversarial checks on the *claims* around the §96 boundary guard (RFC 0012),
 * not on its code: the migration paths the docs promise, the ledger arithmetic
 * the RFC states, and the r187 behaviour the RFC describes.
 *
 * A decision record is only as good as the sentences in it. Each `it` reads the
 * claim from the file that makes it and checks it against the code or against
 * the pinned `three@0.187.0` this repo tests against.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function read(relative) {
  return readFileSync(join(root, relative), "utf8");
}

describe("RFC 0012 migration paths claimed in the compatibility tables", () => {
  it("the offline transpiler is the documented migration path for a chunk include", () => {
    // `docs/COMPATIBILITY.md` and RFC 0012 both say a `#include` refused at the
    // boundary is migrated by the offline transpiler, which "inlines the
    // constructs it supports". The transpiler is stricter than that sentence
    // implies: a directive is a tokenizer error, so the migration path for the
    // *include itself* does not exist — only for hand-inlined source.
    expect(() =>
      transpileGlsl(
        "#include <common>\nvec4 shade(vec2 uv){ return vec4(uv, 0.0, 1.0); }",
      ),
    ).toThrow(SyntaxError);
  });

  it("does not claim a WGSL output format the transpiler does not implement", () => {
    // The `wgsl-program-source` row's migration path reads "Authored graphs;
    // the transpiler emits WGSL rather than accepting it". `tools/
    // transpile-glsl.mjs` accepts only `--format=json|tsl` and emits graph JSON
    // or TSL source; WGSL is produced later, by a renderer, from the compiled
    // graph. The row therefore points an author at a tool that cannot do what
    // the row says, and contradicts the RFC's own §1 list of transpiler outputs
    // ("graph JSON or an importable r187 TSL module").
    const compatibility = read("docs/COMPATIBILITY.md");
    const row = compatibility
      .split("\n")
      .find((line) => line.startsWith("| `wgsl-program-source`"));
    expect(row).toBeDefined();

    const tool = read("tools/transpile-glsl.mjs");
    const usage =
      /Usage: node tools\/transpile-glsl\.mjs \[--format=(json\|tsl)\]/;
    expect(tool).toMatch(usage);
    expect(tool).not.toMatch(/emitWgsl|format\s*===\s*"wgsl"/);

    // The documented migration path must name an output the tool has.
    expect(row).not.toMatch(/transpiler emits WGSL/);
  });

  it("the TSL module the transpiler emits imports three/tsl, not the graph", () => {
    // Cross-check for the row above: the `tsl` format really is TSL, so the
    // "authored graphs" migration advice is sound and only the WGSL sentence
    // is wrong.
    const module = transpileGlslToTsl(
      "vec4 shade(vec2 uv){ return vec4(uv, 0.0, 1.0); }",
    );
    expect(module).toContain('from "three/tsl"');
  });
});

describe("RFC 0012 ledger claims", () => {
  it("keeps the four documented-unverifiable names out of parity-score.json", () => {
    // RFC 0012 §4 and the plan's Definition of done: `glsl`, `glslFn`, `wgsl`
    // and `wgslFn` are documented-unverifiable and carry no credit.
    const doc = JSON.parse(read("docs/parity-score.json"));
    for (const name of ["glsl", "glslFn", "wgsl", "wgslFn"]) {
      expect(Object.hasOwn(doc.credited, name)).toBe(false);
    }
    expect(doc.creditedLowerBound).toBe(
      doc.inventoryCredit + doc.outsideBehavioralCredit,
    );
  });

  it("counts the four names among the twelve uncredited, not outside 819", () => {
    // The plan's prose says these names "do not count toward 819"; the
    // inventory lists them like any other `three/tsl` binding under
    // `nodes/code`, so they are four of the twelve *uncredited* names inside
    // the 819 denominator rather than four names outside it. The RFC's own
    // wording ("no parity credit is claimed") is correct; this pins the list
    // the plan uses so the arithmetic cannot drift into a smaller denominator
    // unnoticed. Totals come from `docs/parity-score.json` so remainder
    // packets do not fight over a hardcoded remaining count.
    const doc = JSON.parse(read("docs/parity-score.json"));
    expect(doc.totalPublicBindings - doc.creditedLowerBound).toBe(
      doc.totalPublicBindings -
        doc.inventoryCredit -
        doc.outsideBehavioralCredit,
    );

    const plan = read("docs/plans/THREEJS-PARITY-PLAN.md");
    const list =
      /twelve uncredited three\/tsl names[^:]*:\s*([\s\S]*?)\.\s/.exec(plan);
    expect(list).not.toBeNull();
    const named = list[1]
      .split(",")
      .map((name) => name.replace(/[`\s.]/g, ""))
      .filter(Boolean);
    expect(named).toHaveLength(12);
    for (const name of ["glsl", "glslFn", "wgsl", "wgslFn"]) {
      expect(named).toContain(name);
    }
  });

  it("records the status the plan requires for a decision the owner has not accepted", () => {
    // The plan's acceptance criterion for this packet is explicit: "Header
    // status **proposed** ... The owner accepts or rejects later. Do not mark
    // the RFC accepted yourself." The RFC header reads "accepted".
    const rfc = read("docs/rfcs/0012-shader-source-compatibility.md");
    const status = /- \*\*Status:\*\* (\S+)/.exec(rfc);
    expect(status?.[1]).toBe("proposed");
    expect(read("CHANGELOG.md")).toMatch(/Proposed RFC 0012/);
    expect(read("CHANGELOG.md")).not.toMatch(/Accepted RFC 0012/);
  });
});

describe("r187 behaviour RFC 0012 describes", () => {
  it("matches the pinned r187 CodeNode/FunctionNode source, not a later revision", () => {
    // The RFC's factual claims about r187 are checkable in the pinned
    // dependency. If a future `three` bump changed these, the RFC's reasoning
    // would be stale while still reading as authoritative.
    const codeNode = read("node_modules/three/src/nodes/code/CodeNode.js");
    expect(codeNode).toMatch(
      /constructor\( code = '', includes = \[\], language = '' \)/,
    );
    expect(codeNode).toMatch(
      /export const glsl = \( src, includes \) => code\( src, includes, 'glsl' \);/,
    );
    expect(codeNode).toMatch(
      /export const wgsl = \( src, includes \) => code\( src, includes, 'wgsl' \);/,
    );

    const functionNode = read(
      "node_modules/three/src/nodes/code/FunctionNode.js",
    );
    expect(functionNode).toMatch(
      /export const glslFn = \( code, includes \) => nativeFn\( code, includes, 'glsl' \);/,
    );
    expect(functionNode).toMatch(
      /export const wgslFn = \( code, includes \) => nativeFn\( code, includes, 'wgsl' \);/,
    );

    const expressionNode = read(
      "node_modules/three/src/nodes/code/ExpressionNode.js",
    );
    expect(expressionNode).toMatch(
      /constructor\( snippet = '', nodeType = 'void' \)/,
    );
  });

  it("keeps the pinned three copy present so the check above cannot pass vacuously", () => {
    expect(
      existsSync(join(root, "node_modules/three/src/nodes/code/CodeNode.js")),
    ).toBe(true);
  });
});

describe("boundary guard does not reach the importer's dynamic expressions", () => {
  it("the Three node importer accepts the documented node-record subset only", () => {
    // RFC 0012 §3 says "The Three node-material importer ... accepts only the
    // defined node-record subset and refuses other node types; dynamic
    // expressions in scene files stay unsupported." That refusal is the
    // importer's own `invalid(...)`, not this packet's `FourError`, so a scene
    // file never reaches `shaderExpressionNode`. Pinned so the RFC's claim and
    // the guard's scope stay distinguishable.
    const importer = read("packages/fourjs/src/three-shader-node.ts");
    expect(importer).toMatch(/Unsupported or invalid Three shader node/);
    expect(importer).not.toContain("shaderExpressionNode(");
    expect(importer).not.toContain("UNTRUSTED_INPUT_REJECTED");
  });
});
