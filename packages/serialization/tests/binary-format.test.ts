import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_MAXIMUM_TEXT_LENGTH,
  FourError,
  type FourErrorCode,
} from "@fourjs/core";

import {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  FOUR_BINARY_MAXIMUM_CHUNKS,
  FOUR_BINARY_RESERVED_SECTION_IDS,
  FOUR_BINARY_RULES,
  FOUR_BINARY_SECTION_IDS,
  FOUR_BINARY_SECTION_ORDER,
  FOUR_BINARY_STATUS,
  decodeSceneDocument,
  encodeSceneDocument,
  isFourBinarySectionId,
} from "../src/index.js";

/**
 * The `.four` binary package's declared layout (§79) against
 * [four-binary.md](../../../docs/guides/four-binary.md).
 *
 * The writer (#1407b) and reader (#1407c) are what emit and parse a package;
 * what this file pins is the direction of truth the guide claims: every number
 * and id the page states is
 * decoded out of the page's own tables and compared with the exported constant,
 * so a guide that drifts from the code fails here instead of misleading the
 * implementer who works from it.
 *
 * The scene section is the point of the design, so it is checked as a closure
 * rather than a claim: bytes of `encodeSceneDocument` output are the `SCEN`
 * payload the guide describes, and decoding them yields the same document.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const read = (...segments: string[]) =>
  readFileSync(join(repoRoot, ...segments), "utf8");
const guide = read("docs", "guides", "four-binary.md");

/**
 * The rows of the page's `tableIndex`-th table at or after `heading`, as
 * trimmed cells. The header row is included; callers slice it off.
 */
function tableRows(heading: string, tableIndex = 0): string[][] {
  const from = guide.indexOf(heading);
  expect(from, `section ${heading}`).toBeGreaterThanOrEqual(0);
  const end = guide.indexOf("\n## ", from + heading.length);
  const section = guide.slice(from, end < 0 ? undefined : end);
  const tables: string[][][] = [];
  for (const line of section.split("\n")) {
    if (!line.startsWith("|")) {
      if (tables.length > 0 && tables[tables.length - 1].length > 0) {
        tables.push([]);
      }
      continue;
    }
    if (tables.length === 0) tables.push([]);
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (!cells.every((cell) => /^-+$/.test(cell)))
      tables[tables.length - 1].push(cells);
  }
  const filled = tables.filter((table) => table.length > 0);
  expect(filled.length, `table count under ${heading}`).toBeGreaterThan(
    tableIndex,
  );
  return filled[tableIndex];
}

/** `[name, offset, bytes, value]` rows of the header table, header row dropped. */
const headerRows = () =>
  tableRows("## Byte order and the header")
    .slice(1)
    .map(([name, offset, bytes, value]) => ({
      name,
      offset: Number(offset),
      bytes: Number(bytes),
      value,
    }));

/** `[id, payload, writtenInV1]` rows of the chunk-id table, header row dropped. */
const chunkRows = () =>
  tableRows("## Chunks", 1)
    .slice(1)
    .map(([id, payload, written]) => ({
      id: id.replace(/`/g, ""),
      payload,
      written,
    }));

describe("the header table matches the exported widths", () => {
  it("covers the 16 header bytes with no gaps or overlaps", () => {
    const fields = headerRows();
    expect(fields.map((field) => field.name)).toEqual([
      "magic",
      "formatVersion",
      "flags",
      "headerBytes",
      "chunkCount",
      "byteLength",
    ]);
    let next = 0;
    for (const field of fields) {
      expect(field.offset).toBe(next);
      next += field.bytes;
    }
    expect(next).toBe(FOUR_BINARY_HEADER_BYTES);
  });

  it("spells the magic as FOUR's four ASCII bytes", () => {
    const magic = headerRows()[0];
    expect(magic.bytes).toBe(4);
    expect(
      magic.value.match(/[0-9A-F]{2}/g)?.map((hex) => Number(`0x${hex}`)),
    ).toEqual([...FOUR_BINARY_MAGIC_BYTES]);
    expect(String.fromCharCode(...FOUR_BINARY_MAGIC_BYTES)).toBe(
      FOUR_BINARY_MAGIC,
    );
    expect(FOUR_BINARY_MAGIC).toBe("FOUR");
  });

  it("pins the version, the header width and the zero flags", () => {
    const leading = (name: string): number =>
      Number(
        /^\d+/.exec(
          headerRows()
            .find((field) => field.name === name)
            ?.value.replace(/`/g, "") ?? "",
        )?.[0],
      );
    expect(leading("formatVersion")).toBe(FOUR_BINARY_FORMAT_VERSION);
    expect(leading("headerBytes")).toBe(FOUR_BINARY_HEADER_BYTES);
    expect(leading("flags")).toBe(FOUR_BINARY_RULES.flags);
  });
});

