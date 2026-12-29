/**
 * Keyboard, keybinding, context-key, command bus, action registry, and command
 * palette subsystem for the `@fourjs/ui` code editor.
 *
 * The keybinding encoding, two-step chord dispatch, `when`-clause context-key
 * expression grammar, and command/action registry design are inspired by the
 * MIT-licensed Monaco Editor / VS Code architecture, implemented natively in
 * deterministic fourJS TypeScript with direct structural compatibility with
 * `@fourjs/input` {@link KeyModifiers} and `SceneKeyEvent`.
 */

import { FourError } from "@fourjs/core";
import type { KeyModifiers } from "@fourjs/input";

import { EventSignal, type EditorDisposable, type IEvent } from "./types.js";

/**
 * Keyboard key codes matching Monaco's `KeyCode` numeric values.
 *
 * All values occupy the lower 8 bits (`0..255`) so they combine without
 * collision with {@link KeyMod} modifier flags (`256..2048`).
 */
export enum KeyCode {
  /** Unrecognized or unmapped key. */
  Unknown = 0,
  /** Backspace key. */
  Backspace = 1,
  /** Tab key. */
  Tab = 2,
  /** Enter / Return key. */
  Enter = 3,
  /** Shift modifier key. */
  Shift = 4,
  /** Control modifier key. */
  Ctrl = 5,
  /** Alt / Option modifier key. */
  Alt = 6,
  /** Pause / Break key. */
  PauseBreak = 7,
  /** Caps Lock key. */
  CapsLock = 8,
  /** Escape key. */
  Escape = 9,
  /** Spacebar key. */
  Space = 10,
  /** Page Up key. */
  PageUp = 11,
  /** Page Down key. */
  PageDown = 12,
  /** End key. */
  End = 13,
  /** Home key. */
  Home = 14,
  /** Left arrow key. */
  LeftArrow = 15,
  /** Up arrow key. */
  UpArrow = 16,
  /** Right arrow key. */
  RightArrow = 17,
  /** Down arrow key. */
  DownArrow = 18,
  /** Insert key. */
  Insert = 19,
  /** Delete key. */
  Delete = 20,
  /** Digit `0` key. */
  Digit0 = 21,
  /** Digit `1` key. */
  Digit1 = 22,
  /** Digit `2` key. */
  Digit2 = 23,
  /** Digit `3` key. */
  Digit3 = 24,
  /** Digit `4` key. */
  Digit4 = 25,
  /** Digit `5` key. */
  Digit5 = 26,
  /** Digit `6` key. */
  Digit6 = 27,
  /** Digit `7` key. */
  Digit7 = 28,
  /** Digit `8` key. */
  Digit8 = 29,
  /** Digit `9` key. */
  Digit9 = 30,
  /** Letter `A` key. */
  KeyA = 31,
  /** Letter `B` key. */
  KeyB = 32,
  /** Letter `C` key. */
  KeyC = 33,
  /** Letter `D` key. */
  KeyD = 34,
  /** Letter `E` key. */
  KeyE = 35,
  /** Letter `F` key. */
  KeyF = 36,
  /** Letter `G` key. */
  KeyG = 37,
  /** Letter `H` key. */
  KeyH = 38,
  /** Letter `I` key. */
  KeyI = 39,
  /** Letter `J` key. */
  KeyJ = 40,
  /** Letter `K` key. */
  KeyK = 41,
  /** Letter `L` key. */
  KeyL = 42,
  /** Letter `M` key. */
  KeyM = 43,
  /** Letter `N` key. */
  KeyN = 44,
  /** Letter `O` key. */
  KeyO = 45,
  /** Letter `P` key. */
  KeyP = 46,
  /** Letter `Q` key. */
  KeyQ = 47,
  /** Letter `R` key. */
  KeyR = 48,
  /** Letter `S` key. */
  KeyS = 49,
  /** Letter `T` key. */
  KeyT = 50,
  /** Letter `U` key. */
  KeyU = 51,
  /** Letter `V` key. */
  KeyV = 52,
  /** Letter `W` key. */
  KeyW = 53,
  /** Letter `X` key. */
  KeyX = 54,
  /** Letter `Y` key. */
  KeyY = 55,
  /** Letter `Z` key. */
  KeyZ = 56,
  /** Meta / Command / Windows modifier key. */
  Meta = 57,
  /** Context menu key. */
  ContextMenu = 58,
  /** Function key `F1`. */
  F1 = 59,
  /** Function key `F2`. */
  F2 = 60,
  /** Function key `F3`. */
  F3 = 61,
  /** Function key `F4`. */
  F4 = 62,
  /** Function key `F5`. */
  F5 = 63,
  /** Function key `F6`. */
  F6 = 64,
  /** Function key `F7`. */
  F7 = 65,
  /** Function key `F8`. */
  F8 = 66,
  /** Function key `F9`. */
  F9 = 67,
  /** Function key `F10`. */
  F10 = 68,
  /** Function key `F11`. */
  F11 = 69,
  /** Function key `F12`. */
  F12 = 70,
  /** Semicolon (`;`) key. */
  Semicolon = 80,
  /** Equal (`=`) key. */
  Equal = 81,
  /** Comma (`,`) key. */
  Comma = 82,
  /** Minus (`-`) key. */
  Minus = 83,
  /** Period (`.`) key. */
  Period = 84,
  /** Forward slash (`/`) key. */
  Slash = 85,
  /** Backquote / grave accent (`` ` ``) key. */
  Backquote = 86,
  /** Left bracket (`[`) key. */
  BracketLeft = 87,
  /** Backslash (`\`) key. */
  Backslash = 88,
  /** Right bracket (`]`) key. */
  BracketRight = 89,
  /** Quote (`'`) key. */
  Quote = 90,
}

/**
 * Platform-aware modifier bit flags and chord packing helper matching Monaco's
 * `KeyMod`.
 */
export const KeyMod = {
  /** Control on Windows/Linux, Command (Meta) on macOS. */
  CtrlCmd: 2048,
  /** Shift modifier flag. */
  Shift: 1024,
  /** Alt (Option on macOS) modifier flag. */
  Alt: 512,
  /** Meta/Windows key on Windows/Linux, Control key on macOS. */
  WinCtrl: 256,
  /**
   * Packs two 16-bit keybinding parts into a single positive integer chord
   * without 32-bit signed integer overflow.
   */
  chord(firstPart: number, secondPart: number): number {
    return (firstPart & 0xffff) + (secondPart & 0xffff) * 65536;
  },
} as const;

/**
 * Optional modifier flag bag accepted by {@link encodeKeybinding}.
 */
export interface KeybindingModifierFlags {
  /** Whether the Control key is held. */
  readonly ctrl?: boolean;
  /** Whether the Shift key is held. */
  readonly shift?: boolean;
  /** Whether the Alt / Option key is held. */
  readonly alt?: boolean;
  /** Whether the Meta / Command / Windows key is held. */
  readonly meta?: boolean;
}

/**
 * Unpacked first and second keystroke parts returned by {@link decodeKeybinding}.
 */
export interface DecodedKeybinding {
  /** First (or only) 16-bit keystroke part. */
  readonly firstPart: number;
  /** Second 16-bit keystroke part for a chord, or `0` for a single keystroke. */
  readonly secondPart: number;
}

