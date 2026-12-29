import { describe, expect, it, vi } from "vitest";
import {
  BUILTIN_MONARCH_LANGUAGES,
  MonarchState,
  MonarchTokenizer,
  SemanticTokensController,
  TokenizationController,
  getBuiltinMonarchLanguage,
  tokenizeText,
  type IMonarchLanguage,
  type ITokenizationState,
  type ITokensChangedEvent,
  type ITokensProvider,
  type LineToken,
  type SemanticTokensLegend,
} from "../src/editor/monarch.js";
import { TextModel } from "../src/editor/text-model.js";
import { EndOfLineSequence, Range } from "../src/editor/types.js";

/** Helper returning `{ text, type, language }` slices for easy token assertions. */
function sliceTokens(
  line: string,
  tokens: readonly LineToken[],
): {
  readonly text: string;
  readonly type: string;
  readonly language: string;
}[] {
  const out: {
    readonly text: string;
    readonly type: string;
    readonly language: string;
  }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const start = tokens[i].offset;
    const end = i + 1 < tokens.length ? tokens[i + 1].offset : line.length;
    out.push({
      text: line.slice(start, end),
      type: tokens[i].type,
      language: tokens[i].language,
    });
  }
  return out;
}

describe("MonarchState", () => {
  it("constructs immutable stacks, defaults empty stack to root, and supports push/pop/popAll/switchTo/withEmbedded", () => {
    const empty = new MonarchState([]);
    expect(empty.stack).toEqual(["root"]);
    expect(empty.currentState).toBe("root");
    expect(empty.embeddedLanguage).toBeNull();

    const s1 = empty.push("comment");
    const s2 = s1.push("comment");
    expect(s2.stack).toEqual(["root", "comment", "comment"]);
    expect(s2.currentState).toBe("comment");

    const popped = s2.pop();
    expect(popped.stack).toEqual(["root", "comment"]);
    expect(empty.pop()).toBe(empty);

    const poppedAll = s2.popAll();
    expect(poppedAll.stack).toEqual(["root"]);
    expect(empty.popAll()).toBe(empty);

    const switched = s2.switchTo("other");
    expect(switched.stack).toEqual(["other"]);
    expect(switched.switchTo("other")).toBe(switched);

    const embedded = switched.withEmbedded("css");
    expect(embedded.embeddedLanguage).toBe("css");
    expect(embedded.withEmbedded("css")).toBe(embedded);
    expect(embedded.withEmbedded(null).embeddedLanguage).toBeNull();

    const cloned = embedded.clone();
    expect(cloned).not.toBe(embedded);
    expect(cloned.equals(embedded)).toBe(true);
    expect(embedded.equals(embedded)).toBe(true);
    expect(embedded.equals(switched)).toBe(false);
    expect(s1.equals(s2)).toBe(false);
    expect(s1.equals(new MonarchState(["root", "string"]))).toBe(false);

    const foreign: ITokenizationState = {
      clone: () => foreign,
      equals: () => false,
    };
    expect(s1.equals(foreign)).toBe(false);
  });
});

