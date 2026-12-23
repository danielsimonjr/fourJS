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
    const code = text.charCodeAt(start);
    if (code === DOUBLE || code === SINGLE) return this.#quoted(start, code);
    if (code === AT) return this.#asset(start);
    if (code === LESS) {
      const close = text.indexOf(">", start + 1);
      return close < 0 ? -1 : close + 1;
    }
    if (
      code === SLASH &&
      text.charCodeAt(start + 1) === STAR &&
      !this.#noCommentEnd
    ) {
      const close = text.indexOf("*/", start + 2);
      if (close >= 0) return close + 2;
      this.#noCommentEnd = true;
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