describe("the chunk table matches the exported ids", () => {
  it("lists the written ids in canonical order and nothing else as written", () => {
    const written = chunkRows()
      .filter((row) => row.written.startsWith("by #1407"))
      .map((row) => row.id);
    expect(written).toEqual(["SCEN", "MANI", "BLOB"]);
    expect(written).toEqual([...FOUR_BINARY_SECTION_ORDER]);
  });

  it("lists the reserved ids as reserved and keeps them out of the written list", () => {
    const reserved = chunkRows()
      .filter((row) => row.written.includes("reserved"))
      .map((row) => row.id);
    expect(reserved).toEqual([...FOUR_BINARY_RESERVED_SECTION_IDS]);
    for (const id of reserved) {
      expect(FOUR_BINARY_SECTION_ORDER).not.toContain(id);
    }
  });

  it("names every id once, written order first then reserved", () => {
    const ids = [...FOUR_BINARY_SECTION_IDS];
    expect(ids).toEqual([
      ...FOUR_BINARY_SECTION_ORDER,
      ...FOUR_BINARY_RESERVED_SECTION_IDS,
    ]);
    expect(new Set(ids).size).toBe(6);
    expect(
      chunkRows()
        .map((row) => row.id)
        .sort(),
    ).toEqual([...ids].sort());
  });

  it("gives the record the 8-byte header the constant declares", () => {
    const fields = tableRows("## Chunks")
      .slice(1)
      .filter(([name]) => name !== "");
    expect(fields.map(([name]) => name).sort()).toEqual([
      "id",
      "payload",
      "payloadBytes",
    ]);
    expect(fields.slice(0, 2).map(([, , bytes]) => Number(bytes))).toEqual([
      4, 4,
    ]);
    expect(Number(fields[2][1])).toBe(FOUR_BINARY_CHUNK_HEADER_BYTES);
  });
});

describe("section ids are four uppercase ASCII characters", () => {
  it("accepts the six named ids and no near miss", () => {
    for (const id of FOUR_BINARY_SECTION_IDS) {
      expect(id).toMatch(/^[A-Z]{4}$/);
      expect(isFourBinarySectionId(id)).toBe(true);
    }
    for (const near of ["SCN", "scen", "SCEN ", "XXXX", ""]) {
      expect(isFourBinarySectionId(near)).toBe(false);
    }
  });

  it("freezes every exported list against mutation", () => {
    for (const list of [
      FOUR_BINARY_SECTION_ORDER,
      FOUR_BINARY_RESERVED_SECTION_IDS,
      FOUR_BINARY_SECTION_IDS,
      FOUR_BINARY_MAGIC_BYTES,
    ]) {
      expect(Object.isFrozen(list)).toBe(true);
    }
    expect(Object.isFrozen(FOUR_BINARY_RULES)).toBe(true);
  });
});

describe("the §96 bounds match the guide", () => {
  it("states the same byte and chunk ceilings as the constants", () => {
    const cells = new Map(
      tableRows("## Bounded decoding").map(([label, value]) => [label, value]),
    );
    const digits = (label: string): number =>
      Number(
        /^\d[\d ]*/.exec(cells.get(label) ?? "")?.[0].replace(/ /g, "") ?? NaN,
      );
    expect(digits("total package bytes")).toBe(FOUR_BINARY_MAXIMUM_BYTES);
    expect(FOUR_BINARY_MAXIMUM_BYTES).toBe(33_554_432);
    expect(digits("chunk records")).toBe(FOUR_BINARY_MAXIMUM_CHUNKS);
    expect(FOUR_BINARY_MAXIMUM_CHUNKS).toBe(4096);
  });

  it("does not let the container ceiling fall under the scene-text ceiling", () => {
    // Separate §96 declarations; the container one may not be the smaller, or a
    // scene accepted as `.four.json` would be refused as `.four`.
    expect(FOUR_BINARY_MAXIMUM_BYTES).toBeGreaterThanOrEqual(33_554_432);
  });

  it("declares little-endian, zero flags and no padding", () => {
    expect(FOUR_BINARY_RULES.byteOrder).toBe("little-endian");
    expect(FOUR_BINARY_RULES.flags).toBe(0);
    expect(FOUR_BINARY_RULES.padding).toBe(0);
    expect(guide).toContain("unsigned little-endian");
    expect(guide).toMatch(/no alignment padding/i);
  });
});