const CODE_TO_KEY_CODE = new Map<string, KeyCode>([
  ["Backspace", KeyCode.Backspace],
  ["Tab", KeyCode.Tab],
  ["Enter", KeyCode.Enter],
  ["NumpadEnter", KeyCode.Enter],
  ["ShiftLeft", KeyCode.Shift],
  ["ShiftRight", KeyCode.Shift],
  ["ControlLeft", KeyCode.Ctrl],
  ["ControlRight", KeyCode.Ctrl],
  ["AltLeft", KeyCode.Alt],
  ["AltRight", KeyCode.Alt],
  ["Pause", KeyCode.PauseBreak],
  ["CapsLock", KeyCode.CapsLock],
  ["Escape", KeyCode.Escape],
  ["Space", KeyCode.Space],
  ["PageUp", KeyCode.PageUp],
  ["PageDown", KeyCode.PageDown],
  ["End", KeyCode.End],
  ["Home", KeyCode.Home],
  ["ArrowLeft", KeyCode.LeftArrow],
  ["ArrowUp", KeyCode.UpArrow],
  ["ArrowRight", KeyCode.RightArrow],
  ["ArrowDown", KeyCode.DownArrow],
  ["Insert", KeyCode.Insert],
  ["Delete", KeyCode.Delete],
  ["Digit0", KeyCode.Digit0],
  ["Digit1", KeyCode.Digit1],
  ["Digit2", KeyCode.Digit2],
  ["Digit3", KeyCode.Digit3],
  ["Digit4", KeyCode.Digit4],
  ["Digit5", KeyCode.Digit5],
  ["Digit6", KeyCode.Digit6],
  ["Digit7", KeyCode.Digit7],
  ["Digit8", KeyCode.Digit8],
  ["Digit9", KeyCode.Digit9],
  ["KeyA", KeyCode.KeyA],
  ["KeyB", KeyCode.KeyB],
  ["KeyC", KeyCode.KeyC],
  ["KeyD", KeyCode.KeyD],
  ["KeyE", KeyCode.KeyE],
  ["KeyF", KeyCode.KeyF],
  ["KeyG", KeyCode.KeyG],
  ["KeyH", KeyCode.KeyH],
  ["KeyI", KeyCode.KeyI],
  ["KeyJ", KeyCode.KeyJ],
  ["KeyK", KeyCode.KeyK],
  ["KeyL", KeyCode.KeyL],
  ["KeyM", KeyCode.KeyM],
  ["KeyN", KeyCode.KeyN],
  ["KeyO", KeyCode.KeyO],
  ["KeyP", KeyCode.KeyP],
  ["KeyQ", KeyCode.KeyQ],
  ["KeyR", KeyCode.KeyR],
  ["KeyS", KeyCode.KeyS],
  ["KeyT", KeyCode.KeyT],
  ["KeyU", KeyCode.KeyU],
  ["KeyV", KeyCode.KeyV],
  ["KeyW", KeyCode.KeyW],
  ["KeyX", KeyCode.KeyX],
  ["KeyY", KeyCode.KeyY],
  ["KeyZ", KeyCode.KeyZ],
  ["MetaLeft", KeyCode.Meta],
  ["MetaRight", KeyCode.Meta],
  ["OSLeft", KeyCode.Meta],
  ["OSRight", KeyCode.Meta],
  ["ContextMenu", KeyCode.ContextMenu],
  ["F1", KeyCode.F1],
  ["F2", KeyCode.F2],
  ["F3", KeyCode.F3],
  ["F4", KeyCode.F4],
  ["F5", KeyCode.F5],
  ["F6", KeyCode.F6],
  ["F7", KeyCode.F7],
  ["F8", KeyCode.F8],
  ["F9", KeyCode.F9],
  ["F10", KeyCode.F10],
  ["F11", KeyCode.F11],
  ["F12", KeyCode.F12],
  ["Semicolon", KeyCode.Semicolon],
  ["Equal", KeyCode.Equal],
  ["Comma", KeyCode.Comma],
  ["Minus", KeyCode.Minus],
  ["Period", KeyCode.Period],
  ["Slash", KeyCode.Slash],
  ["Backquote", KeyCode.Backquote],
  ["BracketLeft", KeyCode.BracketLeft],
  ["Backslash", KeyCode.Backslash],
  ["BracketRight", KeyCode.BracketRight],
  ["Quote", KeyCode.Quote],
]);

const KEY_TO_KEY_CODE = new Map<string, KeyCode>([
  ["backspace", KeyCode.Backspace],
  ["tab", KeyCode.Tab],
  ["enter", KeyCode.Enter],
  ["shift", KeyCode.Shift],
  ["control", KeyCode.Ctrl],
  ["ctrl", KeyCode.Ctrl],
  ["alt", KeyCode.Alt],
  ["altgraph", KeyCode.Alt],
  ["pause", KeyCode.PauseBreak],
  ["pausebreak", KeyCode.PauseBreak],
  ["capslock", KeyCode.CapsLock],
  ["escape", KeyCode.Escape],
  ["esc", KeyCode.Escape],
  [" ", KeyCode.Space],
  ["space", KeyCode.Space],
  ["spacebar", KeyCode.Space],
  ["pageup", KeyCode.PageUp],
  ["pagedown", KeyCode.PageDown],
  ["end", KeyCode.End],
  ["home", KeyCode.Home],
  ["arrowleft", KeyCode.LeftArrow],
  ["left", KeyCode.LeftArrow],
  ["arrowup", KeyCode.UpArrow],
  ["up", KeyCode.UpArrow],
  ["arrowright", KeyCode.RightArrow],
  ["right", KeyCode.RightArrow],
  ["arrowdown", KeyCode.DownArrow],
  ["down", KeyCode.DownArrow],
  ["insert", KeyCode.Insert],
  ["delete", KeyCode.Delete],
  ["del", KeyCode.Delete],
  ["0", KeyCode.Digit0],
  ["1", KeyCode.Digit1],
  ["2", KeyCode.Digit2],
  ["3", KeyCode.Digit3],
  ["4", KeyCode.Digit4],
  ["5", KeyCode.Digit5],
  ["6", KeyCode.Digit6],
  ["7", KeyCode.Digit7],
  ["8", KeyCode.Digit8],
  ["9", KeyCode.Digit9],
  ["a", KeyCode.KeyA],
  ["b", KeyCode.KeyB],
  ["c", KeyCode.KeyC],
  ["d", KeyCode.KeyD],
  ["e", KeyCode.KeyE],
  ["f", KeyCode.KeyF],
  ["g", KeyCode.KeyG],
  ["h", KeyCode.KeyH],
  ["i", KeyCode.KeyI],
  ["j", KeyCode.KeyJ],
  ["k", KeyCode.KeyK],
  ["l", KeyCode.KeyL],
  ["m", KeyCode.KeyM],
  ["n", KeyCode.KeyN],
  ["o", KeyCode.KeyO],
  ["p", KeyCode.KeyP],
  ["q", KeyCode.KeyQ],
  ["r", KeyCode.KeyR],
  ["s", KeyCode.KeyS],
  ["t", KeyCode.KeyT],
  ["u", KeyCode.KeyU],
  ["v", KeyCode.KeyV],
  ["w", KeyCode.KeyW],
  ["x", KeyCode.KeyX],
  ["y", KeyCode.KeyY],
  ["z", KeyCode.KeyZ],
  ["meta", KeyCode.Meta],
  ["os", KeyCode.Meta],
  ["command", KeyCode.Meta],
  ["cmd", KeyCode.Meta],
  ["contextmenu", KeyCode.ContextMenu],
  ["f1", KeyCode.F1],
  ["f2", KeyCode.F2],
  ["f3", KeyCode.F3],
  ["f4", KeyCode.F4],
  ["f5", KeyCode.F5],
  ["f6", KeyCode.F6],
  ["f7", KeyCode.F7],
  ["f8", KeyCode.F8],
  ["f9", KeyCode.F9],
  ["f10", KeyCode.F10],
  ["f11", KeyCode.F11],
  ["f12", KeyCode.F12],
  [";", KeyCode.Semicolon],
  [":", KeyCode.Semicolon],
  ["=", KeyCode.Equal],
  ["+", KeyCode.Equal],
  [",", KeyCode.Comma],
  ["<", KeyCode.Comma],
  ["-", KeyCode.Minus],
  ["_", KeyCode.Minus],
  [".", KeyCode.Period],
  [">", KeyCode.Period],
  ["/", KeyCode.Slash],
  ["?", KeyCode.Slash],
  ["`", KeyCode.Backquote],
  ["~", KeyCode.Backquote],
  ["[", KeyCode.BracketLeft],
  ["{", KeyCode.BracketLeft],
  ["\\", KeyCode.Backslash],
  ["|", KeyCode.Backslash],
  ["]", KeyCode.BracketRight],
  ["}", KeyCode.BracketRight],
  ["'", KeyCode.Quote],
  ['"', KeyCode.Quote],
]);

