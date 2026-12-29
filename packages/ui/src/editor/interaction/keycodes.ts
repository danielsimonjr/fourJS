/**
 * Keyboard key codes, modifier bit masks, chord encoding/decoding, and display
 * formatting helpers for the `@fourjs/ui` code editor subsystem.
 *
 * KeyCode numeric values and KeyMod modifier packing are inspired by the
 * MIT-licensed Monaco Editor / VS Code keyboard encoding.
 */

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

/**
 * Returns `true` when `keyCode` represents a standalone modifier key.
 */
export function isModifierKeyCode(keyCode: KeyCode): boolean {
  return (
    keyCode === KeyCode.Shift ||
    keyCode === KeyCode.Ctrl ||
    keyCode === KeyCode.Alt ||
    keyCode === KeyCode.Meta
  );
}