describe("FOUR_BINARY_STATUS is why the §90 row shows two 1 cells", () => {
  it("says this build writes version 1 and reads version 1", () => {
    expect(FOUR_BINARY_STATUS.formatVersion).toBe(FOUR_BINARY_FORMAT_VERSION);
    expect([...FOUR_BINARY_STATUS.writes]).toEqual([
      FOUR_BINARY_FORMAT_VERSION,
    ]);
    expect([...FOUR_BINARY_STATUS.reads]).toEqual([FOUR_BINARY_FORMAT_VERSION]);
    expect(Object.isFrozen(FOUR_BINARY_STATUS)).toBe(true);
  });

  it("names the writer's and the reader's modules in the guide", () => {
    expect(guide).toContain("four-binary-writer.ts");
    expect(guide).toContain("four-binary-reader.ts");
    expect(guide).toContain("#1407b");
    expect(guide).toContain("#1407c");
  });
});

describe("the SCEN section is the shipped canonical scene text", () => {
  it("is declared as exactly encodeSceneDocument's bytes", () => {
    const scen = chunkRows().find((row) => row.id === "SCEN");
    expect(scen?.payload).toContain("encodeSceneDocument(document)");
    expect(scen?.payload).toContain("UTF-8");
  });

  it("round-trips a document through UTF-8 bytes unchanged", () => {
    const document = {
      formatVersion: 1,
      nodes: [
        {
          type: "scene" as const,
          id: "scene-main",
          children: [{ type: "group" as const, id: "child", name: "Child" }],
        },
      ],
    };
    const text = encodeSceneDocument(document);
    const bytes = new TextEncoder().encode(text);
    expect(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).toBe(text);
    expect(decodeSceneDocument(text)).toEqual(document);
    expect(encodeSceneDocument(decodeSceneDocument(text))).toBe(text);
  });

  it("requires a reader to preserve, never execute, an unknown chunk", () => {
    const canonical = guide.slice(guide.indexOf("## Canonical form"));
    const section = canonical.slice(0, canonical.indexOf("\n## "));
    expect(section).toContain("reader must preserve");
    expect(section).toContain("a version-1 reader never");
    expect(section).toContain("executes one");
    expect(guide.slice(guide.indexOf("## Chunks"))).toContain(
      "neither writes nor interprets them",
    );
  });
});

describe("the guide names the constants it is pinned to", () => {
  it("lists every constant this module exports", () => {
    const names = tableRows(
      "## Constants, and where each number on this page comes from",
    )
      .slice(1)
      .map(([, constant]) => constant)
      .join(" ");
    for (const identifier of [
      "FOUR_BINARY_MAGIC",
      "FOUR_BINARY_FORMAT_VERSION",
      "FOUR_BINARY_HEADER_BYTES",
      "FOUR_BINARY_CHUNK_HEADER_BYTES",
      "FOUR_BINARY_MAXIMUM_BYTES",
      "FOUR_BINARY_MAXIMUM_CHUNKS",
      "FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES",
      "FOUR_BINARY_SECTION_ORDER",
      "FOUR_BINARY_SECTION_IDS",
      "isFourBinarySectionId",
      "FOUR_BINARY_RESERVED_SECTION_IDS",
    ]) {
      expect(names, `guide names ${identifier}`).toContain(identifier);
    }
  });

  it("is linked from the guides index and the package README", () => {
    expect(read("docs", "guides", "README.md")).toContain("(four-binary.md)");
    expect(read("packages", "serialization", "README.md")).toContain(
      "docs/guides/four-binary.md",
    );
  });
});

