import type { TextLayoutOptions } from "@fourjs/text";
/**
 * `Label` (§73) — a widget whose intrinsic size is its text (§74, §56).
 *
 * ```ts
 * const atlas = buildGlyphAtlas();                        // @fourjs/text
 * const title = new Label({ text: "Motor 42", atlas, size: 18 });
 * title.measure();
 * title.measuredWidth;   // the text's width in layout units
 * ```
 *
 * ## Text is measured here and drawn by the skin
 *
 * `@fourjs/text` **is** a dependency of `@fourjs/ui` (plan §3.1), so there is no
 * excuse for a fake here: a label really lays its string out, with
 * `layoutText`, against a real {@link GlyphAtlas}, and reports the result as its
 * intrinsic size — §74's "intrinsic text/image size", satisfied by arithmetic
 * rather than by a promise.
 *
 * What it cannot do is *draw* it. `@fourjs/text` "produces data, never nodes" for
 * the same dependency-matrix reason `@fourjs/ui` does; turning a quad into a
 * textured sprite needs `render` and `materials`, which neither package may
 * import. So {@link Label.textLayout} is public, and a {@link WidgetSkin} turns
 * its quads into whatever the application draws with — exactly the composition
 * `examples/first-2d-scene` performs by hand today.
 *
 * ```ts
 * const skin: WidgetSkin = {
 *   onLayout(widget) {
 *     const label = widget as Label;
 *     const layout = label.textLayout;              // null when there is nothing to draw
 *     if (layout === null) return;
 *     placeGlyphs(layout.quads, 0, -label.textBaselineTop);   // origin = label's top-left
 *   },
 * };
 * ```
 *
 * ## Units
 *
 * {@link Label.size} is `layoutText`'s `size`: **layout units per line**, i.e.
 * the baseline-to-baseline distance, not an em size — see `text-layout.ts` for
 * why that distinction matters. Since layout units are the same units the rest
 * of the box model uses, a label of `n` lines is exactly `n · size` tall and
 * stacks against fixed-size widgets without a conversion.
 *
 * ## Caching
 *
 * The layout is computed lazily and cached until the string, atlas, size,
 * wrapping, alignment or spacing changes. A measure pass
 * over an unchanged label therefore costs one cache read, and mutating text
 * outside a layout pass costs nothing until the next one.
 *
 * ## What a label is not
 *
 * A leaf: it has no layout modes of its own (`Panel` is the container). It
 * wraps when {@link Label.wrapWidth} is set — `layoutText`'s UAX #14-lite
 * measure — and otherwise breaks only on `\n`. Alignment is still a
 * `layoutText` option on `Text`, not here.
 */

import type { Vector2 } from "@fourjs/math";
import {
  layoutPlainText,
  type GlyphAtlas,
  type TextLayout,
} from "@fourjs/text";

import {
  UIWidget,
  registerTrackedLayoutPrototype,
  type UIWidgetOptions,
} from "./widget.js";

/** Construction options for a {@link Label}. */
export interface LabelOptions
  extends
    UIWidgetOptions,
    Pick<
      TextLayoutOptions,
      | "shaper"
      | "fontId"
      | "script"
      | "language"
      | "direction"
      | "features"
      | "wordSpacing"
      | "verticalAlign"
      | "wrapWidth"
    > {
  /** {@link Label.text}. Default `""`. */
  text?: string;
  /** {@link Label.atlas}. Default `null`. */
  atlas?: GlyphAtlas;
  /** {@link Label.size}. Default `1`. */
  size?: number;
  /** {@link Label.letterSpacing}. Default `0`. */
  letterSpacing?: number;
}

/** Validates a layout size (§85), mirroring `layoutText`'s own guard. */
function requirePositive(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(
      `Label: ${name} must be a finite positive number of layout units; ` +
        `got ${String(value)} (§85).`,
    );
  }
  return value;
}

/** Validates a finite number (§85). */
function requireFinite(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `Label: ${name} must be finite; got ${String(value)} (§85).`,
    );
  }
  return value;
}

interface AsciiAdvanceCache {
  readonly size: number;
  readonly fallback: GlyphAtlas["fallback"];
  readonly advances: Float64Array;
}

const asciiAdvanceCache = new WeakMap<GlyphAtlas, AsciiAdvanceCache>();

function asciiAdvancesFor(atlas: GlyphAtlas): Float64Array {
  const cached = asciiAdvanceCache.get(atlas);
  if (
    cached !== undefined &&
    cached.size === atlas.glyphs.size &&
    cached.fallback === atlas.fallback
  ) {
    return cached.advances;
  }
  const advances = new Float64Array(128);
  const glyphs = atlas.glyphs;
  const fallbackAdvance = atlas.fallback.advance;
  for (let cp = 0; cp < 128; cp += 1) {
    const entry = glyphs.get(String.fromCharCode(cp));
    advances[cp] = entry !== undefined ? entry.advance : fallbackAdvance;
  }
  asciiAdvanceCache.set(atlas, {
    size: glyphs.size,
    fallback: atlas.fallback,
    advances,
  });
  return advances;
}

