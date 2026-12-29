/**
 * Monaco-parity code editor performance benchmark suite — exercises the seven
 * primary CPU hot paths of `@fourjs/ui`'s code editor subsystem:
 *
 * 1. `load_100k_lines` — 100,000-line TypeScript document (~4.5 MB) built into
 *    `TextModel` (`PieceTreeBuffer`) plus 1,000 deterministic random
 *    `getLineContent`, `getOffsetAt`, and `getPositionAt` lookups per batch.
 * 2. `typing_1000_edits_100k` — 1,000 sequential typing edits + full undo +
 *    full redo on a 100,000-line `TextModel`, including per-keystroke latency.
 * 3. `viewport_render_100k` — `buildEditorViewSnapshot` over a 40-line viewport
 *    scrolling across a 100,000-line document with Monarch syntax tokens,
 *    folding, minimap strips, and decorations.
 * 4. `monarch_tokenize_10k_initial` — full initial `MonarchTokenizer` +
 *    `TokenizationController` tokenization of a 10,000-line TypeScript file.
 * 5. `monarch_tokenize_incremental_edit` — single-line edit revalidation
 *    (`revalidateFrom`) on the 10,000-line TypeScript file, asserting O(1)
 *    single-line convergence.
 * 6. `find_regex_100k` — plain-string and regular-expression `findMatches`
 *    scans across the 100,000-line file.
 * 7. `myers_diff_5k` — `computeLineDiff` on two 5,000-line files with 25
 *    scattered multi-line hunks and intra-line character edits.
 *
 * ```sh
 * bun run build                           # imports built dist, not src
 * bun benchmarks/editor-performance.mjs   # writes results/editor-performance.json
 * ```
 *
 * ## Determinism and wall clocks
 *
 * All synthetic TypeScript files, lookup indices, scroll offsets, edit
 * sequences, decorations, and diff hunks are derived from {@link SEED} via a
 * 32-bit LCG. Neither `Math.random()` nor `Date.now()` appears anywhere in
 * this file; `performance.now()` lives solely in `harness.mjs`'s `measure()`.
 *
 * Recorded, never gated — see `benchmarks/README.md`.
 */

import assert from "node:assert/strict";

import {
  FoldingController,
  MinimapModel,
  MonarchTokenizer,
  OverviewRulerLane,
  Range,
  Selection,
  TextModel,
  ThemeService,
  TokenizationController,
  ViewportManager,
  buildEditorViewSnapshot,
  computeLineDiff,
  getBuiltinMonarchLanguage,
  resolveEditorOptions,
} from "../packages/ui/dist/editor/index.js";

import {
  MEASUREMENT_NOTE,
  hostLines,
  hostRecord,
  keepAlive,
  keepAliveTotal,
  measure,
  printReport,
  round,
  summarize,
  summaryFields,
  writeResult,
} from "./harness.mjs";

/** Fixed seed for all deterministic document, lookup, and diff generators. */
const SEED = 0x4d6f6e61;

/** Number of lines in the large 100k-line TypeScript fixture (~4.5 MB). */
const LARGE_LINE_COUNT = 100_000;

/** Number of lines in the Monarch tokenization benchmark fixture. */
const TOKENIZE_LINE_COUNT = 10_000;

/** Number of lines in the Myers line-diff benchmark fixture. */
const DIFF_LINE_COUNT = 5_000;

/** Exact number of scattered multi-line hunks in the Myers diff fixture. */
const DIFF_HUNK_COUNT = 25;

/** Lines per repeating synthetic TypeScript function block. */
const BLOCK_LINES = 20;

/** Number of random `(line, offset, position)` lookup triples per batch. */
const LOOKUPS_PER_BATCH = 1_000;

/** Number of sequential typing edits executed per typing/undo/redo run. */
const TYPING_EDITS_PER_RUN = 1_000;

/** Sequential keystrokes per undo boundary (100 groups across 1,000 edits). */
const TYPING_GROUP_SIZE = 10;

/** Target visible viewport row count for `viewport_render_100k`. */
const VIEWPORT_VISIBLE_LINES = 40;

/** Logical line height in pixels (`800 / 20 = 40` visible rows). */
const VIEWPORT_LINE_HEIGHT = 20;

/** Viewport dimensions in logical pixels. */
const VIEWPORT_WIDTH = 1200;
const VIEWPORT_HEIGHT = VIEWPORT_VISIBLE_LINES * VIEWPORT_LINE_HEIGHT;

/** Number of scattered model decorations applied during viewport rendering. */
const DECORATION_COUNT = 500;

/** Exact line edited during incremental tokenization revalidation. */
const INCREMENTAL_EDIT_LINE = 5_004;

/** Decimals preserved in reported millisecond statistics. */
const MS_DIGITS = 4;

/**
 * Deterministic 32-bit LCG (Numerical Recipes constants).
 * @param {number} seed
 */
function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/**
 * Generates `lineCount` lines of realistic TypeScript code (~45 bytes/line,
 * ~4.5 MB at 100,000 lines) with deterministic comments, functions, `if/else`
 * branches, template literals, and exact search markers every 20 lines.
 *
 * @param {number} lineCount
 * @param {number} seed
 * @returns {string[]}
 */