const KEY_CODE_LABELS = new Map<KeyCode, string>([
  [KeyCode.Backspace, "Backspace"],
  [KeyCode.Tab, "Tab"],
  [KeyCode.Enter, "Enter"],
  [KeyCode.Shift, "Shift"],
  [KeyCode.Ctrl, "Ctrl"],
  [KeyCode.Alt, "Alt"],
  [KeyCode.PauseBreak, "PauseBreak"],
  [KeyCode.CapsLock, "CapsLock"],
  [KeyCode.Escape, "Escape"],
  [KeyCode.Space, "Space"],
  [KeyCode.PageUp, "PageUp"],
  [KeyCode.PageDown, "PageDown"],
  [KeyCode.End, "End"],
  [KeyCode.Home, "Home"],
  [KeyCode.LeftArrow, "Left"],
  [KeyCode.UpArrow, "Up"],
  [KeyCode.RightArrow, "Right"],
  [KeyCode.DownArrow, "Down"],
  [KeyCode.Insert, "Insert"],
  [KeyCode.Delete, "Delete"],
  [KeyCode.Digit0, "0"],
  [KeyCode.Digit1, "1"],
  [KeyCode.Digit2, "2"],
  [KeyCode.Digit3, "3"],
  [KeyCode.Digit4, "4"],
  [KeyCode.Digit5, "5"],
  [KeyCode.Digit6, "6"],
  [KeyCode.Digit7, "7"],
  [KeyCode.Digit8, "8"],
  [KeyCode.Digit9, "9"],
  [KeyCode.KeyA, "A"],
  [KeyCode.KeyB, "B"],
  [KeyCode.KeyC, "C"],
  [KeyCode.KeyD, "D"],
  [KeyCode.KeyE, "E"],
  [KeyCode.KeyF, "F"],
  [KeyCode.KeyG, "G"],
  [KeyCode.KeyH, "H"],
  [KeyCode.KeyI, "I"],
  [KeyCode.KeyJ, "J"],
  [KeyCode.KeyK, "K"],
  [KeyCode.KeyL, "L"],
  [KeyCode.KeyM, "M"],
  [KeyCode.KeyN, "N"],
  [KeyCode.KeyO, "O"],
  [KeyCode.KeyP, "P"],
  [KeyCode.KeyQ, "Q"],
  [KeyCode.KeyR, "R"],
  [KeyCode.KeyS, "S"],
  [KeyCode.KeyT, "T"],
  [KeyCode.KeyU, "U"],
  [KeyCode.KeyV, "V"],
  [KeyCode.KeyW, "W"],
  [KeyCode.KeyX, "X"],
  [KeyCode.KeyY, "Y"],
  [KeyCode.KeyZ, "Z"],
  [KeyCode.ContextMenu, "ContextMenu"],
  [KeyCode.F1, "F1"],
  [KeyCode.F2, "F2"],
  [KeyCode.F3, "F3"],
  [KeyCode.F4, "F4"],
  [KeyCode.F5, "F5"],
  [KeyCode.F6, "F6"],
  [KeyCode.F7, "F7"],
  [KeyCode.F8, "F8"],
  [KeyCode.F9, "F9"],
  [KeyCode.F10, "F10"],
  [KeyCode.F11, "F11"],
  [KeyCode.F12, "F12"],
  [KeyCode.Semicolon, ";"],
  [KeyCode.Equal, "="],
  [KeyCode.Comma, ","],
  [KeyCode.Minus, "-"],
  [KeyCode.Period, "."],
  [KeyCode.Slash, "/"],
  [KeyCode.Backquote, "`"],
  [KeyCode.BracketLeft, "["],
  [KeyCode.Backslash, "\\"],
  [KeyCode.BracketRight, "]"],
  [KeyCode.Quote, "'"],
]);

/**
 * Maps a DOM / `@fourjs/input` `SceneKeyEvent` `key` and optional physical
 * `code` to a {@link KeyCode}.
 *
 * When `code` matches a known physical key it takes precedence over `key` so
 * keyboard layouts and shifted characters still resolve to their physical key.
 */
export function keyCodeFromKey(key: string, code?: string): KeyCode {
  if (code) {
    const byCode = CODE_TO_KEY_CODE.get(code);
    if (byCode !== undefined) {
      return byCode;
    }
  }
  const byKey = KEY_TO_KEY_CODE.get(key.toLowerCase());
  return byKey ?? KeyCode.Unknown;
}

/**
 * Encodes modifier flags and a {@link KeyCode} into a single 16-bit Monaco
 * keybinding integer.
 *
 * On macOS (`isMac = true`), `meta` maps to {@link KeyMod.CtrlCmd} and `ctrl`
 * maps to {@link KeyMod.WinCtrl}. On other platforms, `ctrl` maps to
 * {@link KeyMod.CtrlCmd} and `meta` maps to {@link KeyMod.WinCtrl}. Returns `0`
 * if `keyCode` is {@link KeyCode.Unknown}.
 */
export function encodeKeybinding(
  modifiers: KeybindingModifierFlags,
  keyCode: KeyCode,
  isMac = false,
): number {
  if (keyCode === KeyCode.Unknown) {
    return 0;
  }
  let encoded = keyCode & 0xff;
  if (isMac) {
    if (modifiers.meta) encoded |= KeyMod.CtrlCmd;
    if (modifiers.ctrl) encoded |= KeyMod.WinCtrl;
  } else {
    if (modifiers.ctrl) encoded |= KeyMod.CtrlCmd;
    if (modifiers.meta) encoded |= KeyMod.WinCtrl;
  }
  if (modifiers.shift) encoded |= KeyMod.Shift;
  if (modifiers.alt) encoded |= KeyMod.Alt;
  return encoded;
}

/**
 * Unpacks an encoded keybinding or chord integer into its first and second
 * 16-bit keystroke parts.
 */