// ---------------------------------------------------------------------------
// Challenger additions (#1492 review). Each test below exists because a
// temporary mutation of the guide or the constants survived the suite above;
// the mutation list is recorded in the PR review. The first describe pins
// prose the tables do not carry; the second names what the guide must say
// before #1407c can be written without guessing.
// ---------------------------------------------------------------------------

describe("the guide's contract prose is pinned against drift", () => {
  /** The guide with every run of whitespace collapsed to one space. */
  const prose = guide.replace(/\s+/g, " ");

  it("states the canonical chunk order as an ordered list of all six ids", () => {
    // The written-ids table pins table order; this pins the Canonical form
    // bullet, which is the only place the reserved ids' relative position is
    // stated as an order.
    const at = prose.indexOf("chunks appear in the order");
    expect(at).toBeGreaterThanOrEqual(0);
    const ids = [...prose.slice(at, at + 200).matchAll(/`([A-Z]{4})`/g)].map(
      (match) => match[1],
    );
    expect(ids).toEqual(["SCEN", "MANI", "BLOB", "PHYS", "ANIM", "REPL"]);
  });

  it("says byteLength counts the header and must equal the bytes handed in", () => {
    expect(prose).toContain("total package length in bytes, header included");
    expect(prose).toMatch(
      /differs from the array handed in|declared length differs from the array/,
    );
  });

  it("names the refusal codes for a version mismatch and a non-zero flags word", () => {
    // #1407c implements these from this page; a code the guide does not name
    // is a code the reader may not throw.
    expect(prose).toContain("SERIALIZATION_VERSION_MISMATCH");
    expect(prose).toMatch(/context: \{ expected, found \}/);
    expect(prose).toContain("UNTRUSTED_INPUT_REJECTED");
    expect(prose).toMatch(/limitName: "flags"/);
    expect(prose).toMatch(/limit: 0/);
  });

  it("keeps rule 4's closure: the chunk count is reached exactly at the last byte", () => {
    expect(prose).toContain("exactly at the last byte");
  });

  it("declares the SCEN payload as exactly encodeSceneDocument's bytes", () => {
    const scen = chunkRows().find((row) => row.id === "SCEN");
    expect(scen?.payload).toMatch(/exactly `encodeSceneDocument\(document\)`/);
  });

  it("does not restate the scene-text ceiling: it equals core's", () => {
    // binary.ts claims the container ceiling matches
    // `@fourjs/core`'s DEFAULT_MAXIMUM_TEXT_LENGTH so one authored scene is
    // not acceptable as `.four.json` and unacceptable as `.four`. Compare the
    // two live constants instead of hardcoding 33_554_432 again.
    expect(FOUR_BINARY_MAXIMUM_BYTES).toBe(DEFAULT_MAXIMUM_TEXT_LENGTH);
  });

  it("documents every export of binary.ts with a JSDoc block", () => {
    const source = read("packages", "serialization", "src", "binary.ts");
    const exported = [
      "FOUR_BINARY_MAGIC",
      "FOUR_BINARY_FORMAT_VERSION",
      "FOUR_BINARY_HEADER_BYTES",
      "FOUR_BINARY_CHUNK_HEADER_BYTES",
      "FOUR_BINARY_MAXIMUM_BYTES",
      "FOUR_BINARY_MAXIMUM_CHUNKS",
      "FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES",
      "FOUR_BINARY_SECTION_ORDER",
      "FourBinarySectionId",
      "FOUR_BINARY_RESERVED_SECTION_IDS",
      "FOUR_BINARY_SECTION_IDS",
      "FOUR_BINARY_MAGIC_BYTES",
      "isFourBinarySectionId",
      "FOUR_BINARY_RULES",
      "FourBinaryFormatStatus",
      "FOUR_BINARY_STATUS",
    ];
    for (const name of exported) {
      const pattern = new RegExp(
        `\\bexport (?:const|function|type|interface) ${name}\\b`,
      );
      const at = source.search(pattern);
      expect(at, `binary.ts exports ${name}`).toBeGreaterThanOrEqual(0);
      const before = source.slice(0, at).trimEnd();
      expect(
        before.endsWith("*/"),
        `export ${name} carries a JSDoc block`,
      ).toBe(true);
    }
  });
});