function generateTypeScriptLines(lineCount, seed) {
  assert.equal(
    lineCount % BLOCK_LINES,
    0,
    `lineCount must be a multiple of ${BLOCK_LINES}`,
  );
  const rand = createRandom(seed);
  const blockCount = lineCount / BLOCK_LINES;
  /** @type {string[]} */
  const lines = new Array(lineCount);
  let cursor = 0;

  for (let b = 0; b < blockCount; b += 1) {
    const coeff = 100 + Math.floor(rand() * 900);
    const sector = Math.floor(rand() * 97);
    const channel = Math.floor(rand() * 13);
    const scale = (b % 7) + 1;
    const bias = b % 17;

    lines[cursor++] =
      `/** Compute deterministic telemetry step ${b} for channel node_${b} in sector ${sector}. */`;
    lines[cursor++] =
      `export function computeStep_${b}(dt: number, gain: number, offset = 0): number {`;
    lines[cursor++] =
      `  const baseValue: number = ${coeff} * dt + gain + offset * 0.25;`;
    lines[cursor++] =
      `  let accumulator: number = baseValue * 0.5; // BENCH_TARGET_PLAIN`;
    lines[cursor++] = `  if (accumulator > 42.5 && gain !== 0) {`;
    lines[cursor++] =
      `    accumulator = Math.min(accumulator + ${scale}, 1000.0);`;
    lines[cursor++] = `  } else {`;
    lines[cursor++] =
      `    accumulator = Math.max(accumulator - ${bias}, -1000.0);`;
    lines[cursor++] = `  }`;
    lines[cursor++] =
      `  const label: string = "sector_${sector}_channel_${channel}_block_${b}";`;
    lines[cursor++] =
      `  const tag: string = \`step=\${accumulator.toFixed(2)}:\${label}\`;`;
    lines[cursor++] = `  const scaleFactor: number = ${scale} + 0.125;`;
    lines[cursor++] =
      `  const normalized: number = (accumulator + scaleFactor) / (1.0 + dt);`;
    lines[cursor++] =
      `  // Track deterministic checksum delta for telemetry audit_${b}`;
    lines[cursor++] =
      `  const clamped: number = normalized > 0 ? normalized : -normalized;`;
    lines[cursor++] =
      `  const result: number = clamped + tag.length * 0.001 + offset;`;
    lines[cursor++] = `  return result * gain + ${bias};`;
    lines[cursor++] = `}`;
    lines[cursor++] =
      `export const STEP_META_${b} = { id: ${b}, sector: ${sector}, active: true } as const;`;
    lines[cursor++] = "";
  }

  return lines;
}

/**
 * Produces two 5,000-line TypeScript fixtures differing by exactly
 * {@link DIFF_HUNK_COUNT} scattered multi-line hunks with intra-line edits.
 *
 * @param {number} lineCount
 * @param {number} hunkCount
 * @param {number} seed
 */
function generateDiffPair(lineCount, hunkCount, seed) {
  const originalLines = generateTypeScriptLines(lineCount, seed);
  const stride = Math.floor(lineCount / hunkCount);
  /** @type {string[]} */
  const modifiedLines = [];

  let nextHunk = 0;
  let nextHunkStart = 20; // 0-based index (line 21), always at a block start

  let i = 0;
  while (i < originalLines.length) {
    if (nextHunk < hunkCount && i === nextHunkStart) {
      // Modify 3 consecutive lines (lines +1, +2, +3 of the block) with
      // intra-line edits, plus alternating insert/delete inside the hunk so
      // Myers exercises multi-line replacement, insertion, deletion, and char
      // diffing while keeping hunks separated by ~195 unchanged lines.
      modifiedLines.push(originalLines[i]);
      modifiedLines.push(
        originalLines[i + 1].replace("gain: number", "weight: number"),
      );
      modifiedLines.push(
        originalLines[i + 2].replace("baseValue", "scaledValue"),
      );
      modifiedLines.push(
        originalLines[i + 3]
          .replace("0.5", "0.75")
          .replace("baseValue", "scaledValue"),
      );
      if ((nextHunk & 1) === 0) {
        modifiedLines.push(
          `  const hunkTrace_${nextHunk} = accumulator + ${nextHunk + 1};`,
        );
        i += 4;
      } else {
        // Delete the `if (accumulator > 42.5) {` guard line pair inside the hunk
        // by skipping original line i + 4 and rewriting i + 5.
        modifiedLines.push(originalLines[i + 5].replace("1000.0", "2048.0"));
        i += 6;
      }
      nextHunk += 1;
      nextHunkStart += stride;
    } else {
      modifiedLines.push(originalLines[i]);
      i += 1;
    }
  }

  return { originalLines, modifiedLines, hunkCount: nextHunk };
}

/**
 * Converts Monarch `LineToken[]` + `ThemeService` styles into
 * `RenderTokenSpan[]` for `buildEditorViewSnapshot`.
 *
 * @param {string} lineContent
 * @param {readonly { readonly offset: number; readonly type: string }[]} tokens
 * @param {ThemeService} themeService
 */