export function decodeKeybinding(keybinding: number): DecodedKeybinding {
  return {
    firstPart: keybinding & 0xffff,
    secondPart: (keybinding >>> 16) & 0xffff,
  };
}

function formatSinglePart(part: number, isMac: boolean): string {
  if (part === 0) {
    return "";
  }
  const pieces: string[] = [];
  if ((part & KeyMod.CtrlCmd) !== 0) {
    pieces.push(isMac ? "Cmd" : "Ctrl");
  }
  if ((part & KeyMod.WinCtrl) !== 0) {
    pieces.push(isMac ? "Ctrl" : "Meta");
  }
  if ((part & KeyMod.Shift) !== 0) {
    pieces.push("Shift");
  }
  if ((part & KeyMod.Alt) !== 0) {
    pieces.push("Alt");
  }
  const keyCode = (part & 0xff) as KeyCode;
  if (keyCode === KeyCode.Meta) {
    pieces.push(isMac ? "Cmd" : "Meta");
  } else {
    const label = KEY_CODE_LABELS.get(keyCode);
    if (label) {
      pieces.push(label);
    }
  }
  return pieces.join("+");
}

/**
 * Formats an encoded keybinding or chord integer into a human-readable display
 * string such as `"Ctrl+Shift+P"`, `"Cmd+S"`, or `"Ctrl+K Ctrl+C"`.
 */
export function formatKeybinding(keybinding: number, isMac = false): string {
  const { firstPart, secondPart } = decodeKeybinding(keybinding);
  const first = formatSinglePart(firstPart, isMac);
  if (!first) {
    return "";
  }
  if (secondPart === 0) {
    return first;
  }
  const second = formatSinglePart(secondPart, isMac);
  return second ? `${first} ${second}` : first;
}

function isModifierKeyCode(keyCode: KeyCode): boolean {
  return (
    keyCode === KeyCode.Shift ||
    keyCode === KeyCode.Ctrl ||
    keyCode === KeyCode.Alt ||
    keyCode === KeyCode.Meta
  );
}

// ---------------------------------------------------------------------------
// Context keys and `when`-expression parser / evaluator
// ---------------------------------------------------------------------------

/**
 * Allowed primitive values stored in a {@link ContextKeyService}.
 */
export type ContextKeyValue = boolean | number | string | null | undefined;

/**
 * Typed handle for reading, updating, and resetting a single context key.
 */
export interface IContextKey<T> {
  /** Updates the context key to `value`. */
  set(value: T): void;
  /** Restores the context key to its default value. */
  reset(): void;
  /** Returns the current context key value, or `undefined` if unset. */
  get(): T | undefined;
}

type WhenTokenKind =
  | "or"
  | "and"
  | "not"
  | "lparen"
  | "rparen"
  | "eq"
  | "neq"
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "undefined"
  | "ident"
  | "eof";

interface WhenToken {
  readonly kind: WhenTokenKind;
  readonly value: string;
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
  );
}

function isDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isIdentPart(ch: string): boolean {
  return (
    isIdentStart(ch) ||
    isDigit(ch) ||
    ch === "." ||
    ch === ":" ||
    ch === "-" ||
    ch === "/"
  );
}

function tokenizeWhen(source: string): WhenToken[] | null {
  const tokens: WhenToken[] = [];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    if (ch === "|" && source[i + 1] === "|") {
      tokens.push({ kind: "or", value: "||" });
      i += 2;
      continue;
    }
    if (ch === "&" && source[i + 1] === "&") {
      tokens.push({ kind: "and", value: "&&" });
      i += 2;
      continue;
    }
    if (ch === "=" && source[i + 1] === "=") {
      tokens.push({ kind: "eq", value: "==" });
      i += 2;
      continue;
    }
    if (ch === "!" && source[i + 1] === "=") {
      tokens.push({ kind: "neq", value: "!=" });
      i += 2;
      continue;
    }
    if (ch === "!") {
      tokens.push({ kind: "not", value: "!" });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen", value: "(" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen", value: ")" });
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let str = "";
      let closed = false;
      while (i < len) {
        const cur = source[i];
        if (cur === "\\" && i + 1 < len) {
          str += source[i + 1];
          i += 2;
          continue;
        }
        if (cur === quote) {
          closed = true;
          i++;
          break;
        }
        str += cur;
        i++;
      }
      if (!closed) {
        return null;
      }
      tokens.push({ kind: "string", value: str });
      continue;
    }
    if (isDigit(ch) || (ch === "-" && i + 1 < len && isDigit(source[i + 1]))) {
      const start = i;
      if (ch === "-") {
        i++;
      }
      while (i < len && isDigit(source[i])) {
        i++;
      }
      if (
        i < len &&
        source[i] === "." &&
        i + 1 < len &&
        isDigit(source[i + 1])
      ) {
        i++;
        while (i < len && isDigit(source[i])) {
          i++;
        }
      }
      tokens.push({ kind: "number", value: source.slice(start, i) });
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(source[i])) {
        i++;
      }
      const raw = source.slice(start, i);
      if (raw === "true" || raw === "false") {
        tokens.push({ kind: "boolean", value: raw });
      } else if (raw === "null") {
        tokens.push({ kind: "null", value: raw });
      } else if (raw === "undefined") {
        tokens.push({ kind: "undefined", value: raw });
      } else {
        tokens.push({ kind: "ident", value: raw });
      }
      continue;
    }
    return null;
  }

  tokens.push({ kind: "eof", value: "" });
  return tokens;
}

class WhenParser {
  readonly #tokens: readonly WhenToken[];
  readonly #lookup: (key: string) => ContextKeyValue;
  #index = 0;
  #failed = false;

  constructor(
    tokens: readonly WhenToken[],
    lookup: (key: string) => ContextKeyValue,
  ) {
    this.#tokens = tokens;
    this.#lookup = lookup;
  }

  evaluate(): boolean {
    const result = this.#parseOr();
    if (this.#failed || this.#peek().kind !== "eof") {
      return false;
    }
    return result;
  }

  #peek(): WhenToken {
    return this.#tokens[this.#index];
  }

  #advance(): WhenToken {
    const token = this.#tokens[this.#index];
    if (this.#index < this.#tokens.length - 1) {
      this.#index++;
    }
    return token;
  }

  #parseOr(): boolean {
    let result = this.#parseAnd();
    while (!this.#failed && this.#peek().kind === "or") {
      this.#advance();
      const rhs = this.#parseAnd();
      result = result || rhs;
    }
    return result;
  }

  #parseAnd(): boolean {
    let result = this.#parseNot();
    while (!this.#failed && this.#peek().kind === "and") {
      this.#advance();
      const rhs = this.#parseNot();
      result = result && rhs;
    }
    return result;
  }

  #parseNot(): boolean {
    if (this.#peek().kind === "not") {
      this.#advance();
      return !this.#parseNot();
    }
    return this.#parseComparison();
  }

  #parseComparison(): boolean {
    const left = this.#parsePrimary();
    if (this.#failed) {
      return false;
    }
    const next = this.#peek();
    if (next.kind === "eq" || next.kind === "neq") {
      this.#advance();
      const right = this.#parsePrimary();
      if (this.#failed) {
        return false;
      }
      return next.kind === "eq" ? left === right : left !== right;
    }
    return Boolean(left);
  }

  #parsePrimary(): ContextKeyValue {
    const token = this.#peek();
    switch (token.kind) {
      case "lparen": {
        this.#advance();
        const inner = this.#parseOr();
        if (this.#failed || this.#peek().kind !== "rparen") {
          this.#failed = true;
          return false;
        }
        this.#advance();
        return inner;
      }
      case "string":
        this.#advance();
        return token.value;
      case "number":
        this.#advance();
        return Number(token.value);
      case "boolean":
        this.#advance();
        return token.value === "true";
      case "null":
        this.#advance();
        return null;
      case "undefined":
        this.#advance();
        return undefined;
      case "ident":
        this.#advance();
        return this.#lookup(token.value);
      default:
        this.#failed = true;
        return false;
    }
  }
}

