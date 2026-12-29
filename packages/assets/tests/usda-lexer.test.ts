import { expect, it } from "vitest";
import { createUsdLoader } from "../src/index.js";
import { UsdaLexer } from "../src/usda-lexer.js";

/** The expression the scanner replaces: the reference for what a token is. */
const reference =
  /\s+|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""(?:\\[\s\S]|(?!""")[^\\])*"""|'''(?:\\[\s\S]|(?!''')[^\\])*'''|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|@@@(?:\\@@@|(?!@@@)[\s\S])*@@@|@[^@]*@|<[^>]*>|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?:|[{}()[\]=,;]|[^\s{}()[\]=,;#"'@<>]+/giy;

function ends(text: string, end: (start: number) => number): number[] {
  const result: number[] = [];
  for (let cursor = 0; cursor < text.length;) {
    const next = end(cursor);
    result.push(next);
    if (next < 0) break;
    cursor = next;
  }
  return result;
}
function referenceEnds(text: string): number[] {
  return ends(text, (start) => {
    reference.lastIndex = start;
    return reference.test(text) ? reference.lastIndex : -1;
  });
}

it("splits generated text into the same tokens as the expression it replaces", () => {
  const pieces = [
    '"',
    '"""',
    "'",
    "'''",
    "\\",
    "\\\\",
    "@",
    "@@@",
    "\\@@@",
    "<",
    ">",
    "/*",
    "*/",
    "//",
    "#",
    "\n",
    " ",
    "a",
    "1.5e3:",
    "-.5:",
    "{",
    ";",
    "=",
    "\u2028",
    "\ud83d\ude00",
  ];
  let seed = 0x2f6e2b1;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let round = 0; round < 20000; round++) {
    let text = "";
    const length = 1 + Math.floor(random() * 24);
    for (let i = 0; i < length; i++)
      text += pieces[Math.floor(random() * pieces.length)];
    const lexer = new UsdaLexer(text);
    expect(
      ends(text, (start) => lexer.end(start)),
      JSON.stringify(text),
    ).toEqual(referenceEnds(text));
  }
});

it("keeps non-whitespace control bytes inside plain tokens", () => {
  const text = "a\0b\tname\x1fvalue\fkey\vfoo\u00a0bar";
  const lexer = new UsdaLexer(text);
  expect(ends(text, (start) => lexer.end(start))).toEqual(referenceEnds(text));
});

it("scans a quoted token of many megabytes without recursion", () => {
  const body = "a\\\"\\'b".repeat(1 << 21);
  for (const text of [
    '"' + body + '"',
    "'" + body + "'",
    '"""' + body + '"""',
    "'''" + body + "'''",
    "@@@" + body + "\\@@@" + body + "@@@",
    "@" + body + "@",
    "<" + body + ">",
    "/*" + body + "*/",
  ])
    expect(new UsdaLexer(text).end(0)).toBe(text.length);
  expect(new UsdaLexer('"' + body).end(0)).toBe(-1);
  expect(new UsdaLexer("@@@" + body).end(0)).toBe(2);
}, 180_000);

it("looks only once for the terminator of a form that has none", () => {
  for (const unit of ["/* ", '""" " \\', "''' ' \\", "@@@x "]) {
    const text = unit.repeat(400000) + (unit === "@@@x " ? "@" : "");
    const lexer = new UsdaLexer(text);
    let cursor = 0;
    while (cursor < text.length) {
      const end = lexer.end(cursor);
      if (end < 0) break;
      cursor = end;
    }
  }
}, 180_000);

it("loads a multi-megabyte USDA string and rejects an unterminated one with a typed error", async () => {
  const body = "x".repeat(3 << 20);
  const load = (text: string) =>
    createUsdLoader({ maximumDecodedBytes: 1 << 28 }).load(
      new Response(text),
      "big.usda",
    );
  for (const quote of ['"', "'", '"""', "'''"]) {
    const scene = await load(
      `#usda 1.0\ndef "X" {\nstring s = ${quote}${body}${quote}\n}\n`,
    );
    expect(scene.roots[0].properties.get("s")?.value).toBe(body);
  }
  await expect(
    load(`#usda 1.0\ndef "X" {\nstring s = "${body}\n}\n`),
  ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
});