function toRenderTokenSpans(lineContent, tokens, themeService) {
  const lineLen = lineContent.length;
  if (lineLen === 0 || tokens.length === 0) {
    return [];
  }
  /** @type {{ startColumn: number; endColumn: number; foreground?: string; background?: string; fontStyle?: string }[]} */
  const spans = new Array(tokens.length);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const nextOffset = i + 1 < tokens.length ? tokens[i + 1].offset : lineLen;
    const style = themeService.resolveTokenStyle(token.type, "vs-dark");
    spans[i] = {
      startColumn: token.offset + 1,
      endColumn: Math.max(token.offset + 1, nextOffset + 1),
      ...(style.foreground !== null ? { foreground: style.foreground } : {}),
      ...(style.background !== null ? { background: style.background } : {}),
      ...(style.fontStyle !== null ? { fontStyle: style.fontStyle } : {}),
    };
  }
  return spans;
}

/**
 * Deterministic correctness verification across every benchmark scenario.
 * Throws via `node:assert/strict` if any invariant drifts.
 *
 * @param {Record<string, unknown>} checks
 */
function verify(checks) {
  assert.equal(checks.largeLineCount, LARGE_LINE_COUNT, "100k line count");
  assert.ok(
    typeof checks.largeByteLength === "number" &&
      checks.largeByteLength >= 4_000_000 &&
      checks.largeByteLength <= 5_500_000,
    `expected ~4.5 MB 100k fixture, got ${checks.largeByteLength} bytes`,
  );
  assert.equal(
    checks.lookupRoundTripsPassed,
    LOOKUPS_PER_BATCH,
    "all random offset/position round-trips must match",
  );
  assert.equal(
    checks.typingLineCountAfter,
    LARGE_LINE_COUNT,
    "typing must preserve 100k line count",
  );
  assert.equal(
    checks.typingUndoRestoredExact,
    true,
    "undo must restore exact original line content",
  );
  assert.equal(
    checks.typingRedoRestoredExact,
    true,
    "redo must restore exact edited line content",
  );
  assert.equal(
    checks.viewportVisibleLines,
    VIEWPORT_VISIBLE_LINES,
    "viewport must render exactly 40 visible lines",
  );
  assert.ok(
    typeof checks.viewportMinimapStrips === "number" &&
      checks.viewportMinimapStrips > 0,
    "viewport snapshot must include minimap strips",
  );
  assert.ok(
    typeof checks.viewportOverviewMarkers === "number" &&
      checks.viewportOverviewMarkers > 0,
    "viewport snapshot must include overview markers",
  );
  assert.ok(
    typeof checks.viewportFoldedRegions === "number" &&
      checks.viewportFoldedRegions > 0,
    "viewport must fold regions",
  );
  assert.equal(
    checks.initialTokenizedLines,
    TOKENIZE_LINE_COUNT,
    "initial Monarch pass must tokenize all 10,000 lines",
  );
  assert.equal(
    checks.initialTokenizeConverged,
    true,
    "initial Monarch pass must converge at EOF",
  );
  assert.equal(
    checks.incrementalMaxLinesTokenized,
    1,
    "incremental single-line edit must converge in O(1) (1 line)",
  );
  assert.equal(
    checks.incrementalAllConverged,
    true,
    "every incremental edit revalidation must converge",
  );
  assert.equal(
    checks.plainMatchCount,
    LARGE_LINE_COUNT / BLOCK_LINES,
    "plain findMatches exact count",
  );
  assert.equal(
    checks.regexMatchCount,
    LARGE_LINE_COUNT / BLOCK_LINES,
    "regex findMatches exact count",
  );
  assert.equal(
    checks.diffHunkCount,
    DIFF_HUNK_COUNT,
    "Myers diff must produce exactly 25 hunks",
  );
  assert.equal(checks.diffQuitEarly, false, "Myers diff must not quit early");
  assert.equal(
    checks.diffIdentical,
    false,
    "Myers diff inputs must not be identical",
  );
  assert.equal(
    checks.diffHunksWithCharChanges,
    DIFF_HUNK_COUNT,
    "every modified diff hunk must report intra-line charChanges",
  );
}

// ---------------------------------------------------------------------------
// Fixture construction (outside timed regions)
// ---------------------------------------------------------------------------

const largeLines = generateTypeScriptLines(LARGE_LINE_COUNT, SEED);
const largeDoc = largeLines.join("\n");
const largeByteLength = Buffer.byteLength(largeDoc, "utf8");

const tokenizeLines = generateTypeScriptLines(
  TOKENIZE_LINE_COUNT,
  SEED ^ 0x13579bdf,
);
const tokenizeDoc = tokenizeLines.join("\n");

const tsLanguage = getBuiltinMonarchLanguage("typescript");
assert.ok(tsLanguage !== undefined, "built-in TypeScript Monarch grammar");
const tsTokenizer = new MonarchTokenizer("typescript", tsLanguage);

// ---------------------------------------------------------------------------
// Scenario 1: load_100k_lines (PieceTree load + 1,000 random lookups)
// ---------------------------------------------------------------------------

