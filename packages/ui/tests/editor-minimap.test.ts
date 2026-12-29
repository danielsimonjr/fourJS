import { describe, expect, it, vi } from "vitest";
import type { IModelDecoration } from "../src/editor/decorations.js";
import {
  MinimapModel,
  type MinimapLineTokenizer,
  type MinimapViewportInput,
} from "../src/editor/minimap.js";
import {
  resolveEditorOptions,
  type IEditorMinimapOptions,
  type ResolvedMinimapOptions,
} from "../src/editor/options.js";
import { TextModel } from "../src/editor/text-model.js";
import { OverviewRulerLane, Range } from "../src/editor/types.js";

function makeOptions(
  overrides: IEditorMinimapOptions = {},
): ResolvedMinimapOptions {
  return resolveEditorOptions({ minimap: overrides }).minimap;
}

function makeViewport(
  overrides: Partial<MinimapViewportInput> = {},
): MinimapViewportInput {
  const totalLines = overrides.totalLines ?? 100;
  const lineHeight = overrides.lineHeight ?? 20;
  const viewportHeight = overrides.viewportHeight ?? 600;
  const scrollHeight = overrides.scrollHeight ?? totalLines * lineHeight;
  const scrollTop = overrides.scrollTop ?? 0;
  const visibleLines = Math.max(1, Math.ceil(viewportHeight / lineHeight));
  const firstVisibleLine =
    overrides.firstVisibleLine ??
    Math.min(totalLines, Math.floor(scrollTop / lineHeight) + 1);
  const lastVisibleLine =
    overrides.lastVisibleLine ??
    Math.min(totalLines, firstVisibleLine + visibleLines - 1);

  return {
    scrollTop,
    scrollHeight,
    viewportHeight,
    lineHeight,
    totalLines,
    firstVisibleLine,
    lastVisibleLine,
  };
}

function makeDecoration(
  id: string,
  startLine: number,
  endLine: number,
  options: IModelDecoration["options"],
): IModelDecoration {
  return {
    id,
    ownerId: 0,
    range: new Range(startLine, 1, endLine, 1),
    options,
  };
}

