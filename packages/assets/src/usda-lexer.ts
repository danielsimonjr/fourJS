/** Every USDA token that is not a quoted, bracketed or block-comment form. */
const plain =
  /\s+|#[^\n]*|\/\/[^\n]*|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?:|[{}()[\]=,;]|[^\s{}()[\]=,;#"'@<>]+/giy;

const BACKSLASH = 92;
const DOUBLE = 34;
const SINGLE = 39;
const AT = 64;
const LESS = 60;
const SLASH = 47;
const STAR = 42;

/**
 * Finds where USDA tokens end.
 *
 * Strings, asset paths, prim paths and block comments are found by a forward
 * scan, so that a token of any length costs no stack, and a form that has no
 * terminator in the rest of the text is searched for only once.
 */
export class UsdaLexer {
  readonly #text: string;
  readonly #plain = new RegExp(plain.source, plain.flags);
  #noCommentEnd = false;
  #noTripleDouble = false;
  #noTripleSingle = false;
  #noTripleAt = false;

  constructor(text: string) {
    this.#text = text;
  }

  /** Index after the token that starts at `start`, or -1 when none does. */
  end(start: number): number {
    const text = this.#text;
    const len = text.length;
    const code = text.charCodeAt(start);

    // Fast path for ASCII whitespace.
    if (
      code === 32 ||
      code === 9 ||
      code === 10 ||
      code === 13 ||
      code === 12 ||
      code === 11
    ) {
      let at = start + 1;
      while (at < len) {
        const c = text.charCodeAt(at);
        if (
          c === 32 ||
          c === 9 ||
          c === 10 ||
          c === 13 ||
          c === 12 ||
          c === 11
        ) {
          at++;
        } else if (c >= 128) {
          this.#plain.lastIndex = start;
          return this.#plain.test(text) ? this.#plain.lastIndex : -1;
        } else {
          break;
        }
      }
      return at;
    }

    // Fast path for single-character delimiters: { } ( ) [ ] = , ;
    if (
      code === 44 ||
      code === 40 ||
      code === 41 ||
      code === 91 ||
      code === 93 ||
      code === 123 ||
      code === 125 ||
      code === 61 ||
      code === 59
    ) {
      return start + 1;
    }

    if (code === DOUBLE || code === SINGLE) return this.#quoted(start, code);
    if (code === AT) return this.#asset(start);
    if (code === LESS) {
      const close = text.indexOf(">", start + 1);
      return close < 0 ? -1 : close + 1;
    }
    if (code === 35) {
      // '#' line comment
      const nl = text.indexOf("\n", start + 1);
      return nl < 0 ? len : nl;
    }
    if (code === SLASH) {
      const next = text.charCodeAt(start + 1);
      if (next === SLASH) {
        const nl = text.indexOf("\n", start + 2);
        return nl < 0 ? len : nl;
      }
      if (next === STAR && !this.#noCommentEnd) {
        const close = text.indexOf("*/", start + 2);
        if (close >= 0) return close + 2;
        this.#noCommentEnd = true;
      }
    }

    // Fast path for plain ASCII numbers and identifiers (no ':' splitting ambiguity, no non-ASCII).
    if (code > 32 && code < 127 && code !== 62) {
      let at = start;
      let sawColon = false;
      while (at < len) {
        const c = text.charCodeAt(at);
        if (
          c === 32 ||
          (c >= 9 && c <= 13) ||
          c === 44 ||
          c === 40 ||
          c === 41 ||
          c === 91 ||
          c === 93 ||
          c === 123 ||
          c === 125 ||
          c === 61 ||
          c === 59 ||
          c === 35 ||
          c === 34 ||
          c === 39 ||
          c === 64 ||
          c === 60 ||
          c === 62
        ) {
          break;
        }
        if (c >= 127) {
          this.#plain.lastIndex = start;
          return this.#plain.test(text) ? this.#plain.lastIndex : -1;
        }
        if (c === 58) sawColon = true;
        at++;
      }
      if (!sawColon && at > start) return at;
    }

    this.#plain.lastIndex = start;
    return this.#plain.test(text) ? this.#plain.lastIndex : -1;
  }

  #quoted(start: number, quote: number): number {
    const text = this.#text;
    if (
      text.charCodeAt(start + 1) === quote &&
      text.charCodeAt(start + 2) === quote
    ) {
      // Every later triple-quoted string starts after a quote, where a scan
      // that found no terminator has already looked.
      const dead =
        quote === DOUBLE ? this.#noTripleDouble : this.#noTripleSingle;
      if (!dead) {
        const end = this.#tripleQuoted(start, quote);
        if (end >= 0) return end;
        if (quote === DOUBLE) this.#noTripleDouble = true;
        else this.#noTripleSingle = true;
      }
    }
    for (let at = start + 1; at < text.length; at++) {
      const code = text.charCodeAt(at);
      if (code === quote) return at + 1;
      if (code === BACKSLASH) at++;
    }
    return -1;
  }

  #tripleQuoted(start: number, quote: number): number {
    const text = this.#text;
    for (let at = start + 3; at < text.length; at++) {
      const code = text.charCodeAt(at);
      if (code === BACKSLASH) {
        if (++at >= text.length) return -1;
      } else if (
        code === quote &&
        text.charCodeAt(at + 1) === quote &&
        text.charCodeAt(at + 2) === quote
      )
        return at + 3;
    }
    return -1;
  }

  #asset(start: number): number {
    const text = this.#text;
    if (
      text.charCodeAt(start + 1) === AT &&
      text.charCodeAt(start + 2) === AT &&
      !this.#noTripleAt
    ) {
      if (text.indexOf("@@@", start + 3) < 0) this.#noTripleAt = true;
      else {
        // An escaped terminator closes the path only when no later one does.
        let escaped = -1;
        for (let at = start + 3; at < text.length; at++) {
          const code = text.charCodeAt(at);
          if (code === BACKSLASH && text.startsWith("@@@", at + 1)) {
            at += 3;
            escaped = at + 1;
          } else if (code === AT && text.startsWith("@@@", at)) return at + 3;
        }
        if (escaped >= 0) return escaped;
      }
    }
    const close = text.indexOf("@", start + 1);
    return close < 0 ? -1 : close + 1;
  }
}
