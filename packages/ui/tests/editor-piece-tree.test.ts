import { describe, expect, it } from "vitest";

import { PieceTreeBuffer, PieceTreeBuilder } from "../src/editor/piece-tree.js";
import {
  EndOfLinePreference,
  EndOfLineSequence,
  Position,
  Range,
} from "../src/editor/types.js";

/**
 * Deterministic 32-bit LCG PRNG for reproducible fuzz testing.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function oracleLineStarts(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 10) {
        starts.push(i + 2);
        i++;
      } else {
        starts.push(i + 1);
      }
    } else if (c === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function oracleLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

function oracleRawLine(text: string, lineNumber: number): string {
  const starts = oracleLineStarts(text);
  const start = starts[lineNumber - 1];
  const end = lineNumber < starts.length ? starts[lineNumber] : text.length;
  return text.slice(start, end);
}

function oraclePositionAt(text: string, offset: number): Position {
  const clamped = Math.max(0, Math.min(text.length, Math.floor(offset)));
  const starts = oracleLineStarts(text);
  let lineIdx = 0;
  for (let i = starts.length - 1; i >= 0; i--) {
    if (starts[i] <= clamped) {
      lineIdx = i;
      break;
    }
  }
  let col = clamped - starts[lineIdx] + 1;
  if (
    clamped > 0 &&
    clamped < text.length &&
    text.charCodeAt(clamped - 1) === 13 &&
    text.charCodeAt(clamped) === 10
  ) {
    col--;
  }
  return new Position(lineIdx + 1, col);
}

function oracleOffsetAt(
  text: string,
  lineNumber: number,
  column: number,
): number {
  const starts = oracleLineStarts(text);
  const lines = oracleLines(text);
  const clampedLine = Math.max(1, Math.min(lines.length, lineNumber));
  const clampedCol = Math.max(
    1,
    Math.min(lines[clampedLine - 1].length + 1, column),
  );
  return starts[clampedLine - 1] + clampedCol - 1;
}

function readAllSnapshot(buf: PieceTreeBuffer, bom?: string): string {
  const snap = buf.createSnapshot(bom);
  const parts: string[] = [];
  let chunk = snap.read();
  while (chunk !== null) {
    parts.push(chunk);
    chunk = snap.read();
  }
  // Subsequent read after exhaustion continues returning null.
  expect(snap.read()).toBeNull();
  return parts.join("");
}

function assertMatchesOracle(buf: PieceTreeBuffer, oracle: string): void {
  expect(buf.getValue()).toBe(oracle);
  expect(buf.getLength()).toBe(oracle.length);

  const lines = oracleLines(oracle);
  expect(buf.getLineCount()).toBe(lines.length);
  expect(buf.getLinesContent()).toEqual(lines);

  for (let line = 1; line <= lines.length; line++) {
    expect(buf.getLineContent(line)).toBe(lines[line - 1]);
    expect(buf.getLineLength(line)).toBe(lines[line - 1].length);
    expect(buf.getLineRawContent(line)).toBe(oracleRawLine(oracle, line));
  }
}

describe("PieceTreeBuilder", () => {
  it("builds empty buffer with default LF or CRLF", () => {
    const lfBuf = new PieceTreeBuilder().finish();
    expect(lfBuf.getEOL()).toBe("\n");
    expect(lfBuf.getLength()).toBe(0);
    expect(lfBuf.getLineCount()).toBe(1);
    expect(lfBuf.getValue()).toBe("");
    expect(lfBuf.getLinesContent()).toEqual([""]);
    expect(lfBuf.getLineContent(1)).toBe("");
    expect(lfBuf.getLineLength(1)).toBe(0);
    expect(lfBuf.getLineRawContent(1)).toBe("");
    expect(lfBuf.getLineCharCode(1, 0)).toBe(0);
    expect(lfBuf.getOffsetAt(1, 1)).toBe(0);
    expect(lfBuf.getPositionAt(0).equals(new Position(1, 1))).toBe(true);
    expect(lfBuf.getValueInRange(new Range(1, 1, 1, 1))).toBe("");

    const crlfBuf = new PieceTreeBuilder().finish(true, EndOfLineSequence.CRLF);
    expect(crlfBuf.getEOL()).toBe("\r\n");
    expect(crlfBuf.getLineCount()).toBe(1);
  });

  it("ignores empty chunks and joins split CRLF and surrogate pairs cleanly", () => {
    const builder = new PieceTreeBuilder();
    builder.acceptChunk("");
    builder.acceptChunk("hello\r");
    builder.acceptChunk("\nworld \uD83D");
    builder.acceptChunk("\uDE80!");
    const buf = builder.finish(true);

    expect(buf.getEOL()).toBe("\r\n");
    expect(buf.getValue()).toBe("hello\r\nworld \uD83D\uDE80!");
    expect(buf.getLineCount()).toBe(2);
    expect(buf.getLineContent(1)).toBe("hello");
    expect(buf.getLineContent(2)).toBe("world \uD83D\uDE80!");
  });

  it("flushes trailing CR or lone high surrogate at EOF cleanly", () => {
    const b1 = new PieceTreeBuilder();
    b1.acceptChunk("abc\r");
    const buf1 = b1.finish(false);
    expect(buf1.getValue()).toBe("abc\r");
    expect(buf1.getLineCount()).toBe(2);
    expect(buf1.getLineContent(1)).toBe("abc");
    expect(buf1.getLineContent(2)).toBe("");

    const b2 = new PieceTreeBuilder();
    b2.acceptChunk("hi\uD83D");
    const buf2 = b2.finish(true);
    expect(buf2.getValue()).toBe("hi\uD83D");
    expect(buf2.getLength()).toBe(3);

    // Chunk consisting solely of a pending CR
    const b3 = new PieceTreeBuilder();
    b3.acceptChunk("\r");
    const buf3 = b3.finish(true, EndOfLineSequence.LF);
    expect(buf3.getValue()).toBe("\n");
    expect(buf3.getLineCount()).toBe(2);
  });

  it("splits oversized chunks (> 64 KiB) without breaking CRLF or surrogate pairs", () => {
    // Place \r\n straddling index 65534..65535 and emoji straddling next boundary.
    const prefix = "a".repeat(65534) + "\r\n";
    const middle = "b".repeat(65533) + "\uD83D\uDE00";
    const suffix = "c".repeat(100) + "\r\nend";
    const full = prefix + middle + suffix;

    const builder = new PieceTreeBuilder();
    builder.acceptChunk(full);
    const buf = builder.finish(true);

    expect(buf.getEOL()).toBe("\r\n");
    expect(buf.getValue()).toBe(full);
    expect(buf.getLineCount()).toBe(3);
    expect(buf.getLineContent(1)).toBe("a".repeat(65534));
    expect(buf.getLineContent(2)).toBe(
      "b".repeat(65533) + "\uD83D\uDE00" + "c".repeat(100),
    );
    expect(buf.getLineContent(3)).toBe("end");
  });

  it("detects dominant EOL and respects normalizeEol flag", () => {
    // Dominant CRLF
    const crlfDom = PieceTreeBuffer.fromString("a\r\nb\r\nc\nd");
    expect(crlfDom.getEOL()).toBe("\r\n");
    expect(crlfDom.getValue()).toBe("a\r\nb\r\nc\r\nd");

    // Dominant LF
    const lfDom = PieceTreeBuffer.fromString("a\nb\nc\r\nd");
    expect(lfDom.getEOL()).toBe("\n");
    expect(lfDom.getValue()).toBe("a\nb\nc\nd");

    // Dominant standalone CR falls back to defaultEol
    const crOnlyDefaultCrlf = PieceTreeBuffer.fromString(
      "a\rb\rc",
      EndOfLineSequence.CRLF,
    );
    expect(crOnlyDefaultCrlf.getEOL()).toBe("\r\n");
    expect(crOnlyDefaultCrlf.getValue()).toBe("a\r\nb\r\nc");

    // Unnormalized mixed EOLs
    const builder = new PieceTreeBuilder();
    builder.acceptChunk("one\r\ntwo\nthree\rfour");
    const raw = builder.finish(false);
    expect(raw.getValue()).toBe("one\r\ntwo\nthree\rfour");
    expect(raw.getLineCount()).toBe(4);
    expect(raw.getLinesContent()).toEqual(["one", "two", "three", "four"]);
    expect(raw.getLineLength(1)).toBe(3);
    expect(raw.getLineLength(2)).toBe(3);
    expect(raw.getLineLength(3)).toBe(5);
    expect(raw.getLineLength(4)).toBe(4);
    expect(raw.getLineRawContent(1)).toBe("one\r\n");
    expect(raw.getLineRawContent(2)).toBe("two\n");
    expect(raw.getLineRawContent(3)).toBe("three\r");
    expect(raw.getLineRawContent(4)).toBe("four");
  });

  it("accepts manual chunks in PieceTreeBuffer constructor including split CRLF", () => {
    const buf = new PieceTreeBuffer(
      [
        { buffer: "", lineStarts: [0] },
        { buffer: "ab\r", lineStarts: [0, 3] },
        { buffer: "\ncd", lineStarts: [0, 1] },
      ],
      "\r\n",
      true,
    );
    expect(buf.getValue()).toBe("ab\r\ncd");
    expect(buf.getLineCount()).toBe(2);
    expect(buf.getLineContent(1)).toBe("ab");
    expect(buf.getLineContent(2)).toBe("cd");
  });
});

describe("PieceTreeBuffer queries and EOL operations", () => {
  it("supports setEOL transitions and no-op when already normalized", () => {
    const buf = PieceTreeBuffer.fromString("line1\nline2\nline3");
    expect(buf.getEOL()).toBe("\n");

    // No-op when already normalized to \n
    buf.setEOL("\n");
    expect(buf.getValue()).toBe("line1\nline2\nline3");

    // LF -> CRLF
    buf.setEOL("\r\n");
    expect(buf.getEOL()).toBe("\r\n");
    expect(buf.getValue()).toBe("line1\r\nline2\r\nline3");
    expect(buf.getLineCount()).toBe(3);
    expect(buf.getLineContent(2)).toBe("line2");

    // CRLF -> LF
    buf.setEOL("\n");
    expect(buf.getEOL()).toBe("\n");
    expect(buf.getValue()).toBe("line1\nline2\nline3");

    // Unnormalized mixed EOL buffer normalized via setEOL
    const b = new PieceTreeBuilder();
    b.acceptChunk("a\r\nb\rc\nd");
    const mixed = b.finish(false);
    mixed.setEOL("\n");
    expect(mixed.getValue()).toBe("a\nb\nc\nd");
    expect(mixed.getLineCount()).toBe(4);
  });

  it("supports getValue and getValueInRange with EOL preferences", () => {
    const buf = PieceTreeBuffer.fromString("alpha\nbeta\ngamma");
    expect(buf.getValue(EndOfLinePreference.TextDefined)).toBe(
      "alpha\nbeta\ngamma",
    );
    expect(buf.getValue(EndOfLinePreference.LF)).toBe("alpha\nbeta\ngamma");
    expect(buf.getValue(EndOfLinePreference.CRLF)).toBe(
      "alpha\r\nbeta\r\ngamma",
    );

    const range = new Range(1, 3, 3, 4);
    expect(buf.getValueInRange(range, EndOfLinePreference.TextDefined)).toBe(
      "pha\nbeta\ngam",
    );
    expect(buf.getValueInRange(range, EndOfLinePreference.CRLF)).toBe(
      "pha\r\nbeta\r\ngam",
    );
    expect(buf.getValueInRange(new Range(2, 2, 2, 2))).toBe("");

    // Inverted IRange literal yields empty string
    expect(
      buf.getValueInRange({
        startLineNumber: 3,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 1,
      }),
    ).toBe("");

    // CRLF normalized buffer
    const crlfBuf = PieceTreeBuffer.fromString("x\r\ny\r\nz");
    expect(crlfBuf.getValue(EndOfLinePreference.CRLF)).toBe("x\r\ny\r\nz");
    expect(crlfBuf.getValue(EndOfLinePreference.LF)).toBe("x\ny\nz");
  });

  it("handles line content caching, getLineRawContent endOffset, getLineLength, and getLineCharCode", () => {
    const buf = PieceTreeBuffer.fromString("hello\nworld");
    // Build multi-piece lines by inserting in the middle of line 1 and line 2.
    buf.insert(2, "XX");
    buf.insert(10, "YY");
    // Now "heXXllo\nwoYYrld"
    expect(buf.getValue()).toBe("heXXllo\nwoYYrld");

    // Cache hit path on getLineContent
    expect(buf.getLineContent(1)).toBe("heXXllo");
    expect(buf.getLineContent(1)).toBe("heXXllo");
    expect(buf.getLineContent(2)).toBe("woYYrld");
    expect(buf.getLineContent(0)).toBe("");
    expect(buf.getLineContent(99)).toBe("");

    // getLineRawContent with endOffset
    expect(buf.getLineRawContent(1)).toBe("heXXllo\n");
    expect(buf.getLineRawContent(1, 1)).toBe("heXXllo");
    expect(buf.getLineRawContent(1, 3)).toBe("heXXl");
    expect(buf.getLineRawContent(1, 100)).toBe("");
    expect(buf.getLineRawContent(2)).toBe("woYYrld");
    expect(buf.getLineRawContent(2, 2)).toBe("woYYr");
    expect(buf.getLineRawContent(0)).toBe("");
    expect(buf.getLineRawContent(3)).toBe("");

    // Multi-piece line 1 ending in another piece, and multi-piece line 2 with trailing newline
    buf.insert(buf.getLength(), "\nline3");
    expect(buf.getLineRawContent(2)).toBe("woYYrld\n");
    expect(buf.getLineRawContent(3)).toBe("line3");

    // getLineLength out of bounds
    expect(buf.getLineLength(0)).toBe(0);
    expect(buf.getLineLength(10)).toBe(0);

    // getLineCharCode across multi-piece lines
    const line1 = "heXXllo";
    for (let i = 0; i < line1.length; i++) {
      expect(buf.getLineCharCode(1, i)).toBe(line1.charCodeAt(i));
    }
    const line2 = "woYYrld";
    for (let i = 0; i < line2.length; i++) {
      expect(buf.getLineCharCode(2, i)).toBe(line2.charCodeAt(i));
    }
    expect(buf.getLineCharCode(1, -1)).toBe(0);
    expect(buf.getLineCharCode(1, line1.length)).toBe(0);
    expect(buf.getLineCharCode(0, 0)).toBe(0);
    expect(buf.getLineCharCode(99, 0)).toBe(0);
  });

  it("maps offsets and positions accurately including CRLF midpoints and surrogate pairs", () => {
    const buf = PieceTreeBuffer.fromString("ab\r\n\uD83D\uDE80cd\r\n");
    // Line 1: "ab" (offsets 0..2, \r\n at 2..4)
    // Line 2: "🚀cd" (offsets 4..8, \r\n at 8..10)
    // Line 3: "" (offset 10)
    expect(buf.getPositionAt(-5).equals(new Position(1, 1))).toBe(true);
    expect(buf.getPositionAt(0).equals(new Position(1, 1))).toBe(true);
    expect(buf.getPositionAt(1).equals(new Position(1, 2))).toBe(true);
    expect(buf.getPositionAt(2).equals(new Position(1, 3))).toBe(true);
    // Offset 3 sits between \r and \n -> clamped to end of line 1
    expect(buf.getPositionAt(3).equals(new Position(1, 3))).toBe(true);
    expect(buf.getPositionAt(4).equals(new Position(2, 1))).toBe(true);
    expect(buf.getPositionAt(6).equals(new Position(2, 3))).toBe(true);
    expect(buf.getPositionAt(8).equals(new Position(2, 5))).toBe(true);
    expect(buf.getPositionAt(9).equals(new Position(2, 5))).toBe(true);
    expect(buf.getPositionAt(10).equals(new Position(3, 1))).toBe(true);
    expect(buf.getPositionAt(999).equals(new Position(3, 1))).toBe(true);

    expect(buf.getOffsetAt(0, 1)).toBe(0);
    expect(buf.getOffsetAt(1, 1)).toBe(0);
    expect(buf.getOffsetAt(1, 3)).toBe(2);
    expect(buf.getOffsetAt(1, 99)).toBe(2);
    expect(buf.getOffsetAt(2, 1)).toBe(4);
    expect(buf.getOffsetAt(2, 5)).toBe(8);
    expect(buf.getOffsetAt(3, 1)).toBe(10);
    expect(buf.getOffsetAt(99, 99)).toBe(10);
  });
});

describe("PieceTreeBuffer editing: insert, delete, coalescing, and CRLF invariants", () => {
  it("coalesces rapid sequential typing at EOF and in the middle of a document", () => {
    const buf = PieceTreeBuffer.fromString("");
    // Empty insert is a no-op
    buf.insert(0, "");
    expect(buf.getLength()).toBe(0);

    // Sequential typing at EOF
    const typed = "function add(a, b) {\n  return a + b;\n}";
    for (let i = 0; i < typed.length; i++) {
      buf.insert(i, typed[i]);
    }
    assertMatchesOracle(buf, typed);

    // Sequential typing in the middle of a piece
    let oracle = typed;
    const insertPos = 13; // right before "a, b"
    const middleText = "x, y, ";
    for (let i = 0; i < middleText.length; i++) {
      buf.insert(insertPos + i, middleText[i]);
      oracle =
        oracle.slice(0, insertPos + i) +
        middleText[i] +
        oracle.slice(insertPos + i);
    }
    assertMatchesOracle(buf, oracle);
  });

  it("handles inserting at offset 0, end, piece boundaries, and > 64 KiB payloads", () => {
    const buf = PieceTreeBuffer.fromString("middle");
    buf.insert(0, "start-");
    buf.insert(buf.getLength(), "-end");
    expect(buf.getValue()).toBe("start-middle-end");

    // Insert right at piece boundary (offset 6 = after "start-")
    buf.insert(6, "BOUND-");
    expect(buf.getValue()).toBe("start-BOUND-middle-end");

    // Insert > 64 KiB payload to exercise multi-chunk add-buffer allocation
    const huge = "z".repeat(70000) + "\n" + "w".repeat(1000);
    buf.insert(6, huge);
    assertMatchesOracle(buf, "start-" + huge + "BOUND-middle-end");

    // Additional typing triggers fresh add-buffer creation when exceeding 65535
    const extra = "q".repeat(100);
    buf.insert(buf.getLength(), extra);
    assertMatchesOracle(buf, "start-" + huge + "BOUND-middle-end" + extra);
  });

  it("normalizes inserted EOLs unless eolNormalized is true", () => {
    const buf = PieceTreeBuffer.fromString("a\r\nb");
    expect(buf.getEOL()).toBe("\r\n");

    buf.insert(4, "\nc\rd");
    expect(buf.getValue()).toBe("a\r\nb\r\nc\r\nd");

    // Raw unnormalized insert into LF buffer
    const lfBuf = PieceTreeBuffer.fromString("one\ntwo");
    lfBuf.insert(3, "\r\n", true);
    expect(lfBuf.getValue()).toBe("one\r\n\ntwo");
    expect(lfBuf.getLineCount()).toBe(3);

    // Raw unnormalized insert into CRLF buffer (standalone \r and \n)
    const crlfBuf = PieceTreeBuffer.fromString("one\r\ntwo");
    crlfBuf.insert(0, "a\nb\rc", true);
    expect(crlfBuf.getValue()).toBe("a\nb\rcone\r\ntwo");
    expect(crlfBuf.getLineCount()).toBe(4);
  });

  it("handles splitting CRLF on insert/delete and re-merging CRLF across pieces", () => {
    // 1. Insert between \r and \n, then delete what was inserted -> re-merges \r\n!
    const buf = PieceTreeBuffer.fromString("ab\r\ncd");
    buf.insert(3, "X");
    assertMatchesOracle(buf, "ab\rX\ncd");

    // Delete "X" -> "ab\r" and "\ncd" merge back into "ab\r\ncd"
    buf.delete(3, 1);
    assertMatchesOracle(buf, "ab\r\ncd");

    // 2. Delete \n out of \r\n leaving split \r at end of piece, then query EOF position
    const splitCr = PieceTreeBuffer.fromString("ab\r\n");
    splitCr.delete(3, 1);
    assertMatchesOracle(splitCr, "ab\r");
    expect(splitCr.getPositionAt(3).equals(new Position(2, 1))).toBe(true);
    expect(splitCr.getPositionAt(2).equals(new Position(1, 3))).toBe(true);

    // 3. Single-char "\r" + "X" + "\n" -> delete "X" when neither prev nor next survives
    //    (a) no surrounding neighbors -> tree becomes just "\r\n"
    const onlyCrLf = PieceTreeBuffer.fromString("");
    onlyCrLf.insert(0, "\r", true);
    onlyCrLf.insert(1, "X", true);
    onlyCrLf.insert(2, "\n", true);
    assertMatchesOracle(onlyCrLf, "\rX\n");
    onlyCrLf.delete(1, 1);
    assertMatchesOracle(onlyCrLf, "\r\n");

    //    (b) with left neighbor only ("a" + "\r" + "X" + "\n")
    const withLeft = PieceTreeBuffer.fromString("a");
    withLeft.insert(1, "\r", true);
    withLeft.insert(2, "X", true);
    withLeft.insert(3, "\n", true);
    withLeft.delete(2, 1);
    assertMatchesOracle(withLeft, "a\r\n");

    //    (c) with right neighbor only ("\r" + "X" + "\n" + "b")
    const withRight = PieceTreeBuffer.fromString("b");
    withRight.insert(0, "\n", true);
    withRight.insert(0, "X", true);
    withRight.insert(0, "\r", true);
    withRight.delete(1, 1);
    assertMatchesOracle(withRight, "\r\nb");

    //    (d) prev survives, next is single "\n" ("ab\r" + "X" + "\n")
    const prevSurvives = PieceTreeBuffer.fromString(
      "ab\r",
      EndOfLineSequence.LF,
    );
    // Use builder with normalizeEol=false so \r stays \r
    const pb = new PieceTreeBuilder();
    pb.acceptChunk("ab\r");
    const ps = pb.finish(false);
    ps.insert(3, "X", true);
    ps.insert(4, "\n", true);
    ps.delete(3, 1);
    assertMatchesOracle(ps, "ab\r\n");
    expect(prevSurvives.getValue()).toBe("ab\n");

    //    (e) prev is single "\r", next survives ("\r" + "X" + "\ncd")
    const ns = PieceTreeBuffer.fromString("\ncd");
    ns.insert(0, "X", true);
    ns.insert(0, "\r", true);
    ns.delete(1, 1);
    assertMatchesOracle(ns, "\r\ncd");

    // 4. Inserting \n immediately after a piece ending in \r, and \r before a piece starting with \n
    const b4 = new PieceTreeBuilder();
    b4.acceptChunk("foo\r");
    const m4 = b4.finish(false);
    m4.insert(4, "\nbar", true);
    assertMatchesOracle(m4, "foo\r\nbar");

    const m5 = PieceTreeBuffer.fromString("\nbar");
    m5.insert(0, "foo\r", true);
    assertMatchesOracle(m5, "foo\r\nbar");

    // 5. Add-buffer \r followed by separate \n append in another place
    const m6 = PieceTreeBuffer.fromString("12345");
    m6.insert(1, "\r", true);
    m6.insert(4, "\n", true);
    assertMatchesOracle(m6, "1\r23\n45");

    // 6. Coalescing guarded when typing \r before a piece starting with \n
    const m7 = PieceTreeBuffer.fromString("\nend");
    m7.insert(0, "a", true);
    m7.insert(1, "\r", true);
    assertMatchesOracle(m7, "a\r\nend");

    // 7. CRLF normalized checks for eolNormalized=true (valid CRLF, lone CR, lone LF)
    const crlfValid = PieceTreeBuffer.fromString("a\r\nb");
    crlfValid.insert(4, "c\r\nd", true);
    assertMatchesOracle(crlfValid, "a\r\nbc\r\nd");

    const crlfLoneCr = PieceTreeBuffer.fromString("a\r\nb");
    crlfLoneCr.insert(4, "c\rd", true);
    assertMatchesOracle(crlfLoneCr, "a\r\nbc\rd");

    // 8. Large (> 64 KiB) insert at middle and end of piece with CRLF on split boundary
    const bigInsert = "a".repeat(65534) + "\r\n" + "b".repeat(50);
    const midBuf = PieceTreeBuffer.fromString(
      "hello world",
      EndOfLineSequence.CRLF,
    );
    midBuf.insert(5, bigInsert);
    assertMatchesOracle(midBuf, "hello" + bigInsert + " world");

    const endBuf = PieceTreeBuffer.fromString("start", EndOfLineSequence.CRLF);
    endBuf.insert(endBuf.getLength(), bigInsert);
    assertMatchesOracle(endBuf, "start" + bigInsert);

    // 9. Coalescing falls back to new add buffer when exceeding 65535 chars
    const coalBuf = PieceTreeBuffer.fromString("");
    coalBuf.insert(0, "x".repeat(65530));
    coalBuf.insert(65530, "y".repeat(20));
    assertMatchesOracle(coalBuf, "x".repeat(65530) + "y".repeat(20));

    // 10. Trim prefix / suffix exposing CRLF across piece boundaries
    const trimPrefixBuf = new PieceTreeBuilder();
    trimPrefixBuf.acceptChunk("a\r");
    const tp = trimPrefixBuf.finish(false);
    tp.insert(2, "X\nb", true);
    tp.delete(2, 1); // trims prefix "X" from "X\nb" -> exposes "\nb" next to "a\r"
    assertMatchesOracle(tp, "a\r\nb");

    const trimSuffixBuf = PieceTreeBuffer.fromString("\nb");
    trimSuffixBuf.insert(0, "a\rX", true);
    trimSuffixBuf.delete(2, 1); // trims suffix "X" from "a\rX" -> exposes "a\r" next to "\nb"
    assertMatchesOracle(trimSuffixBuf, "a\r\nb");
  });

  it("covers all single-node and multi-node delete cases including full wipe", () => {
    const buf = PieceTreeBuffer.fromString("0123456789");
    // No-op deletes
    buf.delete(0, 0);
    buf.delete(0, -5);
    buf.delete(10, 5);
    expect(buf.getValue()).toBe("0123456789");

    // Middle of single node -> splits into 2 pieces
    buf.delete(3, 2); // "01256789"
    assertMatchesOracle(buf, "01256789");

    // Trim prefix of first piece
    buf.delete(0, 1); // "1256789"
    assertMatchesOracle(buf, "1256789");

    // Trim suffix of last piece
    buf.delete(5, 2); // "12567"
    assertMatchesOracle(buf, "12567");

    // Delete entire single piece ("12")
    buf.delete(0, 2); // "567"
    assertMatchesOracle(buf, "567");

    // Build 5 pieces: "aa" + "bb" + "cc" + "dd" + "ee"
    buf.delete(0, buf.getLength());
    expect(buf.getLength()).toBe(0);
    expect(buf.getLineCount()).toBe(1);
    buf.delete(0, 1); // empty buffer no-op

    buf.insert(0, "ee");
    buf.insert(0, "dd");
    buf.insert(0, "cc");
    buf.insert(0, "bb");
    buf.insert(0, "aa");
    assertMatchesOracle(buf, "aabbccddee");

    // Multi-node delete trimming start and end partially ("a[abbccdd]ee" -> "aee")
    buf.delete(1, 7);
    assertMatchesOracle(buf, "aee");

    // Rebuild 5 pieces and delete exact piece boundaries ("aa[bbcc]ddee" -> "aaddee")
    buf.delete(0, buf.getLength());
    buf.insert(0, "ee");
    buf.insert(0, "dd");
    buf.insert(0, "cc");
    buf.insert(0, "bb");
    buf.insert(0, "aa");
    buf.delete(2, 4);
    assertMatchesOracle(buf, "aaddee");

    // Delete from start of piece to end of last piece
    buf.delete(2, 4);
    assertMatchesOracle(buf, "aa");

    // Multi-node delete ending at exact start of a node (endRemainder === 0)
    buf.insert(2, "bb");
    buf.insert(4, "cc");
    buf.delete(1, 3); // deletes "abb" leaving "acc"
    assertMatchesOracle(buf, "acc");
  });

  it("creates immutable point-in-time snapshots with and without BOM", () => {
    // Empty buffer snapshots
    const empty = PieceTreeBuffer.fromString("");
    expect(readAllSnapshot(empty)).toBe("");
    expect(readAllSnapshot(empty, "\uFEFF")).toBe("\uFEFF");

    // Non-empty multi-piece buffer snapshot remains frozen across mutations
    const buf = PieceTreeBuffer.fromString("hello\nworld");
    buf.insert(5, " brave");
    const snapNoBom = buf.createSnapshot();
    const snapWithBom = buf.createSnapshot("\uFEFF");

    // Mutate buffer heavily after creating snapshots
    buf.insert(0, "PREFIX\n");
    buf.delete(10, 5);
    buf.setEOL("\r\n");

    let out1 = "";
    for (let c = snapNoBom.read(); c !== null; c = snapNoBom.read()) {
      out1 += c;
    }
    expect(out1).toBe("hello brave\nworld");

    let out2 = "";
    for (let c = snapWithBom.read(); c !== null; c = snapWithBom.read()) {
      out2 += c;
    }
    expect(out2).toBe("\uFEFFhello brave\nworld");
  });

  it("compares buffers accurately with equal()", () => {
    const a = PieceTreeBuffer.fromString("hello\nworld");
    const b = PieceTreeBuffer.fromString("hello\nworld");
    expect(a.equal(a)).toBe(true);
    expect(a.equal(b)).toBe(true);

    // Different piece structures, same content
    const c = PieceTreeBuffer.fromString("world");
    c.insert(0, "lo\n");
    c.insert(0, "hel");
    expect(a.equal(c)).toBe(true);
    expect(c.equal(a)).toBe(true);

    // Different lengths
    const shorter = PieceTreeBuffer.fromString("hello");
    expect(a.equal(shorter)).toBe(false);

    // Same length, different line count
    const diffLines = PieceTreeBuffer.fromString("hello world");
    expect(a.equal(diffLines)).toBe(false);

    // Same length and line count, different content
    const diffChars = PieceTreeBuffer.fromString("hello\nworlx");
    expect(a.equal(diffChars)).toBe(false);

    // Empty buffers
    const e1 = PieceTreeBuffer.fromString("");
    const e2 = PieceTreeBuffer.fromString("");
    expect(e1.equal(e2)).toBe(true);
  });
});

describe("PieceTreeBuffer randomized deterministic oracle fuzzing", () => {
  it("matches plain string oracle over 600 seeded edits (normalized LF & CRLF)", () => {
    const rng = createSeededRng(0x5eed1234);
    const snippets = [
      "a",
      "bc",
      "hello world",
      "\n",
      "\r\n",
      "\r",
      "foo\nbar\n",
      "x\r\ny\r\n",
      "\uD83D\uDE80",
      "αβγ\nδεζ",
      "   ",
    ];

    for (const defaultEol of [EndOfLineSequence.LF, EndOfLineSequence.CRLF]) {
      let currentEol: "\n" | "\r\n" =
        defaultEol === EndOfLineSequence.CRLF ? "\r\n" : "\n";
      const normalize = (s: string): string =>
        currentEol === "\r\n"
          ? s.replace(/\r\n|\r|\n/g, "\r\n")
          : s.replace(/\r\n|\r/g, "\n");

      const initial = normalize("first line\nsecond line\nthird line\n");
      const buf = PieceTreeBuffer.fromString(initial, defaultEol);
      let oracle = initial;

      for (let step = 0; step < 300; step++) {
        const op = rng();
        if (op < 0.55 || oracle.length === 0) {
          // Insert
          const offset = Math.floor(rng() * (oracle.length + 1));
          const snippet = snippets[Math.floor(rng() * snippets.length)];
          buf.insert(offset, snippet, false);
          const inserted = normalize(snippet);
          oracle = oracle.slice(0, offset) + inserted + oracle.slice(offset);
        } else if (op < 0.92) {
          // Delete
          const offset = Math.floor(rng() * oracle.length);
          const maxLen = Math.min(25, oracle.length - offset);
          const count = Math.max(1, Math.floor(rng() * maxLen) + 1);
          buf.delete(offset, count);
          oracle = oracle.slice(0, offset) + oracle.slice(offset + count);
        } else {
          // Toggle EOL
          const nextEol: "\n" | "\r\n" = buf.getEOL() === "\n" ? "\r\n" : "\n";
          buf.setEOL(nextEol);
          currentEol = nextEol;
          oracle = normalize(oracle);
        }

        // Verify core invariants every step
        expect(buf.getLength()).toBe(oracle.length);
        expect(buf.getValue()).toBe(oracle);

        // Periodic deep verification of every query method
        if (step % 15 === 0) {
          assertMatchesOracle(buf, oracle);

          // Sample offsets -> position -> offset round-trips
          const samples = 8;
          for (let s = 0; s < samples; s++) {
            const off = Math.floor(rng() * (oracle.length + 1));
            const expectedPos = oraclePositionAt(oracle, off);
            const actualPos = buf.getPositionAt(off);
            expect(actualPos.equals(expectedPos)).toBe(true);
            expect(
              buf.getOffsetAt(actualPos.lineNumber, actualPos.column),
            ).toBe(
              oracleOffsetAt(oracle, actualPos.lineNumber, actualPos.column),
            );
          }

          // Sample range read
          const offA = Math.floor(rng() * (oracle.length + 1));
          const offB = Math.floor(rng() * (oracle.length + 1));
          const lo = Math.min(offA, offB);
          const hi = Math.max(offA, offB);
          const posA = buf.getPositionAt(lo);
          const posB = buf.getPositionAt(hi);
          const range = new Range(
            posA.lineNumber,
            posA.column,
            posB.lineNumber,
            posB.column,
          );
          const expectedSlice = oracle.slice(
            oracleOffsetAt(oracle, posA.lineNumber, posA.column),
            oracleOffsetAt(oracle, posB.lineNumber, posB.column),
          );
          expect(buf.getValueInRange(range)).toBe(expectedSlice);

          // Snapshot and equal check
          expect(readAllSnapshot(buf)).toBe(oracle);
          const fresh = new PieceTreeBuilder();
          fresh.acceptChunk(oracle);
          expect(buf.equal(fresh.finish(false))).toBe(true);
        }
      }

      assertMatchesOracle(buf, oracle);
    }
  });

  it("matches plain string oracle under unnormalized mixed CR/LF/CRLF edits", () => {
    const rng = createSeededRng(0xcafe4242);
    const rawSnippets = ["a", "\r", "\n", "\r\n", "xy\r", "\nzw", "m\r\nn"];

    const builder = new PieceTreeBuilder();
    let oracle = "init\r\nline2\rline3\nend";
    builder.acceptChunk(oracle);
    const buf = builder.finish(false);

    for (let step = 0; step < 250; step++) {
      if (rng() < 0.6 || oracle.length === 0) {
        const offset = Math.floor(rng() * (oracle.length + 1));
        const text = rawSnippets[Math.floor(rng() * rawSnippets.length)];
        buf.insert(offset, text, true);
        oracle = oracle.slice(0, offset) + text + oracle.slice(offset);
      } else {
        const offset = Math.floor(rng() * oracle.length);
        const count = Math.min(
          oracle.length - offset,
          1 + Math.floor(rng() * 8),
        );
        buf.delete(offset, count);
        oracle = oracle.slice(0, offset) + oracle.slice(offset + count);
      }

      expect(buf.getValue()).toBe(oracle);
      expect(buf.getLength()).toBe(oracle.length);

      if (step % 10 === 0) {
        assertMatchesOracle(buf, oracle);
        for (
          let i = 0;
          i <= oracle.length;
          i += Math.max(1, Math.floor(oracle.length / 7))
        ) {
          expect(buf.getPositionAt(i).equals(oraclePositionAt(oracle, i))).toBe(
            true,
          );
        }
      }
    }

    assertMatchesOracle(buf, oracle);
  });
});

describe("PieceTreeBuffer large document (100,000+ lines)", () => {
  it("handles 100,000+ lines with fast O(log N) queries and edits", () => {
    const lineCount = 100_005;
    const builder = new PieceTreeBuilder();
    const batch: string[] = [];
    for (let i = 1; i <= lineCount; i++) {
      batch.push(`line-${i}: payload value`);
      if (batch.length === 2000) {
        builder.acceptChunk(batch.join("\n") + "\n");
        batch.length = 0;
      }
    }
    if (batch.length > 0) {
      builder.acceptChunk(batch.join("\n"));
    }

    const buf = builder.finish(true);
    expect(buf.getLineCount()).toBe(lineCount);
    expect(buf.getLineContent(1)).toBe("line-1: payload value");
    expect(buf.getLineContent(50_000)).toBe("line-50000: payload value");
    expect(buf.getLineContent(lineCount)).toBe(
      `line-${lineCount}: payload value`,
    );

    // Edit near the middle of the 100k-line document
    const midOffset = buf.getOffsetAt(50_000, 1);
    expect(buf.getPositionAt(midOffset).equals(new Position(50_000, 1))).toBe(
      true,
    );

    buf.insert(midOffset, "INSERTED-LINE\n");
    expect(buf.getLineCount()).toBe(lineCount + 1);
    expect(buf.getLineContent(50_000)).toBe("INSERTED-LINE");
    expect(buf.getLineContent(50_001)).toBe("line-50000: payload value");

    // Delete the inserted line
    buf.delete(midOffset, "INSERTED-LINE\n".length);
    expect(buf.getLineCount()).toBe(lineCount);
    expect(buf.getLineContent(50_000)).toBe("line-50000: payload value");

    // Full line extraction consistency
    const allLines = buf.getLinesContent();
    expect(allLines.length).toBe(lineCount);
    expect(allLines[99_999]).toBe("line-100000: payload value");
  });
});