function runLoad100kLines() {
  const model = new TextModel(largeDoc, "typescript");
  const totalLength = model.getValueLength();
  const rand = createRandom(SEED ^ 0x11111111);

  /** @type {{ lineNumber: number; column: number; offset: number }[]} */
  const probes = new Array(LOOKUPS_PER_BATCH);
  let roundTripsPassed = 0;
  for (let i = 0; i < LOOKUPS_PER_BATCH; i += 1) {
    const lineNumber = 1 + Math.floor(rand() * LARGE_LINE_COUNT);
    const lineContent = model.getLineContent(lineNumber);
    const column = 1 + Math.floor(rand() * (lineContent.length + 1));
    const offset = model.getOffsetAt({ lineNumber, column });
    const roundTripped = model.getPositionAt(offset);
    if (
      roundTripped.lineNumber === lineNumber &&
      roundTripped.column === column &&
      lineContent === largeLines[lineNumber - 1]
    ) {
      roundTripsPassed += 1;
    }
    probes[i] = { lineNumber, column, offset };
  }

  // Time 1,000 random getLineContent + getOffsetAt + getPositionAt lookups per batch.
  const lookups = measure(
    () => {
      let checksum = 0;
      for (let i = 0; i < probes.length; i += 1) {
        const p = probes[i];
        const line = model.getLineContent(p.lineNumber);
        const offset = model.getOffsetAt({
          lineNumber: p.lineNumber,
          column: p.column,
        });
        const pos = model.getPositionAt(p.offset);
        checksum += line.length + offset + pos.lineNumber + pos.column;
      }
      keepAlive(checksum);
    },
    { warmupIterations: 20, measuredIterations: 100 },
  );

  // Also measure full PieceTree TextModel construction from the ~4.5 MB string.
  /** @type {TextModel | null} */
  let builtModel = null;
  const modelBuild = measure(
    () => {
      builtModel = new TextModel(largeDoc, "typescript");
      keepAlive(builtModel.getLineCount());
    },
    {
      warmupIterations: 5,
      measuredIterations: 100,
      prepare() {
        if (builtModel !== null) {
          builtModel.dispose();
          builtModel = null;
        }
      },
    },
  );
  if (builtModel !== null) {
    builtModel.dispose();
    builtModel = null;
  }

  const lookupSummary = summarize(lookups.measured);
  const buildSummary = summarize(modelBuild.measured);
  const lineCount = model.getLineCount();
  model.dispose();

  return {
    row: {
      scenario: "load_100k_lines",
      lines: LARGE_LINE_COUNT,
      bytes: largeByteLength,
      totalUtf16Length: totalLength,
      lookupsPerBatch: LOOKUPS_PER_BATCH,
      warmupMeanMsPerBatch: round(summarize(lookups.warmup).meanMs, MS_DIGITS),
      ...summaryFields(lookupSummary, "Batch", MS_DIGITS),
      microsecondsPerLookup: round(
        (lookupSummary.medianMs * 1000) / LOOKUPS_PER_BATCH,
        3,
      ),
      modelBuild: {
        warmupMeanMsPerBuild: round(
          summarize(modelBuild.warmup).meanMs,
          MS_DIGITS,
        ),
        ...summaryFields(buildSummary, "Build", MS_DIGITS),
      },
    },
    lookupSummary,
    buildSummary,
    verification: {
      largeLineCount: lineCount,
      largeByteLength,
      lookupRoundTripsPassed: roundTripsPassed,
    },
  };
}

// ---------------------------------------------------------------------------
// Scenario 2: typing_1000_edits_100k (1,000 sequential typing + undo + redo)
// ---------------------------------------------------------------------------