function isWordSpace(cp: number): boolean {
  return (
    cp === 0x20 ||
    cp === 0x09 ||
    cp === 0xa0 ||
    cp === 0x202f ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) ||
    cp === 0x205f ||
    cp === 0x3000
  );
}

/**
 * Computes `(width, height)` bit-identically to `@fourjs/text`'s
 * `layoutPlainUnwrapped` without allocating or freezing `TextQuad` objects.
 */
function measurePlainUnwrapped(
  text: string,
  atlas: GlyphAtlas,
  size: number,
  spacing: number,
  wordSpacing: number,
  out: Vector2,
): void {
  const len = text.length;
  if (len === 0) {
    out.set(0, 0);
    return;
  }
  const scale = size / atlas.lineHeight;
  const hasWordSpacing = wordSpacing !== 0;
  const ascii = asciiAdvancesFor(atlas);
  const glyphsMap = atlas.glyphs;
  const fallbackAdvance = atlas.fallback.advance;

  let pen = 0;
  let maxWidth = 0;
  let lineCount = 0;
  let hasGlyphOnLine = false;

  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 10) {
      if (pen > maxWidth) maxWidth = pen;
      lineCount += 1;
      pen = 0;
      hasGlyphOnLine = false;
      continue;
    }
    if (code === 13) {
      continue;
    }

    let advanceRaw: number;
    let cp = code;
    if (code < 128) {
      advanceRaw = ascii[code];
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        const entry = glyphsMap.get(text.slice(i, i + 2));
        advanceRaw = entry !== undefined ? entry.advance : fallbackAdvance;
        i += 1;
      } else {
        const entry = glyphsMap.get(text[i]);
        advanceRaw = entry !== undefined ? entry.advance : fallbackAdvance;
      }
    } else {
      const entry = glyphsMap.get(text[i]);
      advanceRaw = entry !== undefined ? entry.advance : fallbackAdvance;
    }

    if (hasGlyphOnLine) {
      pen += spacing;
    }
    hasGlyphOnLine = true;

    let advance = advanceRaw * scale;
    if (hasWordSpacing && isWordSpace(cp)) {
      advance = wordSpacing + advance;
    }
    pen += advance;
  }

  if (pen > maxWidth) maxWidth = pen;
  lineCount += 1;
  out.set(maxWidth, lineCount * size);
}

/**
 * A text widget (§73). Its intrinsic size is the size of its text (§74, §56).
 * The label measures the text with a glyph atlas and an optional shaping
 * engine. The skin draws the text.
 */
export class Label extends UIWidget {
  #shaping: Pick<
    TextLayoutOptions,
    | "shaper"
    | "fontId"
    | "script"
    | "language"
    | "direction"
    | "features"
    | "wordSpacing"
    | "verticalAlign"
    | "wrapWidth"
  >;
  #text = "";
  #atlas: GlyphAtlas | null = null;
  #size = 1;
  #letterSpacing = 0;

  /** Cached {@link Label.textLayout}; `undefined` means "not computed yet". */
  #layout: TextLayout | null | undefined = undefined;