describe("MonarchTokenizer core engine", () => {
  it("supports @state push, @push, @pop, @popall, switchTo, goBack, and nextEmbedded", () => {
    const grammar: IMonarchLanguage = {
      defaultToken: "invalid",
      start: "startState",
      tokenizer: {
        startState: [
          [/\s+/, ""],
          [/<style>/, { token: "tag", next: "@css", nextEmbedded: "css" }],
          [/\/\*/, { token: "comment", next: "nested" }],
          [/SWITCH/, { token: "keyword", switchTo: "@alt" }],
          [/LOOK(?==)/, { token: "keyword", goBack: 2 }],
          [/[a-zA-Z=]+/, "identifier"],
        ],
        nested: [
          [/\/\*/, { token: "comment", next: "@push" }],
          [/\*\//, { token: "comment", next: "@pop" }],
          [/ABORT/, { token: "keyword", next: "@popall" }],
          [/[^/*A]+|[/*A]/, "comment"],
        ],
        css: [
          [/<\/style>/, { token: "tag", next: "@pop", nextEmbedded: "@pop" }],
          [/[^<]+|</, "source.css"],
        ],
        alt: [
          [/\s+/, ""],
          [/\w+/, "string"],
        ],
      },
    };

    const tokenizer = new MonarchTokenizer("custom", grammar);
    const initial = tokenizer.getInitialState();
    expect(initial.currentState).toBe("startState");

    // Nested @push / @pop
    const r1 = tokenizer.tokenize("/* a /* b */ c */ x", initial);
    expect(sliceTokens("/* a /* b */ c */ x", r1.tokens)).toEqual([
      { text: "/* a /* b */ c */", type: "comment", language: "custom" },
      { text: " ", type: "", language: "custom" },
      { text: "x", type: "identifier", language: "custom" },
    ]);
    expect((r1.endState as MonarchState).stack).toEqual(["startState"]);

    // @popall exits deeply nested stack back to startState
    const r2 = tokenizer.tokenize("/* /* ABORT x", initial);
    expect((r2.endState as MonarchState).stack).toEqual(["startState"]);
    expect(sliceTokens("/* /* ABORT x", r2.tokens).at(-1)).toEqual({
      text: "x",
      type: "identifier",
      language: "custom",
    });

    // switchTo replaces the stack
    const r3 = tokenizer.tokenize("SWITCH hello", initial);
    expect((r3.endState as MonarchState).stack).toEqual(["alt"]);
    expect(sliceTokens("SWITCH hello", r3.tokens)).toEqual([
      { text: "SWITCH", type: "keyword", language: "custom" },
      { text: " ", type: "", language: "custom" },
      { text: "hello", type: "string", language: "custom" },
    ]);

    // goBack rewinds by 2 characters ("LOOK" -> "LO" keyword, then "OK=" identifier)
    const r4 = tokenizer.tokenize("LOOK=", initial);
    expect(sliceTokens("LOOK=", r4.tokens)).toEqual([
      { text: "LO", type: "keyword", language: "custom" },
      { text: "OK=", type: "identifier", language: "custom" },
    ]);

    // nextEmbedded updates LineToken.language and restores on @pop
    const r5 = tokenizer.tokenize("<style>body{}</style>x", initial);
    expect(sliceTokens("<style>body{}</style>x", r5.tokens)).toEqual([
      { text: "<style>", type: "tag", language: "custom" },
      { text: "body{}", type: "source.css", language: "css" },
      { text: "</style>", type: "tag", language: "css" },
      { text: "x", type: "identifier", language: "custom" },
    ]);
    expect((r5.endState as MonarchState).embeddedLanguage).toBeNull();
  });

  it("resolves nested, diamond, missing, and cyclic { include } directives safely", () => {
    const grammar: IMonarchLanguage = {
      tokenizer: {
        root: [
          { include: "@a" },
          { include: "b" },
          { include: "@nonexistent" },
          [/\s+/, ""],
        ],
        a: [{ include: "@b" }, { include: "@c" }, [/foo/, "keyword"]],
        b: [{ include: "@a" }, { include: "@c" }, [/bar/, "type"]],
        c: [{ include: "@c" }, [/\d+/, "number"]],
      },
    };

    const tokenizer = new MonarchTokenizer("inc", grammar);
    const res = tokenizer.tokenize("123 foo bar", tokenizer.getInitialState());
    expect(sliceTokens("123 foo bar", res.tokens)).toEqual([
      { text: "123", type: "number", language: "inc" },
      { text: " ", type: "", language: "inc" },
      { text: "foo", type: "keyword", language: "inc" },
      { text: " ", type: "", language: "inc" },
      { text: "bar", type: "type", language: "inc" },
    ]);
  });

  it("expands @key regex and string pattern references (including char classes, recursion, and escaped \\@)", () => {
    const grammar: IMonarchLanguage = {
      digit: "[0-9]",
      hexChar: "0-9a-fA-F",
      numberPat: /@digit+(?:\.@digit+)?/,
      selfRef: "@selfRef",
      symbols: /[+\-*]/,
      tokenizer: {
        root: [
          [/\s+/, ""],
          [/0x[@hexChar]+/, "number.hex"],
          [/@numberPat/, "number"],
          [/@symbols/, "operator"],
          ["\\@literal", "annotation"],
          [/@unknownProp/, "string"],
          ["@selfRef", "invalid"],
        ],
      },
    };

    const tokenizer = new MonarchTokenizer("pat", grammar);
    const line = "0x1aF 42.5 + @literal @unknownProp";
    const res = tokenizer.tokenize(line, tokenizer.getInitialState());
    expect(sliceTokens(line, res.tokens)).toEqual([
      { text: "0x1aF", type: "number.hex", language: "pat" },
      { text: " ", type: "", language: "pat" },
      { text: "42.5", type: "number", language: "pat" },
      { text: " ", type: "", language: "pat" },
      { text: "+", type: "operator", language: "pat" },
      { text: " ", type: "", language: "pat" },
      { text: "@literal", type: "annotation", language: "pat" },
      { text: " ", type: "", language: "pat" },
      { text: "@unknownProp", type: "string", language: "pat" },
    ]);
  });

  it("evaluates cases (@keywords, @typeKeywords, @operators, @eos, regex prop, regex key, invalid-regex literal, @default, unmatched) with ignoreCase", () => {
    const grammar: IMonarchLanguage = {
      defaultToken: "fallback",
      ignoreCase: true,
      tokenPostfix: ".sql",
      keywords: ["SELECT", "FROM"],
      typeKeywords: ["INT"],
      operators: ["="],
      upperRegex: /[A-Z]{4}/,
      nonStringArray: [1, 2, 3],
      tokenizer: {
        root: [
          [/\s+/, ""],
          [
            /[a-zA-Z_]+/,
            {
              cases: {
                "@keywords": "keyword",
                "@typeKeywords": "type",
                "@eos": "comment.eos",
                "@upperRegex": "constant",
                "foo|bar": "variable.special",
                "@default": "identifier",
              },
            },
          ],
          [
            /[+=[\]]/,
            {
              cases: {
                "@operators": "operator",
                "[": "delimiter.open",
                "+": { token: "operator.plus", next: "@afterPlus" },
              },
            },
          ],
        ],
        afterPlus: [
          [/\s+/, ""],
          [/\d+/, { token: "number", next: "@pop" }],
        ],
      },
    };

    const tokenizer = new MonarchTokenizer("sql", grammar);
    const line = "select INT = [ + 99 ] FOO abcd tail";
    const res = tokenizer.tokenize(line, tokenizer.getInitialState());
    expect(sliceTokens(line, res.tokens)).toEqual([
      { text: "select", type: "keyword.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "INT", type: "type.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "=", type: "operator.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "[", type: "delimiter.open.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "+", type: "operator.plus.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "99", type: "number.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "]", type: "fallback.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "FOO", type: "variable.special.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "abcd", type: "constant.sql", language: "sql" },
      { text: " ", type: "", language: "sql" },
      { text: "tail", type: "comment.eos.sql", language: "sql" },
    ]);
  });

  it("handles capture group array actions, optional groups, uncaptured gaps, $0/$1/$S0 substitutions, @brackets, and tokenPostfix dedupe", () => {
    const grammar: IMonarchLanguage = {
      defaultToken: "gap",
      tokenPostfix: ".demo",
      brackets: [{ open: "(", close: ")", token: "delimiter.paren" }],
      tokenizer: {
        root: [
          [/\s+/, ""],
          [/(\()([a-z]+)(\))/, ["@brackets", "keyword.demo", "@brackets"]],
          [/(\[)(\d+)?-(\w+)!\]/, ["@brackets", "number", "variable"]],
          [/(\w+):(\w+)/, "tag.$1.$2.$S0.$9"],
          [/(\{)/u, "@brackets"],
          [/([A-Z]+)/i, "$0"],
        ],
      },
    };

    const tokenizer = new MonarchTokenizer("demo", grammar);
    const line = "(if) [-abc!] [5-xyz!] key:val {";
    const res = tokenizer.tokenize(line, tokenizer.getInitialState());
    expect(sliceTokens(line, res.tokens)).toEqual([
      { text: "(", type: "delimiter.paren.demo", language: "demo" },
      { text: "if", type: "keyword.demo", language: "demo" },
      { text: ")", type: "delimiter.paren.demo", language: "demo" },
      { text: " ", type: "", language: "demo" },
      { text: "[", type: "delimiter.bracket.demo", language: "demo" },
      { text: "-", type: "gap.demo", language: "demo" },
      { text: "abc", type: "variable.demo", language: "demo" },
      { text: "!]", type: "gap.demo", language: "demo" },
      { text: " ", type: "", language: "demo" },
      { text: "[", type: "delimiter.bracket.demo", language: "demo" },
      { text: "5", type: "number.demo", language: "demo" },
      { text: "-", type: "gap.demo", language: "demo" },
      { text: "xyz", type: "variable.demo", language: "demo" },
      { text: "!]", type: "gap.demo", language: "demo" },
      { text: " ", type: "", language: "demo" },
      { text: "key:val", type: "tag.key.val.root..demo", language: "demo" },
      { text: " ", type: "", language: "demo" },
      { text: "{", type: "delimiter.bracket.demo", language: "demo" },
    ]);
  });

  it("guards against zero-length infinite loops (same-state, goBack, and mutual state cycles) and handles empty lines / foreign states", () => {
    const hostileGrammar: IMonarchLanguage = {
      defaultToken: "recovered",
      tokenizer: {
        root: [
          [/(?=a)/, "zero"],
          [/b/, { token: "b", goBack: 5 }],
          [/(?=c)/, { token: "", next: "@ping" }],
          [/d/, { next: "@unknownState" }],
        ],
        ping: [[/(?=c)/, { token: "", next: "@pong" }]],
        pong: [[/(?=c)/, { token: "", next: "@ping" }]],
      },
    };

    const tokenizer = new MonarchTokenizer("hostile", hostileGrammar);
    const foreign: ITokenizationState = {
      clone: () => foreign,
      equals: () => false,
    };

    // Empty line returns no tokens
    const emptyRes = tokenizer.tokenize("", foreign);
    expect(emptyRes.tokens).toEqual([]);
    expect((emptyRes.endState as MonarchState).currentState).toBe("root");

    // Zero-length match, excessive goBack, mutual zero-width cycle, unknown state, and unmatched char
    const res = tokenizer.tokenize("abcd!", tokenizer.getInitialState());
    expect(res.tokens.length).toBeGreaterThan(0);
    // Every character must be covered deterministically without hanging
    expect(res.tokens[0].offset).toBe(0);
    expect(res.tokens.every((t) => t.offset < 5)).toBe(true);
    expect(sliceTokens("abcd!", res.tokens)).toEqual([
      { text: "abcd!", type: "recovered", language: "hostile" },
    ]);

    // Empty tokenizer falls back to defaultToken cleanly
    const emptyTokenizer = new MonarchTokenizer("empty", {
      defaultToken: "plain",
      tokenizer: {},
    });
    expect(
      sliceTokens(
        "xy",
        emptyTokenizer.tokenize("xy", emptyTokenizer.getInitialState()).tokens,
      ),
    ).toEqual([{ text: "xy", type: "plain", language: "empty" }]);

    // Case-sensitive cases with @regexProp, @unknownLiteral, and invalid-regex literal
    const csTokenizer = new MonarchTokenizer("cs", {
      caps: /[A-Z]{2}/,
      tokenizer: {
        root: [
          [/\s+/, ""],
          [
            /@?[A-Za-z[\]]+/,
            {
              cases: {
                "@caps": "constant",
                "@tag": "annotation",
                "[": "bracket",
                "@default": "id",
              },
            },
          ],
        ],
      },
    });
    expect(
      sliceTokens(
        "AB ab @tag [",
        csTokenizer.tokenize("AB ab @tag [", csTokenizer.getInitialState())
          .tokens,
      ),
    ).toEqual([
      { text: "AB", type: "constant", language: "cs" },
      { text: " ", type: "", language: "cs" },
      { text: "ab", type: "id", language: "cs" },
      { text: " ", type: "", language: "cs" },
      { text: "@tag", type: "annotation", language: "cs" },
      { text: " ", type: "", language: "cs" },
      { text: "[", type: "bracket", language: "cs" },
    ]);
  });
});

describe("Built-in Monarch grammars & tokenizeText", () => {
  it("exposes all 10 built-in languages and safely rejects unknown or prototype keys", () => {
    const expected = [
      "plaintext",
      "javascript",
      "typescript",
      "json",
      "html",
      "css",
      "markdown",
      "python",
      "glsl",
      "wgsl",
    ];
    for (const id of expected) {
      expect(BUILTIN_MONARCH_LANGUAGES[id]).toBeDefined();
      expect(getBuiltinMonarchLanguage(id)).toBe(BUILTIN_MONARCH_LANGUAGES[id]);
    }
    expect(getBuiltinMonarchLanguage("unknown-lang")).toBeNull();
    expect(getBuiltinMonarchLanguage("toString")).toBeNull();
  });

  it("tokenizes plaintext and unknown languages cleanly with tokenizeText", () => {
    const plain = tokenizeText("hello\r\nworld", "plaintext");
    expect(plain).toEqual([
      [{ offset: 0, type: "", language: "plaintext" }],
      [{ offset: 0, type: "", language: "plaintext" }],
    ]);

    const fallback = tokenizeText("abc", "nonexistent");
    expect(fallback).toEqual([
      [{ offset: 0, type: "", language: "nonexistent" }],
    ]);

    const customProvider: ITokensProvider = {
      getInitialState: () => new MonarchState(["root"]),
      tokenize: (_line, state) => ({
        tokens: [{ offset: 0, type: "custom", language: "my-lang" }],
        endState: state.clone(),
      }),
    };
    expect(tokenizeText("a\nb", "my-lang", customProvider)).toEqual([
      [{ offset: 0, type: "custom", language: "my-lang" }],
      [{ offset: 0, type: "custom", language: "my-lang" }],
    ]);
  });

  it("tokenizes javascript (keywords, strings, template literals, numbers, single & multiline comments)", () => {
    const code = [
      "const count = 0xff + 3.14; // note",
      'const msg = "hi\\n" + `val=${count + 1}`;',
      "/** doc",
      " * line 2",
      " */",
      "/* block",
      "   still comment */ return count;",
    ].join("\n");

    const lines = tokenizeText(code, "javascript");
    const line0 = sliceTokens(code.split("\n")[0], lines[0]);
    expect(line0.find((t) => t.text === "const")?.type).toBe("keyword.js");
    expect(line0.find((t) => t.text === "0xff")?.type).toBe("number.hex.js");
    expect(line0.find((t) => t.text === "3.14")?.type).toBe("number.float.js");
    expect(line0.find((t) => t.text === "// note")?.type).toBe("comment.js");

    const line1 = sliceTokens(code.split("\n")[1], lines[1]);
    expect(line1.find((t) => t.text === "\\n")?.type).toBe("string.escape.js");
    expect(line1.find((t) => t.text === "${")?.type).toBe(
      "delimiter.bracket.js",
    );
    expect(line1.find((t) => t.text === "1")?.type).toBe("number.js");

    // Multiline JSDoc & block comment carry state across lines
    expect(lines[2][0].type).toBe("comment.doc.js");
    expect(lines[3][0].type).toBe("comment.doc.js");
    expect(lines[4][0].type).toBe("comment.doc.js");
    expect(lines[5][0].type).toBe("comment.js");
    const line6 = sliceTokens(code.split("\n")[6], lines[6]);
    expect(line6[0].type).toBe("comment.js");
    expect(line6.find((t) => t.text === "return")?.type).toBe("keyword.js");
  });

  it("tokenizes typescript (typeKeywords, decorators, interfaces, multiline comments)", () => {
    const code = [
      "@sealed",
      "interface User { readonly id: number; name: string; }",
      "/* multi",
      "   comment */ const ok: boolean = true;",
    ].join("\n");

    const lines = tokenizeText(code, "typescript");
    expect(lines[0][0].type).toBe("annotation.ts");
    const line1 = sliceTokens(code.split("\n")[1], lines[1]);
    expect(line1.find((t) => t.text === "interface")?.type).toBe("keyword.ts");
    expect(line1.find((t) => t.text === "readonly")?.type).toBe("keyword.ts");
    expect(line1.find((t) => t.text === "number")?.type).toBe("type.ts");
    expect(line1.find((t) => t.text === "string")?.type).toBe("type.ts");
    expect(lines[2][0].type).toBe("comment.ts");
    const line3 = sliceTokens(code.split("\n")[3], lines[3]);
    expect(line3[0].type).toBe("comment.ts");
    expect(line3.find((t) => t.text === "boolean")?.type).toBe("type.ts");
  });

  it("tokenizes json (keys, escaped string values, numbers, booleans, null)", () => {
    const code =
      '{"name": "four\\u004aS", "count": -42.5e1, "ok": true, "x": null}';
    const lines = tokenizeText(code, "json");
    const tokens = sliceTokens(code, lines[0]);
    expect(tokens.find((t) => t.text === '"name"')?.type).toBe(
      "string.key.json",
    );
    expect(tokens.find((t) => t.text === '"four')?.type).toBe(
      "string.value.json",
    );
    expect(tokens.find((t) => t.text === "\\u004a")?.type).toBe(
      "string.escape.json",
    );
    expect(tokens.find((t) => t.text === "-42.5e1")?.type).toBe("number.json");
    expect(tokens.find((t) => t.text === "true")?.type).toBe("keyword.json");
    expect(tokens.find((t) => t.text === "null")?.type).toBe("keyword.json");
  });

  it("tokenizes html (doctype, tags, attributes, entities, multiline comments)", () => {
    const code = [
      "<!DOCTYPE html>",
      '<div class="card" disabled>Hi &amp; bye</div>',
      "<!-- start",
      "  middle --><span>ok</span>",
    ].join("\n");

    const lines = tokenizeText(code, "html");
    expect(lines[0][0].type).toBe("metatag.html");
    const line1 = sliceTokens(code.split("\n")[1], lines[1]);
    expect(line1.find((t) => t.text === "div")?.type).toBe("tag.html");
    expect(line1.find((t) => t.text === "class")?.type).toBe(
      "attribute.name.html",
    );
    expect(line1.find((t) => t.text === '"card"')?.type).toBe(
      "attribute.value.html",
    );
    expect(line1.find((t) => t.text === "disabled")?.type).toBe(
      "attribute.name.html",
    );
    expect(line1.find((t) => t.text === "&amp;")?.type).toBe(
      "string.escape.html",
    );
    expect(lines[2][0].type).toBe("comment.html");
    const line3 = sliceTokens(code.split("\n")[3], lines[3]);
    expect(line3[0].type).toBe("comment.html");
    expect(line3.find((t) => t.text === "span")?.type).toBe("tag.html");
  });

  it("tokenizes css (at-rules, selectors, properties, hex colors, units, functions, !important, multiline comments)", () => {
    const code = [
      "/* theme",
      "   vars */",
      "@media (min-width: 768px) {",
      "  .btn#main:hover {",
      "    color: #ff00aa !important;",
      "    margin: 12px 1.5rem;",
      "    background: rgba(0, 0, 0, 0.5);",
      "  }",
      "}",
    ].join("\n");

    const lines = tokenizeText(code, "css");
    expect(lines[0][0].type).toBe("comment.css");
    expect(lines[1][0].type).toBe("comment.css");
    const line2 = sliceTokens(code.split("\n")[2], lines[2]);
    expect(line2.find((t) => t.text === "@media")?.type).toBe("keyword.css");
    const line4 = sliceTokens(code.split("\n")[4], lines[4]);
    expect(line4.find((t) => t.text === "color")?.type).toBe(
      "attribute.name.css",
    );
    expect(line4.find((t) => t.text === "#ff00aa")?.type).toBe(
      "number.hex.css",
    );
    expect(line4.find((t) => t.text === "!important")?.type).toBe(
      "keyword.css",
    );
    const line5 = sliceTokens(code.split("\n")[5], lines[5]);
    expect(line5.find((t) => t.text === "12px")?.type).toBe("number.css");
    const line6 = sliceTokens(code.split("\n")[6], lines[6]);
    expect(line6.find((t) => t.text === "rgba")?.type).toBe(
      "support.function.css",
    );
  });

  it("tokenizes markdown (headings, lists, quotes, inline styles, links, multiline fenced code blocks)", () => {
    const code = [
      "# Title",
      "> quote",
      "- **bold** *em* `code` [ref](https://fourjs.dev)",
      "```ts",
      "const x = 1;",
      "```",
      "plain",
    ].join("\n");

    const lines = tokenizeText(code, "markdown");
    expect(lines[0][0].type).toBe("keyword.heading.md");
    expect(lines[1][0].type).toBe("comment.quote.md");
    const line2 = sliceTokens(code.split("\n")[2], lines[2]);
    expect(line2.find((t) => t.text === "- ")?.type).toBe("keyword.list.md");
    expect(line2.find((t) => t.text === "**bold**")?.type).toBe("strong.md");
    expect(line2.find((t) => t.text === "*em*")?.type).toBe("emphasis.md");
    expect(line2.find((t) => t.text === "`code`")?.type).toBe("string.code.md");
    expect(
      line2.find((t) => t.text === "[ref](https://fourjs.dev)")?.type,
    ).toBe("string.link.md");
    const line3 = sliceTokens(code.split("\n")[3], lines[3]);
    expect(line3.find((t) => t.text === "ts")?.type).toBe(
      "variable.language.md",
    );
    expect(lines[4][0].type).toBe("string.code.md");
    expect(lines[5][0].type).toBe("string.code.md");
    expect(lines[6][0].type).toBe("");
  });

  it("tokenizes python (decorators, keywords, types, # comments, numbers, multiline triple-quoted strings)", () => {
    const code = [
      "@dataclass",
      "def add(a: int, b: float) -> float: # sum",
      '    """multi',
      '    docstring"""',
      "    return a + b + 0x10",
    ].join("\n");

    const lines = tokenizeText(code, "python");
    expect(lines[0][0].type).toBe("annotation.py");
    const line1 = sliceTokens(code.split("\n")[1], lines[1]);
    expect(line1.find((t) => t.text === "def")?.type).toBe("keyword.py");
    expect(line1.find((t) => t.text === "int")?.type).toBe("type.py");
    expect(line1.find((t) => t.text === "float")?.type).toBe("type.py");
    expect(line1.find((t) => t.text === "->")?.type).toBe("operator.py");
    expect(line1.find((t) => t.text === "# sum")?.type).toBe("comment.py");
    expect(
      sliceTokens(code.split("\n")[2], lines[2]).some(
        (t) => t.type === "string.py",
      ),
    ).toBe(true);
    expect(
      sliceTokens(code.split("\n")[3], lines[3]).some(
        (t) => t.type === "string.py",
      ),
    ).toBe(true);
    const line4 = sliceTokens(code.split("\n")[4], lines[4]);
    expect(line4.find((t) => t.text === "return")?.type).toBe("keyword.py");
    expect(line4.find((t) => t.text === "0x10")?.type).toBe("number.hex.py");
  });

  it("tokenizes glsl (preprocessor, uniforms, vectors, floats, single & multiline comments)", () => {
    const code = [
      "#version 300 es",
      "uniform mat4 uModel;",
      "/* shader",
      "   body */ vec3 n = vec3(0.0, 1.0f, 0.0); // up",
    ].join("\n");

    const lines = tokenizeText(code, "glsl");
    expect(lines[0][0].type).toBe("metatag.glsl");
    const line1 = sliceTokens(code.split("\n")[1], lines[1]);
    expect(line1.find((t) => t.text === "uniform")?.type).toBe("keyword.glsl");
    expect(line1.find((t) => t.text === "mat4")?.type).toBe("type.glsl");
    expect(lines[2][0].type).toBe("comment.glsl");
    const line3 = sliceTokens(code.split("\n")[3], lines[3]);
    expect(line3[0].type).toBe("comment.glsl");
    expect(line3.find((t) => t.text === "vec3")?.type).toBe("type.glsl");
    expect(line3.find((t) => t.text === "1.0f")?.type).toBe(
      "number.float.glsl",
    );
    expect(line3.find((t) => t.text === "// up")?.type).toBe("comment.glsl");
  });

  it("tokenizes wgsl (attributes, keywords, types, nested multiline comments, numbers)", () => {
    const code = [
      "@vertex",
      "fn vs_main(@location(0) pos: vec3f) -> @builtin(position) vec4f {",
      "  /* outer /* nested",
      "     still nested */ outer */",
      "  return vec4f(pos, 1.0f);",
      "}",
    ].join("\n");

    const lines = tokenizeText(code, "wgsl");
    expect(lines[0][0].type).toBe("annotation.wgsl");
    const line1 = sliceTokens(code.split("\n")[1], lines[1]);
    expect(line1.find((t) => t.text === "fn")?.type).toBe("keyword.wgsl");
    expect(line1.find((t) => t.text === "@location")?.type).toBe(
      "annotation.wgsl",
    );
    expect(line1.find((t) => t.text === "vec3f")?.type).toBe("type.wgsl");
    expect(line1.find((t) => t.text === "->")?.type).toBe("operator.wgsl");
    expect(line1.find((t) => t.text === "vec4f")?.type).toBe("type.wgsl");
    // Nested comment spans lines 2 and 3
    expect(
      sliceTokens(code.split("\n")[2], lines[2]).some(
        (t) => t.type === "comment.wgsl",
      ),
    ).toBe(true);
    expect(
      sliceTokens(code.split("\n")[3], lines[3]).some(
        (t) => t.type === "comment.wgsl",
      ),
    ).toBe(true);
    const line4 = sliceTokens(code.split("\n")[4], lines[4]);
    expect(line4.find((t) => t.text === "return")?.type).toBe("keyword.wgsl");
    expect(line4.find((t) => t.text === "1.0f")?.type).toBe(
      "number.float.wgsl",
    );
  });
});

describe("TokenizationController", () => {
  it("tokenizes lazily on getLineTokens and serves subsequent reads from cache", () => {
    const lines = Array.from({ length: 50 }, (_, i) => `const v${i} = ${i};`);
    const model = new TextModel(lines.join("\n"), "typescript");
    const base = new MonarchTokenizer(
      "typescript",
      BUILTIN_MONARCH_LANGUAGES.typescript,
    );
    const spy = vi.spyOn(base, "tokenize");
    const controller = new TokenizationController(model, base);

    expect(controller.validUpToLine).toBe(0);
    expect(controller.getLineEndState(1)).toBeNull();

    const t10 = controller.getLineTokens(10);
    expect(t10[0].type).toBe("keyword.ts");
    expect(controller.validUpToLine).toBe(10);
    expect(spy).toHaveBeenCalledTimes(10);
    expect(controller.getLineEndState(10)).not.toBeNull();
    expect(controller.getLineEndState(11)).toBeNull();

    // Cached read does not invoke tokenizer again
    spy.mockClear();
    expect(controller.getLineTokens(5)[0].type).toBe("keyword.ts");
    expect(controller.forceTokenize(10)[0].type).toBe("keyword.ts");
    expect(spy).toHaveBeenCalledTimes(0);

    // Out of range returns empty / null safely
    expect(controller.getLineTokens(0)).toEqual([]);
    expect(controller.getLineTokens(999)).toEqual([]);
    expect(controller.getLineEndState(0)).toBeNull();
    expect(controller.getLineEndState(999)).toBeNull();

    controller.dispose();
    model.dispose();
  });

  it("converges after 1 line on single-line edit in a 2,500-line file", () => {
    const totalLines = 2500;
    const text = Array.from(
      { length: totalLines },
      (_, i) => `const item${i} = ${i};`,
    ).join("\n");
    const model = new TextModel(text, "typescript");
    const tokenizer = new MonarchTokenizer(
      "typescript",
      BUILTIN_MONARCH_LANGUAGES.typescript,
    );
    const spy = vi.spyOn(tokenizer, "tokenize");
    const controller = new TokenizationController(model, tokenizer);

    // Prime full cache
    controller.forceTokenize(totalLines);
    expect(controller.validUpToLine).toBe(totalLines);
    spy.mockClear();

    const events: ITokensChangedEvent[] = [];
    controller.onDidChangeTokens((e) => events.push(e));

    // Edit line 500 without changing end-of-line state
    model.applyEdits([
      { range: new Range(500, 1, 500, 21), text: "let updated = 999;" },
    ]);
    expect(controller.validUpToLine).toBe(499);
    expect(controller.getLineEndState(500)).toBeNull();

    // Revalidate from line 500 -> MUST stop immediately after 1 line!
    const res = controller.revalidateFrom(500);
    expect(res).toEqual({
      fromLineNumber: 500,
      toLineNumber: 500,
      linesTokenized: 1,
      converged: true,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(controller.validUpToLine).toBe(totalLines);
    expect(events).toEqual([
      { ranges: [{ fromLineNumber: 500, toLineNumber: 500 }] },
    ]);

    // Reading line 2400 afterwards hits cache with 0 tokenizer calls
    spy.mockClear();
    expect(controller.getLineTokens(2400)[0].type).toBe("keyword.ts");
    expect(spy).toHaveBeenCalledTimes(0);

    controller.dispose();
    model.dispose();
  });

  it("propagates multiline block comment open/close across lines and stops once state converges", () => {
    const model = new TextModel(
      [
        "const a = 1;",
        "const b = 2;",
        "const c = 3;",
        "const d = 4;",
        "const e = 5; */",
        "const f = 6;",
        "const g = 7;",
      ].join("\n"),
      "typescript",
    );
    const tokenizer = new MonarchTokenizer(
      "typescript",
      BUILTIN_MONARCH_LANGUAGES.typescript,
    );
    const spy = vi.spyOn(tokenizer, "tokenize");
    const controller = new TokenizationController(model, tokenizer);

    controller.forceTokenize(7);
    expect(controller.getLineTokens(3)[0].type).toBe("keyword.ts");
    spy.mockClear();

    // Open multiline comment on line 2 -> propagates through line 5 (where `*/` closes it!)
    model.applyEdits([{ range: new Range(2, 1, 2, 1), text: "/* " }]);
    const openRes = controller.revalidateFrom(2);
    expect(openRes.fromLineNumber).toBe(2);
    expect(openRes.toLineNumber).toBe(5);
    expect(openRes.linesTokenized).toBe(4);
    expect(openRes.converged).toBe(true);
    expect(controller.validUpToLine).toBe(7);

    // Lines 3 and 4 are now comments, line 6 remains keyword untouched
    expect(controller.getLineTokens(3)[0].type).toBe("comment.ts");
    expect(controller.getLineTokens(4)[0].type).toBe("comment.ts");
    expect(controller.getLineTokens(6)[0].type).toBe("keyword.ts");

    // Remove the opening `/* ` on line 2 -> propagates through line 5 and restores keywords
    spy.mockClear();
    model.applyEdits([{ range: new Range(2, 1, 2, 4), text: "" }]);
    const closeRes = controller.revalidateFrom(2);
    expect(closeRes.fromLineNumber).toBe(2);
    expect(closeRes.toLineNumber).toBe(5);
    expect(closeRes.linesTokenized).toBe(4);
    expect(controller.getLineTokens(3)[0].type).toBe("keyword.ts");

    controller.dispose();
    model.dispose();
  });

  it("shifts cached lines across insertions, deletions, multi-line edits, flushes, and ignores EOL-only changes", () => {
    const model = new TextModel(
      Array.from({ length: 20 }, (_, i) => `const x${i} = ${i};`).join("\n"),
      "javascript",
    );
    const tokenizer = new MonarchTokenizer(
      "javascript",
      BUILTIN_MONARCH_LANGUAGES.javascript,
    );
    const spy = vi.spyOn(tokenizer, "tokenize");
    const controller = new TokenizationController(model, tokenizer);
    const events: ITokensChangedEvent[] = [];
    controller.onDidChangeTokens((e) => events.push(e));

    controller.forceTokenize(20);
    spy.mockClear();
    events.length = 0;

    // EOL-only change keeps cache intact
    model.setEOL(EndOfLineSequence.CRLF);
    expect(controller.validUpToLine).toBe(20);
    expect(controller.getLineTokens(15)[0].type).toBe("keyword.js");
    expect(spy).toHaveBeenCalledTimes(0);

    // Insert 2 new lines at line 5 (1 line -> 3 lines)
    model.applyEdits([
      {
        range: new Range(5, 1, 5, 1),
        text: "const ins1 = 1;\nconst ins2 = 2;\n",
      },
    ]);
    expect(model.getLineCount()).toBe(22);
    const insRes = controller.revalidateFrom(5);
    expect(insRes.linesTokenized).toBe(3);
    expect(insRes.converged).toBe(true);
    expect(controller.validUpToLine).toBe(22);

    // Delete lines 6..9 (4 lines -> 1 line)
    spy.mockClear();
    model.applyEdits([{ range: new Range(6, 1, 9, 1), text: "" }]);
    expect(model.getLineCount()).toBe(19);
    const delRes = controller.revalidateFrom(6);
    expect(delRes.linesTokenized).toBe(1);
    expect(delRes.converged).toBe(true);
    expect(controller.validUpToLine).toBe(19);

    // Same-span multi-line replacement (2 lines -> 2 lines)
    spy.mockClear();
    model.applyEdits([
      {
        range: new Range(3, 1, 4, 15),
        text: "let r1 = 1;\nlet r2 = 2;",
      },
    ]);
    const sameSpanRes = controller.revalidateFrom(3);
    expect(sameSpanRes.linesTokenized).toBe(2);
    expect(sameSpanRes.converged).toBe(true);

    // Two disjoint edits before reading a later line
    spy.mockClear();
    model.applyEdits([
      { range: new Range(2, 1, 2, 6), text: "let  " },
      { range: new Range(10, 1, 10, 6), text: "let  " },
    ]);
    expect(controller.getLineTokens(15)[0].type).toBe("keyword.js");
    // Only the 2 edited lines were re-tokenized
    expect(spy).toHaveBeenCalledTimes(2);
    expect(controller.validUpToLine).toBe(19);

    // setValue flush resets cache and fires full range event
    events.length = 0;
    model.setValue("let a = 1;\nlet b = 2;");
    expect(controller.validUpToLine).toBe(0);
    expect(events).toEqual([
      { ranges: [{ fromLineNumber: 1, toLineNumber: 2 }] },
    ]);

    // maxLines budget bounds revalidation
    const bounded = controller.revalidateFrom(1, 1);
    expect(bounded.linesTokenized).toBe(1);
    expect(bounded.converged).toBe(false);
    expect(controller.validUpToLine).toBe(1);

    // Revalidating with maxLines=0 is a safe no-op
    const zeroBudget = controller.revalidateFrom(2, 0);
    expect(zeroBudget.linesTokenized).toBe(0);

    // Reaching EOF sets converged=true
    const toEof = controller.revalidateFrom(2);
    expect(toEof.linesTokenized).toBe(1);
    expect(toEof.converged).toBe(true);

    // setTokensProvider(null) clears cache and returns empty tokens
    controller.setTokensProvider(null);
    expect(controller.getLineTokens(1)).toEqual([]);
    expect(controller.getLineEndState(1)).toBeNull();
    expect(controller.revalidateFrom(1).linesTokenized).toBe(0);

    // Revalidating from line 3 when validUpToLine is 0 backfills lines 1..3 first
    const backfillModel = new TextModel(
      "const a = 1;\nconst b = 2;\nconst c = 3;",
      "javascript",
    );
    const backfillCtrl = new TokenizationController(backfillModel, tokenizer);
    const backfillRes = backfillCtrl.revalidateFrom(3);
    expect(backfillRes.fromLineNumber).toBe(1);
    expect(backfillRes.toLineNumber).toBe(3);
    expect(backfillRes.linesTokenized).toBe(3);
    expect(backfillRes.converged).toBe(true);
    backfillCtrl.dispose();
    backfillModel.dispose();

    // dispose is idempotent and disables further updates
    controller.dispose();
    controller.dispose();
    controller.setTokensProvider(tokenizer);
    expect(controller.getLineTokens(1)).toEqual([]);
    model.setValue("const afterDispose = 1;");
    expect(controller.validUpToLine).toBe(0);
    model.dispose();
  });
});

describe("SemanticTokensController", () => {
  const legend: SemanticTokensLegend = {
    tokenTypes: ["namespace", "class", "function", "variable", "property"],
    tokenModifiers: ["declaration", "readonly", "static", "async"],
  };

  it("decodes full 5-int delta-encoded tokens with modifier bitmasks and handles late setLegend", () => {
    const controller = new SemanticTokensController();
    expect(controller.legend).toBeNull();
    expect(controller.resultId).toBeUndefined();

    // Apply tokens BEFORE legend is set
    const data = new Uint32Array([
      // Line 0, col 6, len 3, type=3 (variable), mods=0b0011 (declaration | readonly)
      0,
      6, 3, 3, 0b0011,
      // Line 0, col 6+6=12, len 4, type=2 (function), mods=0b1000 (async)
      0, 6, 4, 2, 0b1000,
      // Line 2 (0+2), col 2, len 5, type=1 (class), mods=0
      2, 2, 5, 1, 0,
      // Zero-length token (ignored)
      0, 5, 0, 1, 0,
      // Out-of-bounds tokenTypeIndex (ignored)
      0, 5, 3, 99, 0,
    ]);
    controller.applyFullTokens({ resultId: "v1", data });
    expect(controller.resultId).toBe("v1");
    expect(controller.getLineSemanticTokens(1)).toEqual([]);

    // Now set legend -> triggers immediate decoding
    controller.setLegend(legend);
    expect(controller.legend?.tokenTypes).toEqual(legend.tokenTypes);

    expect(controller.getLineSemanticTokens(1)).toEqual([
      {
        startColumn: 7,
        endColumn: 10,
        tokenType: "variable",
        tokenModifiers: ["declaration", "readonly"],
      },
      {
        startColumn: 13,
        endColumn: 17,
        tokenType: "function",
        tokenModifiers: ["async"],
      },
    ]);
    expect(controller.getLineSemanticTokens(2)).toEqual([]);
    expect(controller.getLineSemanticTokens(3)).toEqual([
      {
        startColumn: 3,
        endColumn: 8,
        tokenType: "class",
        tokenModifiers: [],
      },
    ]);
  });

  it("applies incremental delta edits (insert, replace, delete, unsorted batches, empty edits)", () => {
    const controller = new SemanticTokensController();
    controller.setLegend(legend);

    // 2 tokens: line 1 col 1..4 (variable), line 2 col 1..5 (function)
    controller.applyFullTokens({
      resultId: "r1",
      data: new Uint32Array([0, 0, 3, 3, 0, 1, 0, 4, 2, 0b0100]),
    });

    // Empty edits only updates resultId
    controller.applyDeltaEdits({ resultId: "r2", edits: [] });
    expect(controller.resultId).toBe("r2");
    expect(controller.getLineSemanticTokens(1).length).toBe(1);

    // Unsorted multi-edit: replace token 2's type+mods AND insert a new token at the start
    controller.applyDeltaEdits({
      resultId: "r3",
      edits: [
        // Replace token 2 (indices 5..10): line delta 1, col 2, len 6, property, readonly
        {
          start: 5,
          deleteCount: 5,
          data: new Uint32Array([1, 2, 6, 4, 0b0010]),
        },
        // Replace token 1's type from variable(3) to namespace(0)
        {
          start: 3,
          deleteCount: 1,
          data: new Uint32Array([0]),
        },
      ],
    });

    expect(controller.resultId).toBe("r3");
    expect(controller.getLineSemanticTokens(1)).toEqual([
      {
        startColumn: 1,
        endColumn: 4,
        tokenType: "namespace",
        tokenModifiers: [],
      },
    ]);
    expect(controller.getLineSemanticTokens(2)).toEqual([
      {
        startColumn: 3,
        endColumn: 9,
        tokenType: "property",
        tokenModifiers: ["readonly"],
      },
    ]);

    // Replace at index 0 leaving untouched tail copied cleanly
    controller.applyDeltaEdits({
      resultId: "r3b",
      edits: [
        {
          start: 0,
          deleteCount: 5,
          data: new Uint32Array([0, 1, 2, 1, 0]),
        },
      ],
    });
    expect(controller.getLineSemanticTokens(1)).toEqual([
      {
        startColumn: 2,
        endColumn: 4,
        tokenType: "class",
        tokenModifiers: [],
      },
    ]);
    expect(controller.getLineSemanticTokens(2)).toEqual([
      {
        startColumn: 3,
        endColumn: 9,
        tokenType: "property",
        tokenModifiers: ["readonly"],
      },
    ]);

    // Delete second token completely
    controller.applyDeltaEdits({
      resultId: "r4",
      edits: [{ start: 5, deleteCount: 5 }],
    });
    expect(controller.getLineSemanticTokens(2)).toEqual([]);

    // Clear resets tokens & resultId while preserving legend
    controller.clear();
    expect(controller.resultId).toBeUndefined();
    expect(controller.getLineSemanticTokens(1)).toEqual([]);
    expect(controller.legend).not.toBeNull();
  });

  it("merges semantic tokens cleanly over Monarch syntax tokens (override, split, span-across, coalesce, edge cases)", () => {
    const controller = new SemanticTokensController();
    controller.setLegend(legend);

    // Line 1: "const foo = bar();" (len 19)
    const line1 = "const foo = bar();";
    const syntax1 = tokenizeText(line1, "typescript")[0];

    // Semantic tokens on line 1:
    // - "foo" (0-based 6..9 -> col 7..10): variable.declaration.readonly
    // - "bar" (0-based 12..15 -> col 13..16): function
    // Line 2: partial split inside a single syntax token "abcdef" (col 3..5 -> 0-based 2..4)
    // Line 3: out-of-range semantic token past lineLength
    controller.applyFullTokens({
      data: new Uint32Array([
        0, 6, 3, 3, 0b0011, 0, 6, 3, 2, 0, 1, 2, 2, 1, 0, 1, 50, 5, 1, 0,
      ]),
    });

    const merged1 = controller.mergeWithSyntaxTokens(1, line1.length, syntax1);
    expect(sliceTokens(line1, merged1)).toEqual([
      { text: "const", type: "keyword.ts", language: "typescript" },
      { text: " ", type: "", language: "typescript" },
      {
        text: "foo",
        type: "variable.declaration.readonly",
        language: "typescript",
      },
      { text: " ", type: "", language: "typescript" },
      { text: "=", type: "operator.ts", language: "typescript" },
      { text: " ", type: "", language: "typescript" },
      { text: "bar", type: "function", language: "typescript" },
      {
        text: "()",
        type: "delimiter.parenthesis.ts",
        language: "typescript",
      },
      { text: ";", type: "delimiter.ts", language: "typescript" },
    ]);

    // Splitting a single syntax span [0..6) in the middle [2..4)
    const split = controller.mergeWithSyntaxTokens(2, 6, [
      { offset: 0, type: "identifier", language: "ts" },
    ]);
    expect(sliceTokens("abcdef", split)).toEqual([
      { text: "ab", type: "identifier", language: "ts" },
      { text: "cd", type: "class", language: "ts" },
      { text: "ef", type: "identifier", language: "ts" },
    ]);

    // Merging when syntax tokens start after 0 or are empty
    const fromEmpty = controller.mergeWithSyntaxTokens(2, 6, []);
    expect(sliceTokens("abcdef", fromEmpty)).toEqual([
      { text: "ab", type: "", language: "" },
      { text: "cd", type: "class", language: "" },
      { text: "ef", type: "", language: "" },
    ]);

    const lateStart = controller.mergeWithSyntaxTokens(2, 6, [
      { offset: 3, type: "class", language: "ts" },
    ]);
    // [0..2) "" -> [2..3) "class" -> [3..6) "class" coalesced into [2..6) "class"!
    expect(sliceTokens("abcdef", lateStart)).toEqual([
      { text: "ab", type: "", language: "ts" },
      { text: "cdef", type: "class", language: "ts" },
    ]);

    // Line with out-of-range semantic token returns syntax tokens unchanged
    expect(controller.mergeWithSyntaxTokens(3, 10, syntax1)).toEqual(syntax1);

    // Line with no semantic tokens returns copy of syntax tokens
    expect(controller.mergeWithSyntaxTokens(99, 10, syntax1)).toEqual(syntax1);

    // Zero lineLength returns empty array
    expect(controller.mergeWithSyntaxTokens(1, 0, syntax1)).toEqual([]);
  });
});