function runTyping1000Edits100k() {
  const model = new TextModel(largeDoc, "typescript", undefined, {
    maxUndoStackSize: 1500,
  });
  const targetLine = 50_004; // Mid-file line inside a function body
  const originalLineText = model.getLineContent(targetLine);
  const baseColumn = originalLineText.length + 1;
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789_";
  const groupCount = TYPING_EDITS_PER_RUN / TYPING_GROUP_SIZE;

  /** @type {string[]} */
  const typedChars = new Array(TYPING_EDITS_PER_RUN);
  for (let i = 0; i < TYPING_EDITS_PER_RUN; i += 1) {
    typedChars[i] = alphabet[i % alphabet.length];
  }
  const expectedEditedLine = originalLineText + typedChars.join("");

  let lineCountAfter = 0;
  let undoRestoredExact = false;
  let redoRestoredExact = false;

  const resetModelToClean = () => {
    while (model.canUndo()) {
      model.undo();
    }
    if (model.getLineContent(targetLine) !== originalLineText) {
      model.setValue(largeDoc);
    }
  };

  // Measure combined 1,000 sequential typing edits + full undo + full redo.
  const combined = measure(
    () => {
      let col = baseColumn;
      for (let i = 0; i < TYPING_EDITS_PER_RUN; i += 1) {
        if (i > 0 && i % TYPING_GROUP_SIZE === 0) {
          model.pushStackElement();
        }
        const ch = typedChars[i];
        const before = [new Selection(targetLine, col, targetLine, col)];
        model.pushEditOperations(
          before,
          [
            {
              range: new Range(targetLine, col, targetLine, col),
              text: ch,
              forceMoveMarkers: true,
            },
          ],
          () => [new Selection(targetLine, col + 1, targetLine, col + 1)],
        );
        col += 1;
      }
      lineCountAfter = model.getLineCount();

      let undoSteps = 0;
      while (model.canUndo()) {
        model.undo();
        undoSteps += 1;
      }
      undoRestoredExact =
        undoSteps === groupCount &&
        model.getLineContent(targetLine) === originalLineText;

      let redoSteps = 0;
      while (model.canRedo()) {
        model.redo();
        redoSteps += 1;
      }
      redoRestoredExact =
        redoSteps === groupCount &&
        model.getLineContent(targetLine) === expectedEditedLine;

      keepAlive(col + undoSteps + redoSteps);
    },
    {
      warmupIterations: 5,
      measuredIterations: 100,
      prepare: resetModelToClean,
    },
  );

  // Measure typing-only latency (1,000 sequential keystrokes) for exact per-keystroke ms.
  const typingOnly = measure(
    () => {
      let col = baseColumn;
      for (let i = 0; i < TYPING_EDITS_PER_RUN; i += 1) {
        if (i > 0 && i % TYPING_GROUP_SIZE === 0) {
          model.pushStackElement();
        }
        const ch = typedChars[i];
        const before = [new Selection(targetLine, col, targetLine, col)];
        model.pushEditOperations(
          before,
          [
            {
              range: new Range(targetLine, col, targetLine, col),
              text: ch,
              forceMoveMarkers: true,
            },
          ],
          () => [new Selection(targetLine, col + 1, targetLine, col + 1)],
        );
        col += 1;
      }
      keepAlive(col);
    },
    {
      warmupIterations: 5,
      measuredIterations: 100,
      prepare: resetModelToClean,
    },
  );

  model.dispose();

  const combinedSummary = summarize(combined.measured);
  const typingSummary = summarize(typingOnly.measured);

  return {
    row: {
      scenario: "typing_1000_edits_100k",
      lines: LARGE_LINE_COUNT,
      editsPerRun: TYPING_EDITS_PER_RUN,
      undoGroupsPerRun: groupCount,
      warmupMeanMsPerRun: round(summarize(combined.warmup).meanMs, MS_DIGITS),
      ...summaryFields(combinedSummary, "Run", MS_DIGITS),
      typingOnly: {
        warmupMeanMsPerRun: round(
          summarize(typingOnly.warmup).meanMs,
          MS_DIGITS,
        ),
        ...summaryFields(typingSummary, "Run", MS_DIGITS),
        medianMsPerKeystroke: round(
          typingSummary.medianMs / TYPING_EDITS_PER_RUN,
          6,
        ),
        p95MsPerKeystroke: round(
          (typingSummary.p95Ms ?? typingSummary.maxMs) / TYPING_EDITS_PER_RUN,
          6,
        ),
        p99MsPerKeystroke: round(
          (typingSummary.p99Ms ?? typingSummary.maxMs) / TYPING_EDITS_PER_RUN,
          6,
        ),
      },
    },
    combinedSummary,
    typingSummary,
    verification: {
      typingLineCountAfter: lineCountAfter,
      typingUndoRestoredExact: undoRestoredExact,
      typingRedoRestoredExact: redoRestoredExact,
    },
  };
}

// ---------------------------------------------------------------------------
// Scenario 3: viewport_render_100k (40-line viewport scrolling across 100k)
// ---------------------------------------------------------------------------