  constructor(options: LabelOptions = {}) {
    super(options);
    this.#shaping = {
      shaper: options.shaper,
      fontId: options.fontId,
      script: options.script,
      language: options.language,
      direction: options.direction,
      features: options.features && Object.freeze({ ...options.features }),
      wrapWidth: options.wrapWidth,
    };
    if (options.wordSpacing !== undefined)
      this.wordSpacing = options.wordSpacing;
    if (options.verticalAlign !== undefined)
      this.verticalAlign = options.verticalAlign;
    if (options.shaper && !options.fontId)
      throw new RangeError("fontId is required with a shaper");
    // Text is inert data — a label is not a pointer target unless the
    // application says so (a label inside a button must not steal the hit).
    if (options.interactive === undefined) this.interactive = false;
    if (options.text !== undefined) this.text = options.text;
    if (options.atlas !== undefined) this.atlas = options.atlas;
    if (options.size !== undefined) this.size = options.size;
    if (options.letterSpacing !== undefined) {
      this.letterSpacing = options.letterSpacing;
    }
  }

  /** The string this label shows. `\n` starts a new line; nothing else wraps. */
  get text(): string {
    return this.#text;
  }

  set text(value: string) {
    if (value === this.#text) return;
    this.#text = value;
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /**
   * The glyph atlas the text is measured against (`@fourjs/text`), or `null`.
   *
   * A label with no atlas measures `0 × 0` and has no {@link Label.textLayout}:
   * a font is data the application loads, and inventing one here would be a
   * measurement nobody asked for. `buildGlyphAtlas()` produces the built-in
   * face in one call.
   */
  get atlas(): GlyphAtlas | null {
    return this.#atlas;
  }

  set atlas(value: GlyphAtlas | null) {
    if (value === this.#atlas) return;
    this.#atlas = value;
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /** Layout units per line — `layoutText`'s `size`. Must be finite and positive. */
  get size(): number {
    return this.#size;
  }

  set size(value: number) {
    const next = requirePositive("size", value);
    if (next === this.#size) return;
    this.#size = next;
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /** Extra layout units **between** adjacent glyphs. May be negative. */
  get letterSpacing(): number {
    return this.#letterSpacing;
  }

  set letterSpacing(value: number) {
    const next = requireFinite("letterSpacing", value);
    if (next === this.#letterSpacing) return;
    this.#letterSpacing = next;
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /** Extra spacing per word separator in layout units. */
  get wordSpacing(): number {
    return this.#shaping.wordSpacing ?? 0;
  }

  set wordSpacing(value: number) {
    if (!Number.isFinite(value))
      throw new RangeError("wordSpacing must be finite");
    if (value === this.wordSpacing) return;
    this.#shaping.wordSpacing = value;
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /** The vertical anchor of the text block at y = 0. */
  get verticalAlign(): NonNullable<TextLayoutOptions["verticalAlign"]> {
    return this.#shaping.verticalAlign ?? "baseline";
  }

  set verticalAlign(value: NonNullable<TextLayoutOptions["verticalAlign"]>) {
    if (!["baseline", "top", "center", "bottom"].includes(value))
      throw new RangeError("Invalid verticalAlign");
    if (value === this.verticalAlign) return;
    this.#shaping.verticalAlign = value;
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /**
   * Maximum line width in layout units, or `undefined` for `\n`-only breaks.
   * Independent of {@link UIWidget.maxWidth}, which is the box-model clamp.
   */
  get wrapWidth(): number | undefined {
    return this.#shaping.wrapWidth;
  }

  set wrapWidth(value: number | undefined) {
    if (value === this.#shaping.wrapWidth) return;
    this.#shaping = { ...this.#shaping, wrapWidth: value };
    this.#layout = undefined;
    this.markUiDirty(true);
  }

  /**
   * The laid-out text (§56) — Y-up quads with the selected vertical anchor — or `null`
   * when there is nothing to lay out (no atlas, or an empty string).
   *
   * Computed on first read and cached until a layout input changes. The
   * returned object is `layoutText`'s own frozen result; it is never mutated.
   */
  get textLayout(): TextLayout | null {
    if (this.#layout === undefined) {
      const atlas = this.#atlas;
      this.#layout =
        atlas === null || this.#text === ""
          ? null
          : layoutPlainText(this.#text, atlas, {
              size: this.#size,
              letterSpacing: this.#letterSpacing,
              ...this.#shaping,
            });
    }
    return this.#layout;
  }

  /**
   * Distance **down** from this label's top edge to the first line's baseline,
   * in layout units — `ascent · size / lineHeight`, and `0` without an atlas.
   *
   * For the default baseline anchor, draw at `(0, −textBaselineTop)` in the
   * label's local space. With top, center or bottom anchoring, instead place
   * the origin at the corresponding edge or midpoint of the content box.
   */
  get textBaselineTop(): number {
    const atlas = this.#atlas;
    if (atlas === null) return 0;
    return (atlas.ascent * this.#size) / atlas.lineHeight;
  }

  /** The text's own extent (§74 intrinsic size); `(0, 0)` when there is none. */
  override measureIntrinsic(out: Vector2): void {
    const cached = this.#layout;
    if (cached !== undefined) {
      if (cached === null) {
        out.set(0, 0);
      } else {
        out.set(cached.width, cached.height);
      }
      return;
    }
    const atlas = this.#atlas;
    if (atlas === null || this.#text === "") {
      out.set(0, 0);
      return;
    }
    if (
      this.#shaping.shaper === undefined &&
      this.#shaping.wrapWidth === undefined
    ) {
      measurePlainUnwrapped(
        this.#text,
        atlas,
        this.#size,
        this.#letterSpacing,
        this.#shaping.wordSpacing ?? 0,
        out,
      );
      return;
    }
    const layout = this.textLayout;
    if (layout === null) {
      out.set(0, 0);
      return;
    }
    out.set(layout.width, layout.height);
  }
}

registerTrackedLayoutPrototype(Label.prototype);