describe("MinimapModel", () => {
  const minimap = new MinimapModel();

  describe("computeSlider", () => {
    it("returns hidden geometry when minimap is disabled", () => {
      const options = makeOptions({ enabled: false, scale: 2 });
      const viewport = makeViewport({ totalLines: 500 });
      const slider = minimap.computeSlider(options, viewport);

      expect(slider).toEqual({
        visible: false,
        sliderTop: 0,
        sliderHeight: 0,
        minimapHeight: 0,
        startLineNumber: 0,
        endLineNumber: 0,
        lineHeightPx: 4,
        linesPerPixel: 0,
      });
    });

    it("returns hidden geometry for invalid viewport dimensions", () => {
      const options = makeOptions();
      expect(
        minimap.computeSlider(options, makeViewport({ viewportHeight: 0 }))
          .visible,
      ).toBe(false);
      expect(
        minimap.computeSlider(options, makeViewport({ totalLines: 0 })).visible,
      ).toBe(false);
      expect(
        minimap.computeSlider(options, makeViewport({ lineHeight: 0 })).visible,
      ).toBe(false);
      expect(
        minimap.computeSlider(
          options,
          makeViewport({ viewportHeight: Number.NaN }),
        ).visible,
      ).toBe(false);
    });

    it("normalizes invalid scale and non-finite scroll values safely", () => {
      const badScaleOptions: ResolvedMinimapOptions = {
        ...makeOptions(),
        scale: 0,
      };
      const slider = minimap.computeSlider(badScaleOptions, {
        scrollTop: Number.NaN,
        scrollHeight: Number.NaN,
        viewportHeight: 600,
        lineHeight: 20,
        totalLines: 100,
        firstVisibleLine: 1,
        lastVisibleLine: 30,
      });

      expect(slider.visible).toBe(true);
      expect(slider.lineHeightPx).toBe(2);
      expect(slider.sliderTop).toBe(0);
      expect(slider.sliderHeight).toBe(60);
    });

    it("respects scale multiplier for both character and block modes", () => {
      const viewport = makeViewport({ totalLines: 100, viewportHeight: 600 });
      for (const renderCharacters of [true, false]) {
        for (const scale of [1, 2, 3]) {
          const slider = minimap.computeSlider(
            makeOptions({ scale, renderCharacters }),
            viewport,
          );
          expect(slider.lineHeightPx).toBe(2 * scale);
          expect(slider.linesPerPixel).toBeCloseTo(1 / (2 * scale), 6);
        }
      }
    });

    it("handles small files across proportional, fill, and fit modes", () => {
      // 20 lines * 2px = 40px natural height inside 600px viewport
      const viewport = makeViewport({
        totalLines: 20,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 400,
      });

      const proportional = minimap.computeSlider(
        makeOptions({ size: "proportional" }),
        viewport,
      );
      expect(proportional.visible).toBe(true);
      expect(proportional.minimapHeight).toBe(40);
      expect(proportional.startLineNumber).toBe(1);
      expect(proportional.endLineNumber).toBe(20);
      expect(proportional.sliderTop).toBe(0);
      expect(proportional.sliderHeight).toBe(40);
      expect(proportional.linesPerPixel).toBe(0.5);

      const fit = minimap.computeSlider(makeOptions({ size: "fit" }), viewport);
      expect(fit.minimapHeight).toBe(40);
      expect(fit.startLineNumber).toBe(1);
      expect(fit.endLineNumber).toBe(20);
      expect(fit.sliderHeight).toBe(40);
      expect(fit.linesPerPixel).toBe(0.5);

      const fill = minimap.computeSlider(
        makeOptions({ size: "fill" }),
        viewport,
      );
      expect(fill.minimapHeight).toBe(600);
      expect(fill.startLineNumber).toBe(1);
      expect(fill.endLineNumber).toBe(20);
      expect(fill.sliderHeight).toBe(600);
      expect(fill.linesPerPixel).toBeCloseTo(20 / 600, 6);
    });

    it("enforces 20px minimum slider height on 1-line files and clamps to tiny viewports", () => {
      const singleLine = makeViewport({
        totalLines: 1,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 20,
      });
      const slider = minimap.computeSlider(makeOptions(), singleLine);
      expect(slider.minimapHeight).toBe(2);
      expect(slider.sliderHeight).toBe(20);
      expect(slider.sliderTop).toBe(0);

      const tinyViewport = makeViewport({
        totalLines: 10,
        lineHeight: 20,
        viewportHeight: 12,
        scrollHeight: 200,
      });
      const tinySlider = minimap.computeSlider(makeOptions(), tinyViewport);
      expect(tinySlider.sliderHeight).toBe(12);
    });

    it("slides the minimap window smoothly across a 100k-line document in proportional mode", () => {
      const totalLines = 100_000;
      const lineHeight = 20;
      const viewportHeight = 600;
      const scrollHeight = totalLines * lineHeight;
      const maxScrollTop = scrollHeight - viewportHeight;
      const options = makeOptions({ size: "proportional", scale: 1 });

      const top = minimap.computeSlider(
        options,
        makeViewport({
          totalLines,
          lineHeight,
          viewportHeight,
          scrollHeight,
          scrollTop: 0,
        }),
      );
      expect(top.minimapHeight).toBe(600);
      expect(top.startLineNumber).toBe(1);
      expect(top.endLineNumber).toBe(300);
      expect(top.sliderTop).toBe(0);
      expect(top.sliderHeight).toBe(60);

      const mid = minimap.computeSlider(
        options,
        makeViewport({
          totalLines,
          lineHeight,
          viewportHeight,
          scrollHeight,
          scrollTop: maxScrollTop / 2,
        }),
      );
      expect(mid.startLineNumber).toBe(49_851);
      expect(mid.endLineNumber).toBe(50_150);
      expect(mid.endLineNumber - mid.startLineNumber + 1).toBe(300);
      expect(mid.sliderTop).toBeCloseTo(270, 4);
      expect(mid.sliderHeight).toBe(60);

      const bottom = minimap.computeSlider(
        options,
        makeViewport({
          totalLines,
          lineHeight,
          viewportHeight,
          scrollHeight,
          scrollTop: maxScrollTop,
        }),
      );
      expect(bottom.startLineNumber).toBe(99_701);
      expect(bottom.endLineNumber).toBe(100_000);
      expect(bottom.sliderTop).toBeCloseTo(540, 4);
      expect(bottom.sliderTop + bottom.sliderHeight).toBeCloseTo(600, 4);

      // Out-of-bounds scrollTop clamps safely
      const over = minimap.computeSlider(
        options,
        makeViewport({
          totalLines,
          lineHeight,
          viewportHeight,
          scrollHeight,
          scrollTop: maxScrollTop + 50_000,
        }),
      );
      expect(over).toEqual(bottom);

      const under = minimap.computeSlider(
        options,
        makeViewport({
          totalLines,
          lineHeight,
          viewportHeight,
          scrollHeight,
          scrollTop: -500,
        }),
      );
      expect(under).toEqual(top);
    });

    it("compresses 100k-line documents in fill and fit modes with 20px clamped slider", () => {
      const totalLines = 100_000;
      const lineHeight = 20;
      const viewportHeight = 600;
      const scrollHeight = totalLines * lineHeight;
      const maxScrollTop = scrollHeight - viewportHeight;

      for (const size of ["fill", "fit"] as const) {
        const options = makeOptions({ size, scale: 1 });
        const top = minimap.computeSlider(
          options,
          makeViewport({
            totalLines,
            lineHeight,
            viewportHeight,
            scrollHeight,
            scrollTop: 0,
          }),
        );
        expect(top.minimapHeight).toBe(600);
        expect(top.startLineNumber).toBe(1);
        expect(top.endLineNumber).toBe(100_000);
        expect(top.sliderHeight).toBe(20);
        expect(top.sliderTop).toBe(0);
        expect(top.linesPerPixel).toBeCloseTo(100_000 / 600, 6);

        const mid = minimap.computeSlider(
          options,
          makeViewport({
            totalLines,
            lineHeight,
            viewportHeight,
            scrollHeight,
            scrollTop: maxScrollTop / 2,
          }),
        );
        expect(mid.sliderTop).toBeCloseTo(290, 4);

        const bottom = minimap.computeSlider(
          options,
          makeViewport({
            totalLines,
            lineHeight,
            viewportHeight,
            scrollHeight,
            scrollTop: maxScrollTop,
          }),
        );
        expect(bottom.sliderTop).toBeCloseTo(580, 4);
      }
    });
  });

  describe("scrollTopForMinimapY", () => {
    it("maps top, middle, bottom, and out-of-bounds clicks accurately", () => {
      const viewport = makeViewport({
        totalLines: 100_000,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 2_000_000,
        scrollTop: 0,
      });
      const maxScrollTop = 2_000_000 - 600;
      const options = makeOptions({ size: "proportional", scale: 1 });

      // Slider height is 60px, so center <= 30 maps to 0
      expect(minimap.scrollTopForMinimapY(-50, options, viewport)).toBe(0);
      expect(minimap.scrollTopForMinimapY(0, options, viewport)).toBe(0);
      expect(minimap.scrollTopForMinimapY(30, options, viewport)).toBe(0);

      // Middle of 600px minimap is y=300 -> 50% scroll
      expect(minimap.scrollTopForMinimapY(300, options, viewport)).toBeCloseTo(
        maxScrollTop / 2,
        4,
      );

      // Center >= 570 maps to maxScrollTop
      expect(minimap.scrollTopForMinimapY(570, options, viewport)).toBeCloseTo(
        maxScrollTop,
        4,
      );
      expect(minimap.scrollTopForMinimapY(600, options, viewport)).toBeCloseTo(
        maxScrollTop,
        4,
      );
      expect(
        minimap.scrollTopForMinimapY(99_999, options, viewport),
      ).toBeCloseTo(maxScrollTop, 4);
      expect(minimap.scrollTopForMinimapY(Number.NaN, options, viewport)).toBe(
        0,
      );
    });

    it("round-trips slider center Y back to the exact scrollTop in every sizing mode", () => {
      const totalLines = 5_000;
      const lineHeight = 20;
      const viewportHeight = 500;
      const scrollHeight = totalLines * lineHeight;
      const maxScrollTop = scrollHeight - viewportHeight;

      for (const size of ["proportional", "fill", "fit"] as const) {
        const options = makeOptions({ size, scale: 1 });
        for (const fraction of [0, 0.15, 0.5, 0.82, 1]) {
          const targetScroll = fraction * maxScrollTop;
          const viewport = makeViewport({
            totalLines,
            lineHeight,
            viewportHeight,
            scrollHeight,
            scrollTop: targetScroll,
          });
          const slider = minimap.computeSlider(options, viewport);
          const centerY = slider.sliderTop + slider.sliderHeight / 2;
          const mapped = minimap.scrollTopForMinimapY(
            centerY,
            options,
            viewport,
          );
          expect(mapped).toBeCloseTo(targetScroll, 4);
        }
      }
    });

    it("handles non-scrollable, disabled, and unmovable slider edge cases", () => {
      const nonScrollable = makeViewport({
        totalLines: 10,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 200,
      });
      expect(
        minimap.scrollTopForMinimapY(100, makeOptions(), nonScrollable),
      ).toBe(0);

      const badViewport = makeViewport({
        viewportHeight: 0,
        scrollHeight: 0,
      });
      expect(
        minimap.scrollTopForMinimapY(100, makeOptions(), badViewport),
      ).toBe(0);

      // Disabled minimap keeps current clamped scrollTop
      const scrollable = makeViewport({
        totalLines: 500,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 10_000,
        scrollTop: 1234,
      });
      expect(
        minimap.scrollTopForMinimapY(
          300,
          makeOptions({ enabled: false }),
          scrollable,
        ),
      ).toBe(1234);

      expect(
        minimap.scrollTopForMinimapY(300, makeOptions({ enabled: false }), {
          ...scrollable,
          scrollTop: Number.NaN,
        }),
      ).toBe(0);

      // Scrollable beyond last line on a 3-line file where minimapHeight (6) <= sliderHeight (20)
      const shortBeyondLast = makeViewport({
        totalLines: 3,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 640,
        scrollTop: 0,
      });
      expect(
        minimap.scrollTopForMinimapY(10, makeOptions(), shortBeyondLast),
      ).toBe(0);
    });
  });

  describe("computeLineStrips", () => {
    it("returns empty array when disabled, disposed, or out of model bounds", () => {
      const model = new TextModel("hello\nworld");
      const viewport = makeViewport({ totalLines: 2 });

      expect(
        minimap.computeLineStrips(
          model,
          makeOptions({ enabled: false }),
          viewport,
        ),
      ).toEqual([]);

      // Start line beyond model's actual line count
      const farViewport = makeViewport({
        totalLines: 10_000,
        lineHeight: 20,
        viewportHeight: 600,
        scrollHeight: 200_000,
        scrollTop: 199_400,
      });
      expect(
        minimap.computeLineStrips(model, makeOptions(), farViewport),
      ).toEqual([]);

      model.dispose();
      expect(minimap.computeLineStrips(model, makeOptions(), viewport)).toEqual(
        [],
      );
    });

    it("produces compact non-whitespace runs for plain text, tabs, and whitespace", () => {
      const model = new TextModel(
        [
          "  hello   world  ",
          "\tconst\tx = 1;",
          "",
          "    \t\v\f  ",
          "a\tb",
        ].join("\n"),
        "typescript",
        undefined,
        { tabSize: 4 },
      );

      const strips = minimap.computeLineStrips(
        model,
        makeOptions({ renderCharacters: true }),
        makeViewport({ totalLines: 5 }),
      );

      expect(strips).toHaveLength(5);

      // Line 1: "  hello   world  "
      expect(strips[0]).toEqual({
        lineNumber: 1,
        y: 0,
        runs: [
          { startColumn: 3, length: 5, color: null },
          { startColumn: 11, length: 5, color: null },
        ],
        decorationColors: [],
      });

      // Line 2: "\tconst\tx = 1;" (tab->col 5, "const" cols 5..9, next col 10 -> tab to col 13)
      expect(strips[1]).toEqual({
        lineNumber: 2,
        y: 2,
        runs: [
          { startColumn: 5, length: 5, color: null },
          { startColumn: 13, length: 1, color: null },
          { startColumn: 15, length: 1, color: null },
          { startColumn: 17, length: 2, color: null },
        ],
        decorationColors: [],
      });

      // Line 3: empty
      expect(strips[2].runs).toEqual([]);

      // Line 4: whitespace-only
      expect(strips[3].runs).toEqual([]);

      // Line 5: "a\tb" ('a' at col 1, tab advances col 2 -> col 5, 'b' at col 5)
      expect(strips[4].runs).toEqual([
        { startColumn: 1, length: 1, color: null },
        { startColumn: 5, length: 1, color: null },
      ]);

      model.dispose();
    });

    it("caps runs strictly at options.maxColumn and handles non-finite maxColumn", () => {
      const longLine = "a".repeat(200);
      const model = new TextModel(longLine);
      const viewport = makeViewport({ totalLines: 1 });

      const capped = minimap.computeLineStrips(
        model,
        makeOptions({ maxColumn: 25 }),
        viewport,
      );
      expect(capped[0].runs).toEqual([
        { startColumn: 1, length: 25, color: null },
      ]);

      const fallbackMaxCol: ResolvedMinimapOptions = {
        ...makeOptions(),
        maxColumn: Number.NaN,
      };
      const fallbackStrips = minimap.computeLineStrips(
        model,
        fallbackMaxCol,
        viewport,
      );
      expect(fallbackStrips[0].runs).toEqual([
        { startColumn: 1, length: 120, color: null },
      ]);

      model.dispose();
    });

    it("collapses runs into a single simplified bar when renderCharacters is false", () => {
      const model = new TextModel(
        ["  foo   bar  ", "   ", "  const x = 1;"].join("\n"),
      );
      const viewport = makeViewport({ totalLines: 3 });

      const untokenized = minimap.computeLineStrips(
        model,
        makeOptions({ renderCharacters: false }),
        viewport,
      );
      expect(untokenized[0].runs).toEqual([
        { startColumn: 3, length: 9, color: null },
      ]);
      expect(untokenized[1].runs).toEqual([]);
      expect(untokenized[2].runs).toEqual([
        { startColumn: 3, length: 12, color: null },
      ]);

      const tokenizer: MinimapLineTokenizer = (lineNumber) => {
        if (lineNumber === 3) {
          return [
            { startColumn: 3, endColumn: 8, color: "#569cd6" }, // "const" (5)
            { startColumn: 9, endColumn: 10, color: "#9cdcfe" }, // "x" (1)
            { startColumn: 13, endColumn: 14, color: "#b5cea8" }, // "1" (1)
          ];
        }
        return [];
      };
      const tokenized = minimap.computeLineStrips(
        model,
        makeOptions({ renderCharacters: false }),
        viewport,
        undefined,
        tokenizer,
      );
      // Dominant color is #569cd6 (length 5)
      expect(tokenized[2].runs).toEqual([
        { startColumn: 3, length: 12, color: "#569cd6" },
      ]);

      model.dispose();
    });

    it("applies custom tokenizer color runs, coalescing adjacent same-color tokens and handling unsorted/empty spans", () => {
      const model = new TextModel("\tfooBar(42) baz", "typescript", undefined, {
        tabSize: 4,
      });
      const viewport = makeViewport({ totalLines: 1 });

      // Raw columns: 1='\t', 2..4='foo', 5..7='Bar', 8='(', 9..10='42', 11=')', 12=' ', 13..15='baz'
      const tokenizer: MinimapLineTokenizer = () => [
        // Intentionally unsorted plus an empty token and an untokenized gap ("baz")
        { startColumn: 9, endColumn: 11, color: "#b5cea8" }, // "42"
        { startColumn: 2, endColumn: 2, color: "#ff0000" }, // empty -> skipped
        { startColumn: 5, endColumn: 8, color: "#dcdcaa" }, // "Bar" (same color as "foo")
        { startColumn: 2, endColumn: 5, color: "#dcdcaa" }, // "foo"
        { startColumn: 8, endColumn: 9, color: "#ffd700" }, // "("
        { startColumn: 11, endColumn: 12, color: "#ffd700" }, // ")"
      ];

      const strips = minimap.computeLineStrips(
        model,
        makeOptions({ renderCharacters: true }),
        viewport,
        undefined,
        tokenizer,
      );

      // Visual columns: tab -> col 5; "fooBar" cols 5..10; "(" col 11; "42" cols 12..13; ")" col 14; " " col 15; "baz" cols 16..18
      expect(strips[0].runs).toEqual([
        { startColumn: 5, length: 6, color: "#dcdcaa" },
        { startColumn: 11, length: 1, color: "#ffd700" },
        { startColumn: 12, length: 2, color: "#b5cea8" },
        { startColumn: 14, length: 1, color: "#ffd700" },
        { startColumn: 16, length: 3, color: null },
      ]);

      model.dispose();
    });

    it("attaches deduplicated inline minimap decoration colors overlapping each line", () => {
      const model = new TextModel("line1\nline2\nline3\nline4");
      const decorations: IModelDecoration[] = [
        makeDecoration("d1", 1, 2, {
          minimap: { color: "#ff0000", position: 1 },
        }),
        makeDecoration("d2", 2, 2, {
          minimap: { color: "#ff0000", position: 2 },
        }),
        makeDecoration("d3", 2, 3, {
          minimap: { color: "#00ff00", position: 1 },
        }),
        makeDecoration("d4", 3, 3, {
          minimap: { color: "" },
        }),
        makeDecoration("d5", 4, 4, {
          className: "no-minimap-opt",
        }),
        makeDecoration("d6", 10, 12, {
          minimap: { color: "#0000ff" },
        }),
      ];

      const strips = minimap.computeLineStrips(
        model,
        makeOptions(),
        makeViewport({ totalLines: 4 }),
        decorations,
      );

      expect(strips[0].decorationColors).toEqual(["#ff0000"]);
      expect(strips[1].decorationColors).toEqual(["#ff0000", "#00ff00"]);
      expect(strips[2].decorationColors).toEqual(["#00ff00"]);
      expect(strips[3].decorationColors).toEqual([]);

      model.dispose();
    });

    it("handles non-downsampled fill/fit and single-row viewport edge case", () => {
      const model = new TextModel("one\ntwo\nthree\nfour");

      // Small file in fill mode spreads strips evenly across viewportHeight (40px / 4 = 10px)
      const fillStrips = minimap.computeLineStrips(
        model,
        makeOptions({ size: "fill", scale: 1 }),
        makeViewport({
          totalLines: 4,
          viewportHeight: 40,
          lineHeight: 20,
          scrollHeight: 80,
        }),
      );
      expect(fillStrips.map((s) => s.y)).toEqual([0, 10, 20, 30]);

      // Tiny viewport where maxRows === 1 on a 4-line file
      const singleRowStrips = minimap.computeLineStrips(
        model,
        makeOptions({ size: "fit", scale: 1 }),
        makeViewport({
          totalLines: 4,
          viewportHeight: 2,
          lineHeight: 20,
          scrollHeight: 80,
        }),
        [
          makeDecoration("d-mid", 3, 3, {
            minimap: { color: "#abcdef" },
          }),
        ],
      );
      expect(singleRowStrips).toHaveLength(1);
      expect(singleRowStrips[0].lineNumber).toBe(1);
      expect(singleRowStrips[0].y).toBe(0);
      expect(singleRowStrips[0].decorationColors).toEqual(["#abcdef"]);

      model.dispose();
    });

    it("stays O(viewportHeight) fast on a 100k-line model across proportional, fill, and fit", () => {
      const totalLines = 100_000;
      const lines = new Array<string>(totalLines);
      for (let i = 0; i < totalLines; i++) {
        lines[i] = `  line_${i + 1} = ${i};`;
      }
      const model = new TextModel(lines.join("\n"));
      const spy = vi.spyOn(model, "getLineContent");

      const viewportHeight = 600;
      const lineHeight = 20;
      const scrollHeight = totalLines * lineHeight;
      const maxScrollTop = scrollHeight - viewportHeight;

      // 1) Proportional at midpoint: only 300 lines sampled!
      const propMidStrips = minimap.computeLineStrips(
        model,
        makeOptions({ size: "proportional", scale: 1 }),
        makeViewport({
          totalLines,
          lineHeight,
          viewportHeight,
          scrollHeight,
          scrollTop: maxScrollTop / 2,
        }),
      );
      expect(propMidStrips).toHaveLength(300);
      expect(propMidStrips[0].lineNumber).toBe(49_851);
      expect(propMidStrips[299].lineNumber).toBe(50_150);
      expect(spy).toHaveBeenCalledTimes(300);

      // 2) Fill and Fit modes downsample 100k lines into 300 strips and preserve decorations in buckets
      for (const size of ["fill", "fit"] as const) {
        spy.mockClear();
        const strips = minimap.computeLineStrips(
          model,
          makeOptions({ size, scale: 1 }),
          makeViewport({
            totalLines,
            lineHeight,
            viewportHeight,
            scrollHeight,
            scrollTop: 0,
          }),
          [
            makeDecoration("err", 50_010, 50_010, {
              minimap: { color: "#e51400" },
            }),
          ],
        );

        expect(strips).toHaveLength(300);
        expect(spy).toHaveBeenCalledTimes(300);
        expect(strips[0].lineNumber).toBe(1);
        expect(strips[0].y).toBe(0);
        expect(strips[299].lineNumber).toBe(100_000);
        expect(strips[299].y).toBe(598);

        // Strictly increasing line numbers and y coordinates
        for (let i = 1; i < strips.length; i++) {
          expect(strips[i].lineNumber).toBeGreaterThan(
            strips[i - 1].lineNumber,
          );
          expect(strips[i].y).toBeGreaterThan(strips[i - 1].y);
        }

        // Decoration on line 50,010 is preserved in its covering bucket
        const decoratedStrips = strips.filter((s) =>
          s.decorationColors.includes("#e51400"),
        );
        expect(decoratedStrips.length).toBeGreaterThanOrEqual(1);
      }

      model.dispose();
    });
  });

  describe("computeOverviewRulerMarkers", () => {
    it("returns empty array for zero/invalid height, zero/invalid lines, or no eligible decorations", () => {
      const dec = makeDecoration("d1", 1, 1, {
        overviewRuler: { color: "#ff0000", position: OverviewRulerLane.Right },
      });

      expect(minimap.computeOverviewRulerMarkers(0, 500, [dec])).toEqual([]);
      expect(minimap.computeOverviewRulerMarkers(-5, 500, [dec])).toEqual([]);
      expect(
        minimap.computeOverviewRulerMarkers(Number.NaN, 500, [dec]),
      ).toEqual([]);
      expect(minimap.computeOverviewRulerMarkers(100, 0, [dec])).toEqual([]);
      expect(minimap.computeOverviewRulerMarkers(100, -10, [dec])).toEqual([]);
      expect(
        minimap.computeOverviewRulerMarkers(100, Number.NaN, [dec]),
      ).toEqual([]);
      expect(minimap.computeOverviewRulerMarkers(100, 500, [])).toEqual([]);

      const ineligible: IModelDecoration[] = [
        makeDecoration("no-ruler", 1, 2, { className: "plain" }),
        makeDecoration("empty-color", 3, 4, {
          overviewRuler: { color: "", position: OverviewRulerLane.Left },
        }),
      ];
      expect(minimap.computeOverviewRulerMarkers(100, 500, ineligible)).toEqual(
        [],
      );
    });

    it("supports Left, Center, Right, and Full lanes with light and dark colors", () => {
      const decorations: IModelDecoration[] = [
        makeDecoration("left", 10, 10, {
          overviewRuler: {
            color: "#111111",
            darkColor: "#eeeeee",
            position: OverviewRulerLane.Left,
          },
        }),
        makeDecoration("center", 30, 30, {
          overviewRuler: {
            color: "#222222",
            position: OverviewRulerLane.Center,
          },
        }),
        makeDecoration("right", 50, 50, {
          overviewRuler: {
            color: "#333333",
            darkColor: "#cccccc",
            position: OverviewRulerLane.Right,
          },
        }),
        makeDecoration("full", 80, 80, {
          overviewRuler: {
            color: "#444444",
            darkColor: "",
            position: OverviewRulerLane.Full,
          },
        }),
      ];

      const lightMarkers = minimap.computeOverviewRulerMarkers(
        100,
        500,
        decorations,
        false,
      );
      expect(lightMarkers).toEqual([
        {
          y: 45,
          height: 5,
          color: "#111111",
          lane: OverviewRulerLane.Left,
          startLineNumber: 10,
          endLineNumber: 10,
        },
        {
          y: 145,
          height: 5,
          color: "#222222",
          lane: OverviewRulerLane.Center,
          startLineNumber: 30,
          endLineNumber: 30,
        },
        {
          y: 245,
          height: 5,
          color: "#333333",
          lane: OverviewRulerLane.Right,
          startLineNumber: 50,
          endLineNumber: 50,
        },
        {
          y: 395,
          height: 5,
          color: "#444444",
          lane: OverviewRulerLane.Full,
          startLineNumber: 80,
          endLineNumber: 80,
        },
      ]);

      const darkMarkers = minimap.computeOverviewRulerMarkers(
        100,
        500,
        decorations,
        true,
      );
      expect(darkMarkers.map((m) => m.color)).toEqual([
        "#eeeeee",
        "#222222",
        "#cccccc",
        "#444444",
      ]);
    });

    it("enforces 2px minimum marker height, clamps bottom ticks, and scales multi-line ranges", () => {
      const decorations: IModelDecoration[] = [
        makeDecoration("first", 1, 1, {
          overviewRuler: {
            color: "#ff0000",
            position: OverviewRulerLane.Right,
          },
        }),
        makeDecoration("multi", 20_000, 40_000, {
          overviewRuler: {
            color: "#00aa00",
            position: OverviewRulerLane.Left,
          },
        }),
        makeDecoration("last", 100_000, 100_000, {
          overviewRuler: {
            color: "#0000ff",
            position: OverviewRulerLane.Center,
          },
        }),
      ];

      const markers = minimap.computeOverviewRulerMarkers(
        100_000,
        500,
        decorations,
      );
      expect(markers).toHaveLength(3);

      // First line: clamped to minimum 2px height at y=0
      expect(markers[0].y).toBe(0);
      expect(markers[0].height).toBe(2);

      // Multi-line range 20000..40000 (20001 lines of 100000 in 500px -> ~100.005px)
      expect(markers[1].startLineNumber).toBe(20_000);
      expect(markers[1].endLineNumber).toBe(40_000);
      expect(markers[1].y).toBeCloseTo(19_999 * 0.005, 4);
      expect(markers[1].height).toBeCloseTo(20_001 * 0.005, 4);

      // Last line: clamped so y + height === rulerHeight (498 + 2 = 500)
      expect(markers[2].y).toBe(498);
      expect(markers[2].height).toBe(2);
      expect(markers[2].y + markers[2].height).toBe(500);

      // Tiny rulerHeight < 2 clamps marker height to rulerHeight
      const tiny = minimap.computeOverviewRulerMarkers(100, 1, [
        decorations[0],
      ]);
      expect(tiny[0].y).toBe(0);
      expect(tiny[0].height).toBe(1);
    });

    it("merges overlapping ticks in the same lane and color while keeping distinct lanes or colors separate", () => {
      const decorations: IModelDecoration[] = [
        // Overlapping in Right + #f14c4c (lines 10 and 11 on 10k-line file -> both ~0.45..2.50)
        makeDecoration("err2", 11, 11, {
          overviewRuler: {
            color: "#f14c4c",
            position: OverviewRulerLane.Right,
          },
        }),
        makeDecoration("err1", 10, 10, {
          overviewRuler: {
            color: "#f14c4c",
            position: OverviewRulerLane.Right,
          },
        }),
        // Same position and lane, different color -> must NOT merge
        makeDecoration("warn", 10, 10, {
          overviewRuler: {
            color: "#cca700",
            position: OverviewRulerLane.Right,
          },
        }),
        // Same position and color, different lane -> must NOT merge
        makeDecoration("left-err", 10, 10, {
          overviewRuler: {
            color: "#f14c4c",
            position: OverviewRulerLane.Left,
          },
        }),
        // Same lane and color, far away -> must NOT merge
        makeDecoration("err-far", 9_000, 9_000, {
          overviewRuler: {
            color: "#f14c4c",
            position: OverviewRulerLane.Right,
          },
        }),
      ];

      const markers = minimap.computeOverviewRulerMarkers(
        10_000,
        500,
        decorations,
      );
      expect(markers).toHaveLength(4);

      const mergedRightErrors = markers.filter(
        (m) => m.lane === OverviewRulerLane.Right && m.color === "#f14c4c",
      );
      expect(mergedRightErrors).toHaveLength(2);
      expect(mergedRightErrors[0].startLineNumber).toBe(10);
      expect(mergedRightErrors[0].endLineNumber).toBe(11);
      expect(mergedRightErrors[0].y).toBeCloseTo(9 * 0.05, 6);
      expect(mergedRightErrors[0].height).toBeCloseTo(2.05, 6);
      expect(mergedRightErrors[1].startLineNumber).toBe(9_000);
      expect(mergedRightErrors[1].endLineNumber).toBe(9_000);
    });

    it("deterministically orders markers sharing identical y and lane", () => {
      const decorations: IModelDecoration[] = [
        makeDecoration("b", 1, 1, {
          overviewRuler: { color: "#bbbbbb", position: OverviewRulerLane.Left },
        }),
        makeDecoration("a", 1, 1, {
          overviewRuler: { color: "#aaaaaa", position: OverviewRulerLane.Left },
        }),
        makeDecoration("c", 1, 2, {
          overviewRuler: { color: "#cccccc", position: OverviewRulerLane.Left },
        }),
        makeDecoration("a-dup", 1, 1, {
          overviewRuler: { color: "#aaaaaa", position: OverviewRulerLane.Left },
        }),
      ];

      const markers = minimap.computeOverviewRulerMarkers(
        100,
        500,
        decorations,
      );
      // Duplicate #aaaaaa on line 1..1 merges into a single marker
      expect(markers).toHaveLength(3);
      expect(markers.map((m) => m.color)).toEqual([
        "#aaaaaa",
        "#bbbbbb",
        "#cccccc",
      ]);

      // Bottom-clamped markers sharing y=498 tie-break by startLineNumber
      const bottomClamped = minimap.computeOverviewRulerMarkers(100_000, 500, [
        makeDecoration("late-red", 100_000, 100_000, {
          overviewRuler: {
            color: "#ff0000",
            position: OverviewRulerLane.Right,
          },
        }),
        makeDecoration("early-red", 99_990, 99_990, {
          overviewRuler: {
            color: "#ff0000",
            position: OverviewRulerLane.Right,
          },
        }),
        makeDecoration("late-blue", 99_995, 99_995, {
          overviewRuler: {
            color: "#0000ff",
            position: OverviewRulerLane.Right,
          },
        }),
      ]);
      expect(bottomClamped).toHaveLength(2);
      expect(bottomClamped[0].color).toBe("#ff0000");
      expect(bottomClamped[0].startLineNumber).toBe(99_990);
      expect(bottomClamped[0].endLineNumber).toBe(100_000);
      expect(bottomClamped[1].color).toBe("#0000ff");
      expect(bottomClamped[1].startLineNumber).toBe(99_995);
    });
  });
});