function runViewportRender100k() {
  const model = new TextModel(largeDoc, "typescript");
  const options = resolveEditorOptions({
    fontSize: 14,
    lineHeight: VIEWPORT_LINE_HEIGHT,
    lineNumbers: "on",
    glyphMargin: true,
    folding: true,
    showFoldingControls: "always",
    renderWhitespace: "boundary",
    renderLineHighlight: "all",
    wordWrap: "off",
    minimap: { enabled: true, renderCharacters: true, maxColumn: 120 },
    guides: { indentation: true, highlightActiveIndentation: true },
    rulers: [80, 120],
  });

  const viewport = new ViewportManager(
    model,
    options,
    VIEWPORT_WIDTH,
    VIEWPORT_HEIGHT,
  );
  const folding = new FoldingController(model, { maxRanges: 5000 });
  const regions = folding.getRegions();
  let foldedCount = 0;
  for (let i = 0; i < regions.length && foldedCount < 250; i += 4) {
    if (folding.fold(regions[i].startLineNumber)) {
      foldedCount += 1;
    }
  }
  viewport.setHiddenAreas(folding.getHiddenRanges());

  // Seed 500 realistic decorations (inline classes, glyph margin, overview ruler).
  const decRand = createRandom(SEED ^ 0x22222222);
  const deltaDecorations = [];
  for (let i = 0; i < DECORATION_COUNT; i += 1) {
    const lineNumber = 1 + Math.floor(decRand() * LARGE_LINE_COUNT);
    const lineLen = Math.max(1, model.getLineLength(lineNumber));
    const startCol = 1 + Math.floor(decRand() * Math.max(1, lineLen - 4));
    const endCol = Math.min(lineLen + 1, startCol + 8);
    deltaDecorations.push({
      range: new Range(lineNumber, startCol, lineNumber, endCol),
      options: {
        inlineClassName: i % 2 === 0 ? "bench-diag-warn" : "bench-find-hit",
        glyphMarginClassName: i % 5 === 0 ? "bench-breakpoint" : undefined,
        overviewRuler: {
          color: i % 2 === 0 ? "#cca700" : "#569cd6",
          position:
            i % 2 === 0 ? OverviewRulerLane.Right : OverviewRulerLane.Center,
        },
      },
    });
  }
  model.deltaDecorations([], deltaDecorations);

  const themeService = new ThemeService();
  themeService.setTheme("vs-dark");
  const minimapModel = new MinimapModel();

  // Precompute syntax tokens per line on demand using the Monarch tokenizer.
  const initialState = tsTokenizer.getInitialState();
  /** @param {number} lineNumber */
  const getLineTokens = (lineNumber) => {
    const lineText = model.getLineContent(lineNumber);
    const { tokens } = tsTokenizer.tokenize(lineText, initialState);
    return toRenderTokenSpans(lineText, tokens, themeService);
  };
  /** @param {number} lineNumber */
  const getFoldState = (lineNumber) => folding.getFoldState(lineNumber);

  // Build 128 deterministic scroll positions spanning the entire 100k-line file.
  const scrollRand = createRandom(SEED ^ 0x33333333);
  const maxScrollTop = Math.max(
    0,
    viewport.getScrollHeight() - VIEWPORT_HEIGHT,
  );
  /** @type {number[]} */
  const scrollTargets = new Array(128);
  for (let i = 0; i < scrollTargets.length; i += 1) {
    const rawTop = Math.floor(scrollRand() * maxScrollTop);
    // Align to exact row boundary so every frame renders exactly 40 rows.
    scrollTargets[i] =
      Math.floor(rawTop / VIEWPORT_LINE_HEIGHT) * VIEWPORT_LINE_HEIGHT;
  }

  let verifiedVisibleLines = 0;
  let verifiedMinimapStrips = 0;
  let verifiedOverviewMarkers = 0;

  const frames = measure(
    (index) => {
      const targetTop = scrollTargets[index % scrollTargets.length];
      viewport.setScrollTop(targetTop);
      const firstLine = Math.max(
        1,
        Math.min(
          LARGE_LINE_COUNT,
          Math.floor(targetTop / VIEWPORT_LINE_HEIGHT) + 5,
        ),
      );
      const selections = [new Selection(firstLine, 3, firstLine, 12)];
      const snapshot = buildEditorViewSnapshot({
        model,
        viewport,
        options,
        selections,
        getLineTokens,
        getFoldState,
        minimapModel,
        darkTheme: true,
        overscanLines: 0,
      });

      verifiedVisibleLines = snapshot.lines.length;
      verifiedMinimapStrips = snapshot.minimapStrips.length;
      verifiedOverviewMarkers = snapshot.overviewMarkers.length;
      keepAlive(
        snapshot.lines.length +
          snapshot.minimapStrips.length +
          snapshot.overviewMarkers.length +
          snapshot.lines[0].spans.length,
      );
    },
    { warmupIterations: 20, measuredIterations: 100 },
  );

  folding.dispose();
  viewport.dispose();
  themeService.dispose();
  model.dispose();

  const summary = summarize(frames.measured);

  return {
    row: {
      scenario: "viewport_render_100k",
      lines: LARGE_LINE_COUNT,
      visibleLines: VIEWPORT_VISIBLE_LINES,
      decorations: DECORATION_COUNT,
      foldedRegions: foldedCount,
      minimapEnabled: true,
      warmupMeanMsPerFrame: round(summarize(frames.warmup).meanMs, MS_DIGITS),
      ...summaryFields(summary, "Frame", MS_DIGITS),
    },
    summary,
    verification: {
      viewportVisibleLines: verifiedVisibleLines,
      viewportMinimapStrips: verifiedMinimapStrips,
      viewportOverviewMarkers: verifiedOverviewMarkers,
      viewportFoldedRegions: foldedCount,
    },
  };
}

// ---------------------------------------------------------------------------
// Scenario 4 & 5: Monarch initial 10k + incremental single-line edit
// ---------------------------------------------------------------------------

function runMonarchTokenization() {
  const model = new TextModel(tokenizeDoc, "typescript");
  const controller = new TokenizationController(model, tsTokenizer);

  let initialLinesTokenized = 0;
  let initialConverged = false;

  const initial = measure(
    () => {
      const result = controller.revalidateFrom(1);
      initialLinesTokenized = result.linesTokenized;
      initialConverged = result.converged;
      keepAlive(result.linesTokenized + controller.validUpToLine);
    },
    {
      warmupIterations: 5,
      measuredIterations: 100,
      prepare() {
        controller.setTokensProvider(tsTokenizer);
      },
    },
  );

  // Ensure full 10k lines are tokenized before incremental edit measurement.
  controller.setTokensProvider(tsTokenizer);
  const preWarm = controller.revalidateFrom(1);
  assert.equal(preWarm.linesTokenized, TOKENIZE_LINE_COUNT);
  assert.equal(controller.validUpToLine, TOKENIZE_LINE_COUNT);

  const editLineText = model.getLineContent(INCREMENTAL_EDIT_LINE);
  const literalIdx = editLineText.indexOf("0.5");
  assert.ok(literalIdx >= 0, "expected 0.5 literal on incremental edit line");
  const editStartCol = literalIdx + 1;
  const editEndCol = editStartCol + 3;
  const editRange = new Range(
    INCREMENTAL_EDIT_LINE,
    editStartCol,
    INCREMENTAL_EDIT_LINE,
    editEndCol,
  );

  let maxLinesTokenized = 0;
  let allConverged = true;

  const incremental = measure(
    () => {
      const result = controller.revalidateFrom(INCREMENTAL_EDIT_LINE);
      if (result.linesTokenized > maxLinesTokenized) {
        maxLinesTokenized = result.linesTokenized;
      }
      if (
        !result.converged ||
        controller.validUpToLine !== TOKENIZE_LINE_COUNT
      ) {
        allConverged = false;
      }
      keepAlive(result.linesTokenized + result.toLineNumber);
    },
    {
      warmupIterations: 20,
      measuredIterations: 100,
      prepare(index) {
        const nextLiteral = (index & 1) === 0 ? "0.6" : "0.5";
        model.applyEdits([{ range: editRange, text: nextLiteral }]);
      },
    },
  );

  controller.dispose();
  model.dispose();

  const initialSummary = summarize(initial.measured);
  const incrementalSummary = summarize(incremental.measured);

  return {
    initialRow: {
      scenario: "monarch_tokenize_10k_initial",
      lines: TOKENIZE_LINE_COUNT,
      language: "typescript",
      warmupMeanMsPerPass: round(summarize(initial.warmup).meanMs, MS_DIGITS),
      ...summaryFields(initialSummary, "Pass", MS_DIGITS),
      linesPerSecondMedian:
        initialSummary.medianMs > 0
          ? Math.round((TOKENIZE_LINE_COUNT / initialSummary.medianMs) * 1000)
          : 0,
    },
    incrementalRow: {
      scenario: "monarch_tokenize_incremental_edit",
      lines: TOKENIZE_LINE_COUNT,
      editedLine: INCREMENTAL_EDIT_LINE,
      maxLinesTokenized,
      convergedEveryRun: allConverged,
      warmupMeanMsPerEdit: round(
        summarize(incremental.warmup).meanMs,
        MS_DIGITS,
      ),
      ...summaryFields(incrementalSummary, "Edit", MS_DIGITS),
    },
    initialSummary,
    incrementalSummary,
    verification: {
      initialTokenizedLines: initialLinesTokenized,
      initialTokenizeConverged: initialConverged,
      incrementalMaxLinesTokenized: maxLinesTokenized,
      incrementalAllConverged: allConverged,
    },
  };
}