/**
 * Stores reactive context keys and evaluates Monaco/VS Code `when`-clause
 * expressions.
 */
export class ContextKeyService implements EditorDisposable {
  readonly #values = new Map<string, ContextKeyValue>();
  readonly #changeSignal = new EventSignal<string>();
  #disposed = false;

  /**
   * Event fired with the affected key name whenever a context value changes.
   */
  readonly onDidChangeContext: IEvent<string> = this.#changeSignal.event;

  /**
   * Creates a typed {@link IContextKey} handle initialized to `defaultValue`.
   */
  createKey<T extends ContextKeyValue>(
    key: string,
    defaultValue: T,
  ): IContextKey<T> {
    this.setContext(key, defaultValue);
    return {
      set: (value: T): void => {
        this.setContext(key, value);
      },
      reset: (): void => {
        this.setContext(key, defaultValue);
      },
      get: (): T | undefined => {
        return this.getContextValue(key) as T | undefined;
      },
    };
  }

  /**
   * Sets or clears a context key value, emitting {@link onDidChangeContext}
   * when the stored value actually changes.
   */
  setContext(key: string, value: ContextKeyValue): void {
    if (this.#disposed) {
      return;
    }
    if (value === undefined) {
      if (!this.#values.has(key)) {
        return;
      }
      this.#values.delete(key);
      this.#changeSignal.fire(key);
      return;
    }
    if (this.#values.has(key) && Object.is(this.#values.get(key), value)) {
      return;
    }
    this.#values.set(key, value);
    this.#changeSignal.fire(key);
  }

  /**
   * Returns the current value of `key`, or `undefined` if not set.
   */
  getContextValue(key: string): ContextKeyValue {
    return this.#values.get(key);
  }

  /**
   * Evaluates a Monaco/VS Code `when`-clause expression against this service's
   * current context keys.
   *
   * Supports `||`, `&&`, `!`, parentheses `(...)`, `==`, `!=`, single- and
   * double-quoted string literals, `true`/`false`/`null`/`undefined`, numeric
   * literals, and context key identifiers. An empty, `null`, or `undefined`
   * expression evaluates to `true`. Syntactically malformed expressions safely
   * evaluate to `false`.
   */
  evaluateWhen(when?: string | null): boolean {
    if (when === undefined || when === null) {
      return true;
    }
    const trimmed = when.trim();
    if (trimmed.length === 0) {
      return true;
    }
    const tokens = tokenizeWhen(trimmed);
    if (!tokens) {
      return false;
    }
    const parser = new WhenParser(tokens, (key) => this.getContextValue(key));
    return parser.evaluate();
  }

  /**
   * Clears all context values and disposes change listeners.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#values.clear();
    this.#changeSignal.dispose();
  }
}

// ---------------------------------------------------------------------------
// Command Bus
// ---------------------------------------------------------------------------

/**
 * Callback registered with a {@link CommandRegistry} to execute a command.
 */
export type CommandHandler = (...args: unknown[]) => unknown;

/**
 * Payload emitted by {@link CommandRegistry.onDidExecuteCommand} after a
 * command executes.
 */
export interface ICommandExecutedEvent {
  /** Identifier of the executed command. */
  readonly commandId: string;
  /** Arguments supplied when executing the command. */
  readonly args: readonly unknown[];
}

interface CommandRegistration {
  readonly handler: CommandHandler;
}

/**
 * Editor command bus mapping string command identifiers to executable handlers.
 */
export class CommandRegistry implements EditorDisposable {
  readonly #commands = new Map<string, CommandRegistration>();
  readonly #executedSignal = new EventSignal<ICommandExecutedEvent>();
  #disposed = false;

  /**
   * Event fired after a registered command finishes executing.
   */
  readonly onDidExecuteCommand: IEvent<ICommandExecutedEvent> =
    this.#executedSignal.event;