describe("the guide must not leave #1407c guessing", () => {
  /**
   * These describe reader behaviours the page did not state when #1492 was
   * reviewed. They fail until the guide answers them, because the packet's
   * contract is that #1407b/#1407c implement this page without inventing
   * rules it is silent about.
   */

  /** The guide with every run of whitespace collapsed to one space. */
  const prose = guide.replace(/\s+/g, " ");

  it("answers what a reader does with a second SCEN or MANI chunk", () => {
    // "at most once" constrains packages, but the reader's behaviour on a
    // violating package — refuse, or keep one and warn — is nowhere stated.
    expect(prose).toMatch(/second `?SCEN`?[^.]*refus/i);
    expect(prose).toMatch(/second `?MANI`?[^.]*refus/i);
    expect(prose).toContain("INVALID_SCENE_GRAPH");
  });

  it("refuses a package with no SCEN chunk", () => {
    expect(prose).toMatch(/no `SCEN` chunk[^.]*INVALID_SCENE_GRAPH/i);
  });

  it("states zero-length payload rules for known and extension ids", () => {
    expect(guide).toMatch(
      /`payloadBytes` may be `0` for an unknown[\s\S]*four-character id/,
    );
    expect(guide).toMatch(
      /`payloadBytes` may not be `0` for `SCEN`, `MANI`, or `BLOB`/,
    );
    expect(guide).toContain("INVALID_SCENE_GRAPH");
  });

  it("states BLOB key bytes as u16 length plus UTF-8 key", () => {
    expect(guide).toMatch(
      /Inside a `BLOB` payload[\s\S]*unsigned 16-bit little-endian/,
    );
    expect(guide).toMatch(/Those key bytes are UTF-8 \(no[\s\S]*terminator\)/);
  });

  it("names UNTRUSTED_INPUT_REJECTED for truncation rules 2 through 4", () => {
    expect(prose).toMatch(
      /fails rule 2, 3, or 4[\s\S]*UNTRUSTED_INPUT_REJECTED/i,
    );
    expect(prose).toMatch(
      /decodeSceneDocument[\s\S]*UNTRUSTED_INPUT_REJECTED/i,
    );
  });

  it("answers what a reader does with known sections out of canonical order", () => {
    expect(prose).toMatch(
      /out of canonical order[\s\S]{0,80}INVALID_SCENE_GRAPH/,
    );
  });

  it("lets unknown and reserved ids appear anywhere relative to known written ids", () => {
    expect(prose).toContain("may appear before, between, or after");
    expect(prose).toContain("`SCEN` / `MANI` / `BLOB`");
    expect(prose).toContain("do not enter the canonical-order check");
    expect(prose).toContain("keeps unknown and reserved chunks");
  });

  it("refuses a BLOB whose key MANI does not declare", () => {
    expect(prose).toMatch(
      /`BLOB` key that `MANI` does not declare is refused with `INVALID_SCENE_GRAPH`/,
    );
  });

  it("pins the BLOB key u16 ceiling below the §96 package bound", () => {
    expect(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES).toBe(65_535);
    expect(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES).toBe((1 << 16) - 1);
    expect(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES).toBeLessThan(
      FOUR_BINARY_MAXIMUM_BYTES,
    );
    expect(FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES).toBeLessThan(
      DEFAULT_MAXIMUM_TEXT_LENGTH,
    );
    expect(guide).toContain("FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES");
    expect(guide).toContain("65 535");
  });

  it("names UNTRUSTED_INPUT_REJECTED for the rule-1 oversize package as well", () => {
    expect(prose).toMatch(
      /longer than `FOUR_BINARY_MAXIMUM_BYTES` is refused with `UNTRUSTED_INPUT_REJECTED`/,
    );
  });

  it("uses FourError codes that exist on @fourjs/core's FourErrorCode union", () => {
    const named = [
      "INVALID_SCENE_GRAPH",
      "SERIALIZATION_VERSION_MISMATCH",
      "UNTRUSTED_INPUT_REJECTED",
    ] as const satisfies readonly FourErrorCode[];
    for (const code of named) {
      expect(new FourError(code, "pin").code).toBe(code);
      expect(guide).toContain(code);
    }
  });
});