// ---------------------------------------------------------------------------
// Scenario 6: find_regex_100k (plain & regex findMatches across 100k lines)
// ---------------------------------------------------------------------------

function runFindRegex100k() {
  const model = new TextModel(largeDoc, "typescript");
  const plainQuery = "BENCH_TARGET_PLAIN";
  const regexQuery = "computeStep_(\\d+)\\(dt: number";

  let plainMatchCount = 0;
  let regexMatchCount = 0;

  const plain = measure(
    () => {
      const matches = model.findMatches(
        plainQuery,
        false,
        false,
        true,
        null,
        false,
        LARGE_LINE_COUNT,
      );
      plainMatchCount = matches.length;
      keepAlive(matches.length);
    },
    { warmupIterations: 5, measuredIterations: 100 },
  );

  const regex = measure(
    () => {
      const matches = model.findMatches(
        regexQuery,
        false,
        true,
        true,
        null,
        true,
        LARGE_LINE_COUNT,
      );
      regexMatchCount = matches.length;
      keepAlive(matches.length);
    },
    { warmupIterations: 5, measuredIterations: 100 },
  );

  model.dispose();

  const plainSummary = summarize(plain.measured);
  const regexSummary = summarize(regex.measured);

  return {
    row: {
      scenario: "find_regex_100k",
      lines: LARGE_LINE_COUNT,
      bytes: largeByteLength,
      plainQuery,
      regexQuery,
      plain: {
        matches: plainMatchCount,
        warmupMeanMsPerScan: round(summarize(plain.warmup).meanMs, MS_DIGITS),
        ...summaryFields(plainSummary, "Scan", MS_DIGITS),
      },
      regex: {
        matches: regexMatchCount,
        warmupMeanMsPerScan: round(summarize(regex.warmup).meanMs, MS_DIGITS),
        ...summaryFields(regexSummary, "Scan", MS_DIGITS),
      },
    },
    plainSummary,
    regexSummary,
    verification: {
      plainMatchCount,
      regexMatchCount,
    },
  };
}

// ---------------------------------------------------------------------------
// Scenario 7: myers_diff_5k (5,000-line Myers diff with 25 hunks & char diff)
// ---------------------------------------------------------------------------

function runMyersDiff5k() {
  const { originalLines, modifiedLines } = generateDiffPair(
    DIFF_LINE_COUNT,
    DIFF_HUNK_COUNT,
    SEED ^ 0x44444444,
  );

  let diffHunkCount = 0;
  let diffQuitEarly = true;
  let diffIdentical = true;
  let diffHunksWithCharChanges = 0;

  const diffRun = measure(
    () => {
      const result = computeLineDiff(originalLines, modifiedLines, {
        ignoreTrimWhitespace: true,
        computeCharChanges: true,
      });
      diffHunkCount = result.changes.length;
      diffQuitEarly = result.quitEarly;
      diffIdentical = result.identical;
      let withChars = 0;
      for (let i = 0; i < result.changes.length; i += 1) {
        const chars = result.changes[i].charChanges;
        if (chars !== undefined && chars.length > 0) {
          withChars += 1;
        }
      }
      diffHunksWithCharChanges = withChars;
      keepAlive(result.changes.length + withChars);
    },
    { warmupIterations: 10, measuredIterations: 100 },
  );

  const summary = summarize(diffRun.measured);

  return {
    row: {
      scenario: "myers_diff_5k",
      originalLines: originalLines.length,
      modifiedLines: modifiedLines.length,
      hunks: diffHunkCount,
      hunksWithCharChanges: diffHunksWithCharChanges,
      computeCharChanges: true,
      warmupMeanMsPerDiff: round(summarize(diffRun.warmup).meanMs, MS_DIGITS),
      ...summaryFields(summary, "Diff", MS_DIGITS),
    },
    summary,
    verification: {
      diffHunkCount,
      diffQuitEarly,
      diffIdentical,
      diffHunksWithCharChanges,
    },
  };
}