  /**
   * Registers a command handler under `id` and returns a disposable that
   * unregisters only this registration.
   */
  registerCommand(id: string, handler: CommandHandler): EditorDisposable {
    if (this.#disposed) {
      return { dispose(): void {} };
    }
    const entry: CommandRegistration = { handler };
    this.#commands.set(id, entry);
    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        if (this.#commands.get(id) === entry) {
          this.#commands.delete(id);
        }
      },
    };
  }

  /**
   * Executes the registered command `id` with `args` and returns its result.
   *
   * Throws a {@link FourError} with code `"INVALID_APPLICATION_STATE"` if no
   * handler is registered for `id`.
   */
  executeCommand<T = unknown>(id: string, ...args: unknown[]): T {
    const entry = this.#commands.get(id);
    if (!entry) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Command "${id}" is not registered.`,
        { context: { commandId: id } },
      );
    }
    const result = entry.handler(...args);
    this.#executedSignal.fire({ commandId: id, args });
    return result as T;
  }

  /**
   * Returns `true` if a handler is currently registered for `id`.
   */
  hasCommand(id: string): boolean {
    return this.#commands.has(id);
  }

  /**
   * Returns the identifiers of all currently registered commands.
   */
  getCommandIds(): string[] {
    return Array.from(this.#commands.keys());
  }

  /**
   * Removes all registered commands and disposes event subscribers.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#commands.clear();
    this.#executedSignal.dispose();
  }
}

// ---------------------------------------------------------------------------
// Keybinding Service
// ---------------------------------------------------------------------------

/**
 * Declarative keybinding rule associating an encoded keybinding or chord with
 * a command (or `null` to explicitly unbind it).
 */
export interface IKeybindingRule {
  /** Encoded 16-bit keybinding or 32-bit chord integer. */
  readonly keybinding: number;
  /** Target command identifier, or `null` to explicitly unbind the keybinding. */
  readonly command: string | null;
  /** Optional `when` expression guarding when this rule is active. */
  readonly when?: string;
  /** Optional arguments forwarded to the command on match. */
  readonly args?: readonly unknown[];
  /** Rule precedence weight; higher weights override lower weights (default `0`). */
  readonly weight?: number;
}

/**
 * Minimal structural key event accepted by {@link KeybindingService.resolveKeyEvent},
 * directly compatible with `@fourjs/input`'s `SceneKeyEvent`.
 */
export interface KeyEventLike {
  /** Character or named key produced (e.g. `"a"`, `"Enter"`, `"Escape"`). */
  readonly key: string;
  /** Optional physical key code (e.g. `"KeyA"`, `"Enter"`, `"Digit1"`). */
  readonly code?: string;
  /** Modifier keys held at the instant of the event. */
  readonly modifiers: KeyModifiers;
}

/**
 * Outcome returned by {@link KeybindingService.resolveKeyEvent}.
 */
export interface KeybindingResolution {
  /** Resolution status for the processed key event. */
  readonly status:
    "matched" | "chord-pending" | "chord-cancelled" | "unmatched";
  /** Matched command identifier when `status === "matched"`. */
  readonly commandId?: string;
  /** Optional arguments from the matched rule when `status === "matched"`. */
  readonly args?: readonly unknown[];
  /** First chord part awaiting completion when `status === "chord-pending"`. */
  readonly pendingChord?: number;
}

interface StoredKeybindingRule {
  readonly registrationId: number;
  readonly keybinding: number;
  readonly firstPart: number;
  readonly secondPart: number;
  readonly command: string | null;
  readonly when?: string;
  readonly args?: readonly unknown[];
  readonly weight: number;
}

function compareRulePriorityDesc(
  a: StoredKeybindingRule,
  b: StoredKeybindingRule,
): number {
  if (a.weight !== b.weight) {
    return b.weight - a.weight;
  }
  return b.registrationId - a.registrationId;
}

/**
 * Resolves incoming keyboard events against registered single-key and two-step
 * chord keybinding rules with `when`-clause evaluation and rule precedence.
 */
export class KeybindingService implements EditorDisposable {
  readonly #rules: StoredKeybindingRule[] = [];
  #nextRegistrationId = 1;
  #pendingChord: number | null = null;
  #disposed = false;

  /**
   * Adds a keybinding rule and returns a disposable that removes it.
   *
   * Higher `weight` values take precedence over lower ones; ties are broken in
   * favor of more recently added rules. Setting `command: null` explicitly
   * unbinds the keybinding whenever the rule's `when` clause holds.
   */
  addKeybindingRule(rule: IKeybindingRule): EditorDisposable {
    if (this.#disposed || rule.keybinding === 0) {
      return { dispose(): void {} };
    }
    const { firstPart, secondPart } = decodeKeybinding(rule.keybinding);
    const stored: StoredKeybindingRule = {
      registrationId: this.#nextRegistrationId++,
      keybinding: rule.keybinding,
      firstPart,
      secondPart,
      command: rule.command,
      when: rule.when,
      args: rule.args,
      weight: rule.weight ?? 0,
    };
    this.#rules.push(stored);
    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        const idx = this.#rules.indexOf(stored);
        if (idx !== -1) {
          this.#rules.splice(idx, 1);
        }
      },
    };
  }

  /**
   * Convenience wrapper around {@link addKeybindingRule} for binding a single
   * keybinding or chord to a command identifier.
   */
  registerKeybinding(
    keybinding: number,
    command: string,
    when?: string,
    weight?: number,
  ): EditorDisposable {
    return this.addKeybindingRule({ keybinding, command, when, weight });
  }

  /**
   * Resolves a keyboard event against active keybinding rules in the given
   * `contextKeys` environment.
   *
   * Modifier-only keypresses are ignored without disturbing any pending chord.
   * When a chord is pending, pressing plain `Escape` or a non-matching second
   * keystroke cancels the chord and returns `{ status: "chord-cancelled" }`.
   */
  resolveKeyEvent(
    event: KeyEventLike,
    contextKeys: ContextKeyService,
    isMac = false,
  ): KeybindingResolution {
    const keyCode = keyCodeFromKey(event.key, event.code);
    if (keyCode === KeyCode.Unknown || isModifierKeyCode(keyCode)) {
      return { status: "unmatched" };
    }

    const part = encodeKeybinding(event.modifiers, keyCode, isMac);

    if (this.#pendingChord !== null) {
      const firstPart = this.#pendingChord;
      this.#pendingChord = null;

      const hasModifiers =
        event.modifiers.ctrl ||
        event.modifiers.shift ||
        event.modifiers.alt ||
        event.modifiers.meta;
      if (keyCode === KeyCode.Escape && !hasModifiers) {
        return { status: "chord-cancelled" };
      }

      const winningChord = this.#findWinningRule(firstPart, part, contextKeys);
      if (winningChord && winningChord.command !== null) {
        return winningChord.args !== undefined
          ? {
              status: "matched",
              commandId: winningChord.command,
              args: winningChord.args,
            }
          : {
              status: "matched",
              commandId: winningChord.command,
            };
      }
      return { status: "chord-cancelled" };
    }

    const winningSingle = this.#findWinningRule(part, 0, contextKeys);
    const bestChord = this.#findBestActiveChordPrefix(part, contextKeys);

    if (winningSingle && winningSingle.command !== null && bestChord !== null) {
      if (compareRulePriorityDesc(bestChord, winningSingle) < 0) {
        this.#pendingChord = part;
        return { status: "chord-pending", pendingChord: part };
      }
      return winningSingle.args !== undefined
        ? {
            status: "matched",
            commandId: winningSingle.command,
            args: winningSingle.args,
          }
        : {
            status: "matched",
            commandId: winningSingle.command,
          };
    }

    if (bestChord !== null) {
      this.#pendingChord = part;
      return { status: "chord-pending", pendingChord: part };
    }

    if (winningSingle && winningSingle.command !== null) {
      return winningSingle.args !== undefined
        ? {
            status: "matched",
            commandId: winningSingle.command,
            args: winningSingle.args,
          }
        : {
            status: "matched",
            commandId: winningSingle.command,
          };
    }

    return { status: "unmatched" };
  }

  /**
   * Returns all encoded keybindings currently associated with `commandId`,
   * ordered by rule priority and excluding bindings unconditionally shadowed or
   * unbound by a higher-priority rule.
   */
  lookupKeybindings(commandId: string): number[] {
    const sorted = [...this.#rules].sort(compareRulePriorityDesc);
    const seen = new Set<number>();
    const results: number[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const rule = sorted[i];
      if (rule.command !== commandId || seen.has(rule.keybinding)) {
        continue;
      }
      let shadowed = false;
      for (let j = 0; j < i; j++) {
        const higher = sorted[j];
        if (
          higher.keybinding === rule.keybinding &&
          higher.command !== commandId &&
          !higher.when
        ) {
          shadowed = true;
          break;
        }
      }
      if (!shadowed) {
        seen.add(rule.keybinding);
        results.push(rule.keybinding);
      }
    }

    return results;
  }

  /**
   * Returns the encoded first keystroke of an active pending chord, or `null`
   * when no chord is in progress.
   */
  getPendingChord(): number | null {
    return this.#pendingChord;
  }

  /**
   * Clears any in-progress pending chord.
   */
  clearPendingChord(): void {
    this.#pendingChord = null;
  }

  /**
   * Removes all registered keybinding rules and clears any pending chord.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#rules.length = 0;
    this.#pendingChord = null;
  }

  #findWinningRule(
    firstPart: number,
    secondPart: number,
    contextKeys: ContextKeyService,
  ): StoredKeybindingRule | null {
    let best: StoredKeybindingRule | null = null;
    for (const rule of this.#rules) {
      if (rule.firstPart !== firstPart || rule.secondPart !== secondPart) {
        continue;
      }
      if (!contextKeys.evaluateWhen(rule.when)) {
        continue;
      }
      if (best === null || compareRulePriorityDesc(rule, best) < 0) {
        best = rule;
      }
    }
    return best;
  }

  #findBestActiveChordPrefix(
    firstPart: number,
    contextKeys: ContextKeyService,
  ): StoredKeybindingRule | null {
    const winnersBySecond = new Map<number, StoredKeybindingRule>();
    for (const rule of this.#rules) {
      if (rule.firstPart !== firstPart || rule.secondPart === 0) {
        continue;
      }
      if (!contextKeys.evaluateWhen(rule.when)) {
        continue;
      }
      const existing = winnersBySecond.get(rule.secondPart);
      if (!existing || compareRulePriorityDesc(rule, existing) < 0) {
        winnersBySecond.set(rule.secondPart, rule);
      }
    }
    let best: StoredKeybindingRule | null = null;
    for (const winner of winnersBySecond.values()) {
      if (winner.command === null) {
        continue;
      }
      if (best === null || compareRulePriorityDesc(winner, best) < 0) {
        best = winner;
      }
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// Action Registry
// ---------------------------------------------------------------------------

/**
 * Declarative descriptor for registering an editor action with its command,
 * preconditions, optional context menu metadata, and keybindings.
 */
export interface IActionDescriptor {
  /** Unique action and command identifier. */
  readonly id: string;
  /** Human-readable display label shown in menus and the command palette. */
  readonly label: string;
  /** Optional canonical alias for search (defaults to `label`). */
  readonly alias?: string;
  /** Optional category grouping label (e.g. `"Format"`). */
  readonly category?: string;
  /** Optional encoded keybindings triggering this action. */
  readonly keybindings?: readonly number[];
  /** Optional additional `when` expression restricting keybinding activation. */
  readonly keybindingContext?: string;
  /** Optional `when` expression controlling whether this action is supported. */
  readonly precondition?: string;
  /** Optional context menu group identifier. */
  readonly contextMenuGroupId?: string;
  /** Optional sort order within the context menu group. */
  readonly contextMenuOrder?: number;
  /** Handler invoked when the action runs. */
  readonly run: (...args: unknown[]) => void | Promise<void>;
}

/**
 * Registered editor action exposing metadata, precondition evaluation, and
 * execution.
 */
export interface IEditorAction {
  /** Unique action identifier. */
  readonly id: string;
  /** Human-readable display label. */
  readonly label: string;
  /** Canonical search alias. */
  readonly alias: string;
  /** Optional category label. */
  readonly category?: string;
  /** Returns `true` when the action's precondition holds in the current context. */
  isSupported(): boolean;
  /** Executes the action if supported, forwarding any `args` to its handler. */
  run(...args: unknown[]): void | Promise<void>;
}

interface ActionEntry {
  readonly action: IEditorAction;
  readonly handle: EditorDisposable;
}

function combineWhenClauses(
  precondition?: string,
  keybindingContext?: string,
): string | undefined {
  const pre = precondition?.trim();
  const ctx = keybindingContext?.trim();
  if (pre && ctx) {
    return `(${pre}) && (${ctx})`;
  }
  return pre || ctx || undefined;
}

/**
 * Manages registered {@link IEditorAction}s, wiring each action into the
 * {@link CommandRegistry}, {@link KeybindingService}, and
 * {@link ContextKeyService} with unified disposal.
 */
export class ActionRegistry implements EditorDisposable {
  readonly #commands: CommandRegistry;
  readonly #keybindings: KeybindingService;
  readonly #contextKeys: ContextKeyService;
  readonly #actions = new Map<string, ActionEntry>();
  #disposed = false;

  /**
   * Creates an action registry backed by the given command, keybinding, and
   * context-key services.
   */
  constructor(
    commands: CommandRegistry,
    keybindings: KeybindingService,
    contextKeys: ContextKeyService,
  ) {
    this.#commands = commands;
    this.#keybindings = keybindings;
    this.#contextKeys = contextKeys;
  }

  /**
   * Registers an editor action along with its backing command and optional
   * keybindings. Disposing the returned handle removes the action, its command,
   * and all of its keybindings.
   */
  addAction(descriptor: IActionDescriptor): EditorDisposable {
    if (this.#disposed) {
      return { dispose(): void {} };
    }

    const isSupported = (): boolean =>
      this.#contextKeys.evaluateWhen(descriptor.precondition);

    const action: IEditorAction = {
      id: descriptor.id,
      label: descriptor.label,
      alias: descriptor.alias ?? descriptor.label,
      ...(descriptor.category !== undefined
        ? { category: descriptor.category }
        : {}),
      isSupported,
      run: (...args: unknown[]): void | Promise<void> => {
        if (!isSupported()) {
          return;
        }
        return descriptor.run(...args);
      },
    };

    const childDisposables: EditorDisposable[] = [];
    childDisposables.push(
      this.#commands.registerCommand(descriptor.id, (...args: unknown[]) =>
        action.run(...args),
      ),
    );

    const combinedWhen = combineWhenClauses(
      descriptor.precondition,
      descriptor.keybindingContext,
    );
    if (descriptor.keybindings) {
      for (const kb of descriptor.keybindings) {
        childDisposables.push(
          this.#keybindings.addKeybindingRule({
            keybinding: kb,
            command: descriptor.id,
            when: combinedWhen,
          }),
        );
      }
    }

    let active = true;
    const handle: EditorDisposable = {
      dispose: (): void => {
        if (!active) return;
        active = false;
        for (const child of childDisposables) {
          child.dispose();
        }
        if (this.#actions.get(descriptor.id) === entry) {
          this.#actions.delete(descriptor.id);
        }
      },
    };

    const entry: ActionEntry = { action, handle };
    this.#actions.set(descriptor.id, entry);
    return handle;
  }

  /**
   * Looks up a registered action by identifier, or returns `null` if absent.
   */
  getAction(id: string): IEditorAction | null {
    return this.#actions.get(id)?.action ?? null;
  }

  /**
   * Returns all registered actions whose preconditions currently evaluate to
   * `true`.
   */
  getSupportedActions(): IEditorAction[] {
    const supported: IEditorAction[] = [];
    for (const entry of this.#actions.values()) {
      if (entry.action.isSupported()) {
        supported.push(entry.action);
      }
    }
    return supported;
  }

  /**
   * Disposes all registered actions along with their commands and keybindings.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    const handles = Array.from(this.#actions.values(), (entry) => entry.handle);
    for (const handle of handles) {
      handle.dispose();
    }
    this.#actions.clear();
  }
}

// ---------------------------------------------------------------------------
// Command Palette Model
// ---------------------------------------------------------------------------

/**
 * Scored entry produced by {@link CommandPaletteModel.filter}.
 */
export interface CommandPaletteItem {
  /** Unique action identifier. */
  readonly id: string;
  /** Human-readable display label. */
  readonly label: string;
  /** Canonical search alias. */
  readonly alias: string;
  /** Optional action category. */
  readonly category?: string;
  /** Formatted primary keybinding hint, or `""` when unbound. */
  readonly keybindingLabel: string;
  /** Fuzzy relevance score (higher is better). */
  readonly score: number;
  /** Sorted 0-based character indices matched inside `label` for highlighting. */
  readonly matchIndices: readonly number[];
}

interface FuzzyMatchResult {
  readonly score: number;
  readonly indices: readonly number[];
}

function isWordBoundaryChar(ch: string): boolean {
  return (
    ch === " " ||
    ch === "-" ||
    ch === "_" ||
    ch === "." ||
    ch === ":" ||
    ch === "/"
  );
}

function isUpperAscii(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 65 && code <= 90;
}

function isLowerAscii(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 97 && code <= 122;
}

function isSubsequence(qLower: string, tLower: string): boolean {
  let qi = 0;
  for (let ti = 0; ti < tLower.length && qi < qLower.length; ti++) {
    if (tLower[ti] === qLower[qi]) {
      qi++;
    }
  }
  return qi === qLower.length;
}

const MAX_GAP_PENALTY = 10;

function fuzzyScore(query: string, target: string): FuzzyMatchResult | null {
  const m = query.length;
  const n = target.length;
  if (m === 0 || m > n) {
    return null;
  }
  const qLower = query.toLowerCase();
  const tLower = target.toLowerCase();
  if (!isSubsequence(qLower, tLower)) {
    return null;
  }

  const dp: number[][] = [];
  const prev: number[][] = [];
  for (let qi = 0; qi < m; qi++) {
    dp.push(new Array<number>(n).fill(-Infinity));
    prev.push(new Array<number>(n).fill(-1));
  }

  for (let ti = 0; ti < n; ti++) {
    if (tLower[ti] !== qLower[0]) {
      continue;
    }
    let score = 10;
    if (query[0] === target[ti]) {
      score += 1;
    }
    if (ti === 0) {
      score += 25;
    } else if (isWordBoundaryChar(target[ti - 1])) {
      score += 20;
    } else if (isUpperAscii(target[ti]) && isLowerAscii(target[ti - 1])) {
      score += 18;
    }
    dp[0][ti] = score;
  }

  for (let qi = 1; qi < m; qi++) {
    const prevRow = dp[qi - 1];
    const curRow = dp[qi];
    const curPrev = prev[qi];
    let bestFarScore = -Infinity;
    let bestFarIdx = -1;

    for (let ti = qi; ti < n; ti++) {
      const farCandidate = ti - MAX_GAP_PENALTY - 2;
      if (farCandidate >= 0 && prevRow[farCandidate] > bestFarScore) {
        bestFarScore = prevRow[farCandidate];
        bestFarIdx = farCandidate;
      }
      if (tLower[ti] !== qLower[qi]) {
        continue;
      }

      let charScore = 10;
      if (query[qi] === target[ti]) {
        charScore += 1;
      }
      if (isWordBoundaryChar(target[ti - 1])) {
        charScore += 20;
      } else if (isUpperAscii(target[ti]) && isLowerAscii(target[ti - 1])) {
        charScore += 18;
      }

      let bestScore = -Infinity;
      let bestIdx = -1;

      if (bestFarIdx !== -1) {
        bestScore = bestFarScore + charScore - MAX_GAP_PENALTY;
        bestIdx = bestFarIdx;
      }

      const windowStart = Math.max(qi - 1, ti - MAX_GAP_PENALTY - 1);
      for (let p = windowStart; p < ti; p++) {
        const prior = prevRow[p];
        if (prior === -Infinity) {
          continue;
        }
        const transition = p === ti - 1 ? 15 : -(ti - p - 1);
        const candidate = prior + charScore + transition;
        if (candidate > bestScore) {
          bestScore = candidate;
          bestIdx = p;
        }
      }

      curRow[ti] = bestScore;
      curPrev[ti] = bestIdx;
    }
  }

  const lastRow = dp[m - 1];
  let bestEndScore = -Infinity;
  let bestEndIdx = -1;
  for (let ti = m - 1; ti < n; ti++) {
    if (lastRow[ti] > bestEndScore) {
      bestEndScore = lastRow[ti];
      bestEndIdx = ti;
    }
  }

  const indices = new Array<number>(m);
  let cursor = bestEndIdx;
  for (let qi = m - 1; qi >= 0; qi--) {
    indices[qi] = cursor;
    cursor = prev[qi][cursor];
  }

  let totalScore = bestEndScore;
  if (tLower === qLower) {
    totalScore += 100;
  } else if (tLower.startsWith(qLower)) {
    totalScore += 50;
  }

  return { score: totalScore, indices };
}

function compareStringsDeterministic(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Headless fuzzy-filtering and execution model for an editor command palette.
 */
export class CommandPaletteModel {
  readonly #actions: ActionRegistry;
  readonly #keybindings: KeybindingService;
  readonly #isMac: boolean;

  /**
   * Creates a command palette model backed by the given action registry and
   * keybinding service.
   */
  constructor(
    actions: ActionRegistry,
    keybindings: KeybindingService,
    isMac = false,
  ) {
    this.#actions = actions;
    this.#keybindings = keybindings;
    this.#isMac = isMac;
  }

  /**
   * Filters currently supported actions against `query`, returning items sorted
   * by fuzzy match score (with shorter labels winning ties) along with matched
   * highlight indices and formatted keybinding hints.
   */
  filter(query: string): CommandPaletteItem[] {
    const supported = this.#actions.getSupportedActions();
    const trimmed = query.trim();
    const items: CommandPaletteItem[] = [];

    for (const action of supported) {
      const bindings = this.#keybindings.lookupKeybindings(action.id);
      const keybindingLabel =
        bindings.length > 0 ? formatKeybinding(bindings[0], this.#isMac) : "";

      if (trimmed.length === 0) {
        items.push({
          id: action.id,
          label: action.label,
          alias: action.alias,
          ...(action.category !== undefined
            ? { category: action.category }
            : {}),
          keybindingLabel,
          score: 0,
          matchIndices: [],
        });
        continue;
      }

      const labelMatch = fuzzyScore(trimmed, action.label);
      if (labelMatch) {
        items.push({
          id: action.id,
          label: action.label,
          alias: action.alias,
          ...(action.category !== undefined
            ? { category: action.category }
            : {}),
          keybindingLabel,
          score: labelMatch.score,
          matchIndices: labelMatch.indices,
        });
        continue;
      }

      if (action.category) {
        const prefix = `${action.category}: `;
        const fullMatch = fuzzyScore(trimmed, `${prefix}${action.label}`);
        if (fullMatch) {
          const labelIndices = fullMatch.indices
            .filter((idx) => idx >= prefix.length)
            .map((idx) => idx - prefix.length);
          items.push({
            id: action.id,
            label: action.label,
            alias: action.alias,
            category: action.category,
            keybindingLabel,
            score: fullMatch.score - 5,
            matchIndices: labelIndices,
          });
          continue;
        }
      }

      if (action.alias !== action.label) {
        const aliasMatch = fuzzyScore(trimmed, action.alias);
        if (aliasMatch) {
          items.push({
            id: action.id,
            label: action.label,
            alias: action.alias,
            ...(action.category !== undefined
              ? { category: action.category }
              : {}),
            keybindingLabel,
            score: aliasMatch.score - 10,
            matchIndices: [],
          });
        }
      }
    }

    items.sort((a, b) => {
      if (a.score !== b.score) {
        return b.score - a.score;
      }
      if (trimmed.length > 0 && a.label.length !== b.label.length) {
        return a.label.length - b.label.length;
      }
      const labelCmp = compareStringsDeterministic(
        a.label.toLowerCase(),
        b.label.toLowerCase(),
      );
      if (labelCmp !== 0) {
        return labelCmp;
      }
      return compareStringsDeterministic(a.id, b.id);
    });

    return items;
  }

  /**
   * Executes the registered action identified by `actionId`.
   *
   * Throws a {@link FourError} with code `"INVALID_APPLICATION_STATE"` if no
   * action with `actionId` is registered.
   */
  execute(actionId: string): void | Promise<void> {
    const action = this.#actions.getAction(actionId);
    if (!action) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Action "${actionId}" is not registered.`,
        { context: { actionId } },
      );
    }
    return action.run();
  }
}