// ---------------------------------------------------------------------------
// Run all scenarios + verify invariants + write JSON + print report
// ---------------------------------------------------------------------------

const loadResult = runLoad100kLines();
const typingResult = runTyping1000Edits100k();
const viewportResult = runViewportRender100k();
const monarchResult = runMonarchTokenization();
const findResult = runFindRegex100k();
const diffResult = runMyersDiff5k();

verify({
  ...loadResult.verification,
  ...typingResult.verification,
  ...viewportResult.verification,
  ...monarchResult.verification,
  ...findResult.verification,
  ...diffResult.verification,
});

const scenarios = [
  loadResult.row,
  typingResult.row,
  viewportResult.row,
  monarchResult.initialRow,
  monarchResult.incrementalRow,
  findResult.row,
  diffResult.row,
];

const host = hostRecord();
const record = {
  _note: MEASUREMENT_NOTE,
  benchmark: "editor-performance",
  specification:
    "@fourjs/ui Monaco-parity code editor hot paths (PieceTree, UndoRedo, Viewport/Minimap, Monarch, Find/Regex, Myers Diff)",
  recordedAt: new Date().toISOString(),
  seed: SEED,
  fixtures: {
    largeLineCount: LARGE_LINE_COUNT,
    largeByteLength,
    tokenizeLineCount: TOKENIZE_LINE_COUNT,
    diffLineCount: DIFF_LINE_COUNT,
    diffHunkCount: DIFF_HUNK_COUNT,
  },
  scenarios,
  keepAliveTotal: round(keepAliveTotal(), 6),
  ...host,
  hostCaveat:
    "Recorded on the local host or shared CI runner; numbers are observational and never gated in CI.",
};

const outputPath = writeResult("editor-performance", record);

/**
 * Formats one report table row with aligned median / p95 / p99 columns.
 * @param {string} label
 * @param {{ medianMs: number; p95Ms?: number; p99Ms?: number }} summary
 * @param {string} unit
 */
function formatSummaryRow(label, summary, unit) {
  const med = round(summary.medianMs, MS_DIGITS).toFixed(MS_DIGITS);
  const p95 =
    summary.p95Ms === undefined
      ? "—"
      : round(summary.p95Ms, MS_DIGITS).toFixed(MS_DIGITS);
  const p99 =
    summary.p99Ms === undefined
      ? "—"
      : round(summary.p99Ms, MS_DIGITS).toFixed(MS_DIGITS);
  return `  ${label.padEnd(38)} ${med.padStart(10)} ${p95.padStart(10)} ${p99.padStart(10)}  ms/${unit}`;
}

printReport([
  "fourJS — Monaco-parity code editor performance (@fourjs/ui)",
  `  fixtures                100k TS (${round(largeByteLength / (1024 * 1024), 2)} MB), 10k TS tokenize, 5k Myers diff (25 hunks)`,
  "",
  "  scenario                                   median        p95        p99  unit",
  formatSummaryRow(
    "load_100k_lines (1,000 lookups)",
    loadResult.lookupSummary,
    "batch",
  ),
  formatSummaryRow(
    "load_100k_lines (TextModel build)",
    loadResult.buildSummary,
    "build",
  ),
  formatSummaryRow(
    "typing_1000_edits_100k (+undo/redo)",
    typingResult.combinedSummary,
    "run",
  ),
  formatSummaryRow(
    "typing_1000_edits_100k (typing only)",
    typingResult.typingSummary,
    "run",
  ),
  formatSummaryRow(
    "viewport_render_100k (40 rows)",
    viewportResult.summary,
    "frame",
  ),
  formatSummaryRow(
    "monarch_tokenize_10k_initial",
    monarchResult.initialSummary,
    "pass",
  ),
  formatSummaryRow(
    "monarch_tokenize_incremental_edit",
    monarchResult.incrementalSummary,
    "edit",
  ),
  formatSummaryRow(
    "find_regex_100k (plain 5k hits)",
    findResult.plainSummary,
    "scan",
  ),
  formatSummaryRow(
    "find_regex_100k (regex 5k hits)",
    findResult.regexSummary,
    "scan",
  ),
  formatSummaryRow(
    "myers_diff_5k (25 hunks + charDiff)",
    diffResult.summary,
    "diff",
  ),
  "",
  `  per-keystroke latency   median ${typingResult.row.typingOnly.medianMsPerKeystroke} ms, p95 ${typingResult.row.typingOnly.p95MsPerKeystroke} ms, p99 ${typingResult.row.typingOnly.p99MsPerKeystroke} ms (100k-line doc)`,
  `  incremental monarch     max ${monarchResult.incrementalRow.maxLinesTokenized} line re-tokenized per edit (O(1) convergence verified)`,
  `  keep-alive fold         ${round(keepAliveTotal(), 6)}`,
  "",
  ...hostLines(host, "Monaco-parity CPU hot-path measurement; no DOM paint."),
  "",
  `  written                 ${outputPath}`,
]);
