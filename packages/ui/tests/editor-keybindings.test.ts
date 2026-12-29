import { FourError } from "@fourjs/core";
import { SceneKeyEvent } from "@fourjs/input";
import { describe, expect, it } from "vitest";

import {
  ActionRegistry,
  CommandPaletteModel,
  CommandRegistry,
  ContextKeyService,
  KeyCode,
  KeyMod,
  KeybindingService,
  decodeKeybinding,
  encodeKeybinding,
  formatKeybinding,
  keyCodeFromKey,
  type KeyEventLike,
} from "../src/editor/index.js";

function makeKeyEvent(
  key: string,
  modifiers: {
    ctrl?: boolean;
    shift?: boolean;
    alt?: boolean;
    meta?: boolean;
  } = {},
  code?: string,
): KeyEventLike {
  return {
    key,
    ...(code !== undefined ? { code } : {}),
    modifiers: {
      ctrl: modifiers.ctrl ?? false,
      shift: modifiers.shift ?? false,
      alt: modifiers.alt ?? false,
      meta: modifiers.meta ?? false,
    },
  };
}

describe("KeyCode, KeyMod, and keybinding encoding helpers", () => {
  it("exposes expected Monaco-compatible KeyCode and KeyMod values", () => {
    expect(KeyCode.Unknown).toBe(0);
    expect(KeyCode.Backspace).toBe(1);
    expect(KeyCode.Tab).toBe(2);
    expect(KeyCode.Enter).toBe(3);
    expect(KeyCode.Escape).toBe(9);
    expect(KeyCode.Space).toBe(10);
    expect(KeyCode.Digit0).toBe(21);
    expect(KeyCode.Digit9).toBe(30);
    expect(KeyCode.KeyA).toBe(31);
    expect(KeyCode.KeyZ).toBe(56);
    expect(KeyCode.Meta).toBe(57);
    expect(KeyCode.ContextMenu).toBe(58);
    expect(KeyCode.F1).toBe(59);
    expect(KeyCode.F12).toBe(70);
    expect(KeyCode.Semicolon).toBe(80);
    expect(KeyCode.Quote).toBe(90);

    expect(KeyMod.CtrlCmd).toBe(2048);
    expect(KeyMod.Shift).toBe(1024);
    expect(KeyMod.Alt).toBe(512);
    expect(KeyMod.WinCtrl).toBe(256);
  });

  it("packs and unpacks chords safely as positive integers without sign overflow", () => {
    const first = KeyMod.CtrlCmd | KeyCode.KeyK;
    const second = KeyMod.CtrlCmd | KeyCode.KeyC;
    const chord = KeyMod.chord(first, second);

    expect(chord).toBeGreaterThan(0);
    expect(decodeKeybinding(chord)).toEqual({
      firstPart: first,
      secondPart: second,
    });

    // High bit (0x8000) in secondPart must still yield a positive safe integer.
    const highBitChord = KeyMod.chord(0x8001, 0x8002);
    expect(highBitChord).toBeGreaterThan(0);
    expect(Number.isSafeInteger(highBitChord)).toBe(true);
    expect(decodeKeybinding(highBitChord)).toEqual({
      firstPart: 0x8001,
      secondPart: 0x8002,
    });

    // Single keystroke decodes with secondPart = 0.
    expect(decodeKeybinding(first)).toEqual({
      firstPart: first,
      secondPart: 0,
    });
  });

  it("maps physical code strings and fallback key strings to KeyCode", () => {
    // Code takes precedence over layout-shifted key.
    expect(keyCodeFromKey("!", "Digit1")).toBe(KeyCode.Digit1);
    expect(keyCodeFromKey("©", "KeyG")).toBe(KeyCode.KeyG);
    expect(keyCodeFromKey("Enter", "NumpadEnter")).toBe(KeyCode.Enter);
    expect(keyCodeFromKey("Shift", "ShiftLeft")).toBe(KeyCode.Shift);
    expect(keyCodeFromKey("Control", "ControlRight")).toBe(KeyCode.Ctrl);
    expect(keyCodeFromKey("Alt", "AltLeft")).toBe(KeyCode.Alt);
    expect(keyCodeFromKey("Meta", "MetaLeft")).toBe(KeyCode.Meta);
    expect(keyCodeFromKey("Pause", "Pause")).toBe(KeyCode.PauseBreak);
    expect(keyCodeFromKey(" ", "Space")).toBe(KeyCode.Space);
    expect(keyCodeFromKey("ArrowLeft", "ArrowLeft")).toBe(KeyCode.LeftArrow);
    expect(keyCodeFromKey("F12", "F12")).toBe(KeyCode.F12);
    expect(keyCodeFromKey(";", "Semicolon")).toBe(KeyCode.Semicolon);
    expect(keyCodeFromKey("'", "Quote")).toBe(KeyCode.Quote);

    // Fallback to key when code is omitted or unrecognized.
    expect(keyCodeFromKey("a")).toBe(KeyCode.KeyA);
    expect(keyCodeFromKey("Z")).toBe(KeyCode.KeyZ);
    expect(keyCodeFromKey("5")).toBe(KeyCode.Digit5);
    expect(keyCodeFromKey("Escape")).toBe(KeyCode.Escape);
    expect(keyCodeFromKey(" ")).toBe(KeyCode.Space);
    expect(keyCodeFromKey("ArrowUp", "UnknownPhysicalCode")).toBe(
      KeyCode.UpArrow,
    );
    expect(keyCodeFromKey("?")).toBe(KeyCode.Slash);
    expect(keyCodeFromKey('"')).toBe(KeyCode.Quote);
    expect(keyCodeFromKey("F5")).toBe(KeyCode.F5);
    expect(keyCodeFromKey("ContextMenu")).toBe(KeyCode.ContextMenu);
    expect(keyCodeFromKey("UnmappedKey")).toBe(KeyCode.Unknown);
    expect(keyCodeFromKey("toString")).toBe(KeyCode.Unknown);
  });

  it("encodes modifiers respecting Mac vs non-Mac CtrlCmd/WinCtrl mapping", () => {
    expect(
      encodeKeybinding({ ctrl: true, shift: true }, KeyCode.KeyP, false),
    ).toBe(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP);
    expect(
      encodeKeybinding({ meta: true, alt: true }, KeyCode.KeyS, false),
    ).toBe(KeyMod.WinCtrl | KeyMod.Alt | KeyCode.KeyS);

    // macOS swaps ctrl/meta onto WinCtrl/CtrlCmd.
    expect(
      encodeKeybinding({ meta: true, shift: true }, KeyCode.KeyP, true),
    ).toBe(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP);
    expect(
      encodeKeybinding({ ctrl: true, alt: true }, KeyCode.KeyA, true),
    ).toBe(KeyMod.WinCtrl | KeyMod.Alt | KeyCode.KeyA);

    // Unknown key encodes to 0 regardless of modifiers.
    expect(encodeKeybinding({ ctrl: true }, KeyCode.Unknown)).toBe(0);
  });

  it("formats single keybindings, chords, modifiers, and edge cases", () => {
    expect(
      formatKeybinding(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP, false),
    ).toBe("Ctrl+Shift+P");
    expect(formatKeybinding(KeyMod.CtrlCmd | KeyCode.KeyS, true)).toBe("Cmd+S");
    expect(
      formatKeybinding(
        KeyMod.chord(
          KeyMod.CtrlCmd | KeyCode.KeyK,
          KeyMod.CtrlCmd | KeyCode.KeyC,
        ),
        false,
      ),
    ).toBe("Ctrl+K Ctrl+C");
    expect(
      formatKeybinding(
        KeyMod.chord(
          KeyMod.CtrlCmd | KeyCode.KeyK,
          KeyMod.CtrlCmd | KeyCode.KeyC,
        ),
        true,
      ),
    ).toBe("Cmd+K Cmd+C");
    expect(
      formatKeybinding(KeyMod.WinCtrl | KeyMod.Alt | KeyCode.Delete, false),
    ).toBe("Meta+Alt+Delete");
    expect(
      formatKeybinding(KeyMod.WinCtrl | KeyMod.Alt | KeyCode.Delete, true),
    ).toBe("Ctrl+Alt+Delete");
    expect(formatKeybinding(KeyCode.Meta, false)).toBe("Meta");
    expect(formatKeybinding(KeyCode.Meta, true)).toBe("Cmd");
    expect(formatKeybinding(KeyCode.LeftArrow)).toBe("Left");
    expect(formatKeybinding(KeyCode.Slash)).toBe("/");
    expect(formatKeybinding(KeyCode.Backquote)).toBe("`");

    // Zero or unknown keycode formatting edge cases.
    expect(formatKeybinding(0)).toBe("");
    expect(formatKeybinding(KeyCode.Unknown)).toBe("");
    // Modifier-only first part + empty/unmapped keycode in secondPart.
    expect(formatKeybinding(KeyMod.chord(KeyCode.KeyA, 0x00ff))).toBe("A");
  });
});

describe("ContextKeyService and when-clause evaluator", () => {
  it("manages context keys, typed handles, reset, deletion, and change events", () => {
    const ctx = new ContextKeyService();
    const changed: string[] = [];
    const sub = ctx.onDidChangeContext((k) => changed.push(k));

    const focusKey = ctx.createKey<boolean>("editorTextFocus", false);
    expect(focusKey.get()).toBe(false);
    expect(ctx.getContextValue("editorTextFocus")).toBe(false);
    expect(changed).toEqual(["editorTextFocus"]);

    // Setting same value does not emit again.
    focusKey.set(false);
    expect(changed).toEqual(["editorTextFocus"]);

    focusKey.set(true);
    expect(focusKey.get()).toBe(true);
    expect(changed).toEqual(["editorTextFocus", "editorTextFocus"]);

    focusKey.reset();
    expect(focusKey.get()).toBe(false);
    expect(changed).toHaveLength(3);

    // Setting undefined removes existing key; setting undefined again is a no-op.
    ctx.setContext("editorTextFocus", undefined);
    expect(ctx.getContextValue("editorTextFocus")).toBeUndefined();
    expect(changed).toHaveLength(4);
    ctx.setContext("editorTextFocus", undefined);
    expect(changed).toHaveLength(4);

    sub.dispose();
    ctx.dispose();
    ctx.dispose(); // idempotent

    // Post-dispose writes are ignored.
    ctx.setContext("afterDispose", true);
    expect(ctx.getContextValue("afterDispose")).toBeUndefined();
  });

  it("evaluates boolean, comparison, precedence, parenthesized, and literal when expressions", () => {
    const ctx = new ContextKeyService();
    ctx.setContext("editorTextFocus", true);
    ctx.setContext("editorReadonly", false);
    ctx.setContext("editorLangId", "typescript");
    ctx.setContext("tabCount", 3);
    ctx.setContext("ratio", -1.5);
    ctx.setContext("config.editor.wordWrap", "on");
    ctx.setContext("nullableKey", null);
    ctx.setContext("quotedValue", "it's ok");

    // Empty / null / undefined expressions evaluate to true.
    expect(ctx.evaluateWhen()).toBe(true);
    expect(ctx.evaluateWhen(null)).toBe(true);
    expect(ctx.evaluateWhen("   \t\n  ")).toBe(true);

    // Simple identifiers and negation.
    expect(ctx.evaluateWhen("editorTextFocus")).toBe(true);
    expect(ctx.evaluateWhen("editorReadonly")).toBe(false);
    expect(ctx.evaluateWhen("!editorReadonly")).toBe(true);
    expect(ctx.evaluateWhen("!!editorTextFocus")).toBe(true);
    expect(ctx.evaluateWhen("missingKey")).toBe(false);
    expect(ctx.evaluateWhen("!missingKey")).toBe(true);

    // Equality & inequality with strings (single & double quotes, escapes), numbers, booleans, null, undefined.
    expect(ctx.evaluateWhen("editorLangId == 'typescript'")).toBe(true);
    expect(ctx.evaluateWhen('editorLangId == "javascript"')).toBe(false);
    expect(ctx.evaluateWhen("editorLangId != 'javascript'")).toBe(true);
    expect(ctx.evaluateWhen("quotedValue == 'it\\'s ok'")).toBe(true);
    expect(ctx.evaluateWhen("tabCount == 3")).toBe(true);
    expect(ctx.evaluateWhen("tabCount != 4")).toBe(true);
    expect(ctx.evaluateWhen("ratio == -1.5")).toBe(true);
    expect(ctx.evaluateWhen("editorReadonly == false")).toBe(true);
    expect(ctx.evaluateWhen("editorTextFocus == true")).toBe(true);
    expect(ctx.evaluateWhen("nullableKey == null")).toBe(true);
    expect(ctx.evaluateWhen("missingKey == undefined")).toBe(true);
    expect(ctx.evaluateWhen("config.editor.wordWrap == 'on'")).toBe(true);

    // Precedence: && binds tighter than ||, and parentheses override precedence.
    expect(ctx.evaluateWhen("true || false && false")).toBe(true);
    expect(ctx.evaluateWhen("(true || false) && false")).toBe(false);
    expect(
      ctx.evaluateWhen(
        "editorTextFocus && !editorReadonly && (editorLangId == 'typescript' || editorLangId == 'javascript')",
      ),
    ).toBe(true);
    expect(
      ctx.evaluateWhen("!(editorReadonly || editorLangId == 'python')"),
    ).toBe(true);
    expect(ctx.evaluateWhen("false || false || editorTextFocus")).toBe(true);
  });

  it("safely returns false for malformed when expressions", () => {
    const ctx = new ContextKeyService();
    ctx.setContext("a", true);
    ctx.setContext("b", true);

    expect(ctx.evaluateWhen("a &&")).toBe(false);
    expect(ctx.evaluateWhen("|| a")).toBe(false);
    expect(ctx.evaluateWhen("(a || b")).toBe(false);
    expect(ctx.evaluateWhen("a || b)")).toBe(false);
    expect(ctx.evaluateWhen("()")).toBe(false);
    expect(ctx.evaluateWhen("a == ")).toBe(false);
    expect(ctx.evaluateWhen("a b")).toBe(false);
    expect(ctx.evaluateWhen("'unterminated")).toBe(false);
    expect(ctx.evaluateWhen('"also unterminated\\')).toBe(false);
    expect(ctx.evaluateWhen("a @ b")).toBe(false);
    expect(ctx.evaluateWhen("a & b")).toBe(false);
    expect(ctx.evaluateWhen("a | b")).toBe(false);
    expect(ctx.evaluateWhen("a = b")).toBe(false);
    expect(ctx.evaluateWhen("a == )")).toBe(false);
    expect(ctx.evaluateWhen("(a && )")).toBe(false);
  });
});

describe("CommandRegistry", () => {
  it("registers, executes, queries, emits events, and disposes commands safely", () => {
    const commands = new CommandRegistry();
    const events: { commandId: string; args: readonly unknown[] }[] = [];
    commands.onDidExecuteCommand((e) => events.push(e));

    const dispA = commands.registerCommand("math.add", (a, b) => {
      return (a as number) + (b as number);
    });
    const dispB = commands.registerCommand("noop", () => undefined);

    expect(commands.hasCommand("math.add")).toBe(true);
    expect(commands.hasCommand("missing")).toBe(false);
    expect(commands.getCommandIds()).toEqual(["math.add", "noop"]);

    const sum = commands.executeCommand<number>("math.add", 4, 5);
    expect(sum).toBe(9);
    expect(events).toEqual([{ commandId: "math.add", args: [4, 5] }]);

    // Overwriting a command protects the newer registration from the older disposable.
    const dispA2 = commands.registerCommand("math.add", () => 99);
    dispA.dispose();
    dispA.dispose(); // idempotent
    expect(commands.executeCommand<number>("math.add")).toBe(99);

    dispA2.dispose();
    expect(commands.hasCommand("math.add")).toBe(false);
    dispB.dispose();
    expect(commands.getCommandIds()).toEqual([]);

    // Executing an unregistered command throws FourError("INVALID_APPLICATION_STATE").
    expect(() => commands.executeCommand("unknown.cmd")).toThrowError(
      FourError,
    );
    try {
      commands.executeCommand("unknown.cmd");
    } catch (err) {
      expect(err).toBeInstanceOf(FourError);
      expect((err as FourError).code).toBe("INVALID_APPLICATION_STATE");
    }

    commands.dispose();
    commands.dispose(); // idempotent
    const lateDisp = commands.registerCommand("after.dispose", () => 1);
    lateDisp.dispose();
    expect(commands.hasCommand("after.dispose")).toBe(false);
  });
});

describe("KeybindingService", () => {
  it("resolves single keybindings, args, SceneKeyEvent compatibility, and Mac vs non-Mac", () => {
    const ctx = new ContextKeyService();
    const kb = new KeybindingService();

    const saveKey = KeyMod.CtrlCmd | KeyCode.KeyS;
    const disp = kb.addKeybindingRule({
      keybinding: saveKey,
      command: "file.save",
      args: ["force"],
    });

    // Directly accepts @fourjs/input SceneKeyEvent!
    const sceneEvent = new SceneKeyEvent({
      type: "keydown",
      key: "s",
      code: "KeyS",
      modifiers: { ctrl: true },
      target: null,
    });
    expect(kb.resolveKeyEvent(sceneEvent, ctx, false)).toEqual({
      status: "matched",
      commandId: "file.save",
      args: ["force"],
    });

    // On macOS, Cmd (meta) matches CtrlCmd while Ctrl does not.
    expect(
      kb.resolveKeyEvent(makeKeyEvent("s", { meta: true }, "KeyS"), ctx, true),
    ).toEqual({
      status: "matched",
      commandId: "file.save",
      args: ["force"],
    });
    expect(
      kb.resolveKeyEvent(makeKeyEvent("s", { ctrl: true }, "KeyS"), ctx, true),
    ).toEqual({
      status: "unmatched",
    });

    // Modifier-only and unknown keys are ignored (unmatched).
    expect(
      kb.resolveKeyEvent(
        makeKeyEvent("Control", { ctrl: true }, "ControlLeft"),
        ctx,
      ),
    ).toEqual({
      status: "unmatched",
    });
    expect(
      kb.resolveKeyEvent(
        makeKeyEvent("Shift", { shift: true }, "ShiftLeft"),
        ctx,
      ),
    ).toEqual({
      status: "unmatched",
    });
    expect(
      kb.resolveKeyEvent(makeKeyEvent("Alt", { alt: true }, "AltLeft"), ctx),
    ).toEqual({
      status: "unmatched",
    });
    expect(
      kb.resolveKeyEvent(makeKeyEvent("Meta", { meta: true }, "MetaLeft"), ctx),
    ).toEqual({
      status: "unmatched",
    });
    expect(kb.resolveKeyEvent(makeKeyEvent("Unmapped"), ctx)).toEqual({
      status: "unmatched",
    });

    disp.dispose();
    disp.dispose(); // idempotent
    expect(kb.resolveKeyEvent(sceneEvent, ctx, false)).toEqual({
      status: "unmatched",
    });
  });

  it("enforces weight priority, later registration tie-breaks, when clauses, and command: null unbinding", () => {
    const ctx = new ContextKeyService();
    ctx.setContext("editorFocus", true);
    ctx.setContext("suggestVisible", false);

    const kb = new KeybindingService();
    kb.registerKeybinding(KeyCode.Enter, "editor.newline", "editorFocus", 0);
    kb.registerKeybinding(
      KeyCode.Enter,
      "suggest.accept",
      "suggestVisible",
      10,
    );
    kb.registerKeybinding(
      KeyMod.CtrlCmd | KeyCode.KeyD,
      "editor.first",
      undefined,
      0,
    );
    kb.registerKeybinding(
      KeyMod.CtrlCmd | KeyCode.KeyD,
      "editor.second",
      undefined,
      0,
    );

    // Lower weight active when higher weight's `when` is false.
    expect(kb.resolveKeyEvent(makeKeyEvent("Enter", {}, "Enter"), ctx)).toEqual(
      {
        status: "matched",
        commandId: "editor.newline",
      },
    );

    // Higher weight wins when `when` becomes true.
    ctx.setContext("suggestVisible", true);
    expect(kb.resolveKeyEvent(makeKeyEvent("Enter", {}, "Enter"), ctx)).toEqual(
      {
        status: "matched",
        commandId: "suggest.accept",
      },
    );

    // Same weight: later registration wins.
    expect(
      kb.resolveKeyEvent(makeKeyEvent("d", { ctrl: true }, "KeyD"), ctx),
    ).toEqual({
      status: "matched",
      commandId: "editor.second",
    });

    // `command: null` explicitly unbinds a keybinding.
    const unbind = kb.addKeybindingRule({
      keybinding: KeyMod.CtrlCmd | KeyCode.KeyD,
      command: null,
      weight: 5,
    });
    expect(
      kb.resolveKeyEvent(makeKeyEvent("d", { ctrl: true }, "KeyD"), ctx),
    ).toEqual({
      status: "unmatched",
    });
    expect(kb.lookupKeybindings("editor.second")).toEqual([]);

    unbind.dispose();
    expect(kb.lookupKeybindings("editor.second")).toEqual([
      KeyMod.CtrlCmd | KeyCode.KeyD,
    ]);
    // Both conditional Enter bindings are reported by lookupKeybindings.
    expect(kb.lookupKeybindings("editor.newline")).toEqual([KeyCode.Enter]);
    expect(kb.lookupKeybindings("suggest.accept")).toEqual([KeyCode.Enter]);
  });

  it("handles two-step chords, modifier preservation, completion, Escape cancellation, and non-matching cancellation", () => {
    const ctx = new ContextKeyService();
    const kb = new KeybindingService();

    const chordComment = KeyMod.chord(
      KeyMod.CtrlCmd | KeyCode.KeyK,
      KeyMod.CtrlCmd | KeyCode.KeyC,
    );
    const chordUncomment = KeyMod.chord(
      KeyMod.CtrlCmd | KeyCode.KeyK,
      KeyMod.CtrlCmd | KeyCode.KeyU,
    );

    kb.addKeybindingRule({
      keybinding: chordComment,
      command: "editor.addComment",
      args: ["line"],
    });
    kb.registerKeybinding(chordUncomment, "editor.removeComment");

    // Step 1: Ctrl+K enters chord-pending.
    const step1 = kb.resolveKeyEvent(
      makeKeyEvent("k", { ctrl: true }, "KeyK"),
      ctx,
    );
    expect(step1).toEqual({
      status: "chord-pending",
      pendingChord: KeyMod.CtrlCmd | KeyCode.KeyK,
    });
    expect(kb.getPendingChord()).toBe(KeyMod.CtrlCmd | KeyCode.KeyK);

    // Pressing Ctrl alone while chord is pending must NOT cancel the chord.
    expect(
      kb.resolveKeyEvent(
        makeKeyEvent("Control", { ctrl: true }, "ControlLeft"),
        ctx,
      ),
    ).toEqual({ status: "unmatched" });
    expect(kb.getPendingChord()).toBe(KeyMod.CtrlCmd | KeyCode.KeyK);

    // Step 2: Ctrl+C completes the chord with args.
    expect(
      kb.resolveKeyEvent(makeKeyEvent("c", { ctrl: true }, "KeyC"), ctx),
    ).toEqual({
      status: "matched",
      commandId: "editor.addComment",
      args: ["line"],
    });
    expect(kb.getPendingChord()).toBeNull();

    // Second chord without args.
    kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx);
    expect(
      kb.resolveKeyEvent(makeKeyEvent("u", { ctrl: true }, "KeyU"), ctx),
    ).toEqual({
      status: "matched",
      commandId: "editor.removeComment",
    });

    // Cancellation via plain Escape.
    kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx);
    expect(
      kb.resolveKeyEvent(makeKeyEvent("Escape", {}, "Escape"), ctx),
    ).toEqual({ status: "chord-cancelled" });
    expect(kb.getPendingChord()).toBeNull();

    // Cancellation via non-matching second key.
    kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx);
    expect(
      kb.resolveKeyEvent(makeKeyEvent("x", { ctrl: true }, "KeyX"), ctx),
    ).toEqual({ status: "chord-cancelled" });
    expect(kb.getPendingChord()).toBeNull();

    // Manual clearPendingChord.
    kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx);
    expect(kb.getPendingChord()).not.toBeNull();
    kb.clearPendingChord();
    expect(kb.getPendingChord()).toBeNull();
  });

  it("resolves priority between overlapping single-key and chord rules and chord unbinding", () => {
    const ctx = new ContextKeyService();
    const kb = new KeybindingService();

    const first = KeyMod.CtrlCmd | KeyCode.KeyK;
    const chord = KeyMod.chord(first, KeyCode.KeyC);

    // Single key weight 10 beats chord weight 0.
    const singleDisp = kb.addKeybindingRule({
      keybinding: first,
      command: "single.kill",
      args: [1],
      weight: 10,
    });
    kb.addKeybindingRule({
      keybinding: chord,
      command: "chord.comment",
      weight: 0,
    });

    expect(
      kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx),
    ).toEqual({
      status: "matched",
      commandId: "single.kill",
      args: [1],
    });

    // Replace single key without args and lower weight -> chord wins!
    singleDisp.dispose();
    kb.registerKeybinding(first, "single.low", undefined, -5);
    expect(
      kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx),
    ).toEqual({
      status: "chord-pending",
      pendingChord: first,
    });
    kb.clearPendingChord();

    // High-weight single key without args also matches immediately.
    const singleHigh = kb.registerKeybinding(
      first,
      "single.high",
      undefined,
      50,
    );
    expect(
      kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx),
    ).toEqual({
      status: "matched",
      commandId: "single.high",
    });
    singleHigh.dispose();

    // Unbinding the chord causes the lower-priority single key to match instead.
    const unbindChord = kb.addKeybindingRule({
      keybinding: chord,
      command: null,
      weight: 20,
    });
    // A conditional chord whose `when` is false is also ignored.
    kb.registerKeybinding(
      KeyMod.chord(first, KeyCode.KeyZ),
      "chord.disabled",
      "neverTrue",
      100,
    );
    expect(
      kb.resolveKeyEvent(makeKeyEvent("k", { ctrl: true }, "KeyK"), ctx),
    ).toEqual({
      status: "matched",
      commandId: "single.low",
    });
    unbindChord.dispose();

    // Zero keybinding rule is a no-op; dispose clears all rules and pending state.
    const zeroDisp = kb.addKeybindingRule({ keybinding: 0, command: "noop" });
    zeroDisp.dispose();
    kb.dispose();
    kb.dispose(); // idempotent
    const afterDispose = kb.registerKeybinding(KeyCode.KeyA, "late");
    afterDispose.dispose();
    expect(kb.lookupKeybindings("late")).toEqual([]);
  });
});

describe("ActionRegistry", () => {
  it("removes obsolete shortcuts when an action is replaced", () => {
    const ctx = new ContextKeyService();
    const commands = new CommandRegistry();
    const keybindings = new KeybindingService();
    const actions = new ActionRegistry(commands, keybindings, ctx);
    const id = "editor.custom";
    const first = actions.addAction({
      id,
      label: "First",
      keybindings: [KeyCode.F2],
      run: () => {},
    });
    actions.addAction({
      id,
      label: "Replacement",
      keybindings: [KeyCode.F3],
      run: () => {},
    });
    expect(keybindings.lookupKeybindings(id)).toEqual([KeyCode.F3]);
    first.dispose();
    expect(actions.getAction(id)?.label).toBe("Replacement");
    actions.dispose();
    expect(keybindings.lookupKeybindings(id)).toEqual([]);
    expect(commands.hasCommand(id)).toBe(false);
    commands.dispose();
    keybindings.dispose();
    ctx.dispose();
  });

  it("registers actions with commands, keybindings, preconditions, and cleans up on dispose", async () => {
    const ctx = new ContextKeyService();
    const commands = new CommandRegistry();
    const keybindings = new KeybindingService();
    const actions = new ActionRegistry(commands, keybindings, ctx);

    ctx.setContext("editorTextFocus", true);
    ctx.setContext("editorReadonly", false);

    const invoked: unknown[][] = [];
    const disp = actions.addAction({
      id: "editor.action.formatDocument",
      label: "Format Document",
      alias: "Format Document",
      category: "Format",
      keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF],
      precondition: "!editorReadonly",
      keybindingContext: "editorTextFocus",
      contextMenuGroupId: "1_modification",
      contextMenuOrder: 1.5,
      run: (...args) => {
        invoked.push(args);
      },
    });

    const action = actions.getAction("editor.action.formatDocument");
    expect(action).not.toBeNull();
    expect(action?.label).toBe("Format Document");
    expect(action?.alias).toBe("Format Document");
    expect(action?.category).toBe("Format");
    expect(action?.isSupported()).toBe(true);
    expect(actions.getSupportedActions()).toHaveLength(1);
    expect(actions.getAction("missing")).toBeNull();

    // Keybinding triggers when both precondition and keybindingContext hold.
    const res = keybindings.resolveKeyEvent(
      makeKeyEvent("f", { shift: true, alt: true }, "KeyF"),
      ctx,
    );
    expect(res).toEqual({
      status: "matched",
      commandId: "editor.action.formatDocument",
    });

    // Running via command bus invokes the action handler.
    commands.executeCommand("editor.action.formatDocument", "manual");
    expect(invoked).toEqual([["manual"]]);

    // When keybindingContext is false, action is still supported but keybinding doesn't fire.
    ctx.setContext("editorTextFocus", false);
    expect(action?.isSupported()).toBe(true);
    expect(
      keybindings.resolveKeyEvent(
        makeKeyEvent("f", { shift: true, alt: true }, "KeyF"),
        ctx,
      ),
    ).toEqual({ status: "unmatched" });

    // When precondition becomes false, action is unsupported and run() is a no-op.
    ctx.setContext("editorReadonly", true);
    expect(action?.isSupported()).toBe(false);
    expect(actions.getSupportedActions()).toEqual([]);
    await action?.run("blocked");
    expect(invoked).toEqual([["manual"]]);

    // Disposing the action handle cleans up command, action, and keybindings.
    disp.dispose();
    disp.dispose(); // idempotent
    expect(actions.getAction("editor.action.formatDocument")).toBeNull();
    expect(commands.hasCommand("editor.action.formatDocument")).toBe(false);
    expect(
      keybindings.lookupKeybindings("editor.action.formatDocument"),
    ).toEqual([]);

    // Action without category/alias/keybindingContext/precondition.
    const simpleDisp = actions.addAction({
      id: "editor.simple",
      label: "Simple Action",
      keybindings: [KeyCode.F2],
      run: () => {
        invoked.push(["simple"]);
      },
    });
    expect(actions.getAction("editor.simple")?.alias).toBe("Simple Action");
    expect(actions.getAction("editor.simple")?.category).toBeUndefined();
    await actions.getAction("editor.simple")?.run();
    expect(invoked).toEqual([["manual"], ["simple"]]);

    // Disposing the registry disposes all remaining actions.
    actions.dispose();
    actions.dispose(); // idempotent
    simpleDisp.dispose();
    expect(actions.getAction("editor.simple")).toBeNull();
    expect(commands.hasCommand("editor.simple")).toBe(false);
    expect(keybindings.lookupKeybindings("editor.simple")).toEqual([]);

    // Post-dispose addAction returns no-op disposable.
    const late = actions.addAction({
      id: "late.action",
      label: "Late",
      run: () => {},
    });
    late.dispose();
    expect(actions.getAction("late.action")).toBeNull();
  });
});

describe("CommandPaletteModel", () => {
  it("filters supported actions, ranks fuzzy matches accurately, highlights indices, and executes actions", async () => {
    const ctx = new ContextKeyService();
    const commands = new CommandRegistry();
    const keybindings = new KeybindingService();
    const actions = new ActionRegistry(commands, keybindings, ctx);

    ctx.setContext("canFormat", true);
    ctx.setContext("canRefactor", false);

    const ran: string[] = [];

    actions.addAction({
      id: "cmd.format",
      label: "Format",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF],
      precondition: "canFormat",
      run: () => {
        ran.push("cmd.format");
      },
    });
    actions.addAction({
      id: "cmd.formatDoc",
      label: "Format Document",
      category: "Editor",
      keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF],
      precondition: "canFormat",
      run: () => {
        ran.push("cmd.formatDoc");
      },
    });
    actions.addAction({
      id: "cmd.autoFormat",
      label: "Auto Format",
      run: () => {
        ran.push("cmd.autoFormat");
      },
    });
    actions.addAction({
      id: "cmd.reformat",
      label: "Reformat",
      run: () => {
        ran.push("cmd.reformat");
      },
    });
    actions.addAction({
      id: "cmd.camelCase",
      label: "toggleCamelCase",
      alias: "Switch Naming Style",
      run: () => {
        ran.push("cmd.camelCase");
      },
    });
    actions.addAction({
      id: "cmd.longGap",
      label: "Alpha Beta Gamma Delta Epsilon Zeta",
      run: () => {
        ran.push("cmd.longGap");
      },
    });
    actions.addAction({
      id: "cmd.disabled",
      label: "Refactor Extract",
      precondition: "canRefactor",
      run: () => {
        ran.push("cmd.disabled");
      },
    });

    const palette = new CommandPaletteModel(actions, keybindings, false);

    // Empty query returns all supported actions alphabetically with keybinding hints.
    const all = palette.filter("   ");
    expect(all.map((i) => i.id)).not.toContain("cmd.disabled");
    expect(all.find((i) => i.id === "cmd.format")?.keybindingLabel).toBe(
      "Ctrl+Shift+F",
    );
    expect(all.find((i) => i.id === "cmd.autoFormat")?.keybindingLabel).toBe(
      "",
    );

    // Exact match > exact prefix > word boundary > internal consecutive match.
    const formatResults = palette.filter("format");
    expect(formatResults.map((i) => i.id)).toEqual([
      "cmd.format",
      "cmd.formatDoc",
      "cmd.autoFormat",
      "cmd.reformat",
    ]);
    expect(formatResults[0]?.matchIndices).toEqual([0, 1, 2, 3, 4, 5]);
    expect(formatResults[1]?.matchIndices).toEqual([0, 1, 2, 3, 4, 5]);

    // Word-boundary subsequence match ("fd" -> Format Document [0, 7]).
    const fdResults = palette.filter("fd");
    expect(fdResults[0]?.id).toBe("cmd.formatDoc");
    expect(fdResults[0]?.matchIndices).toEqual([0, 7]);

    // CamelCase boundary match ("tcc" -> toggleCamelCase [0, 6, 11] and starting at camelCase "camel").
    const camelResults = palette.filter("tcc");
    expect(camelResults[0]?.id).toBe("cmd.camelCase");
    expect(camelResults[0]?.matchIndices).toEqual([0, 6, 11]);
    const camelStart = palette.filter("camel");
    expect(camelStart[0]?.id).toBe("cmd.camelCase");
    expect(camelStart[0]?.matchIndices).toEqual([6, 7, 8, 9, 10]);

    // Far-gap DP branch (> 12 chars between matched letters: "az" -> Alpha ... Zeta).
    const farGapResults = palette.filter("az");
    expect(farGapResults.some((i) => i.id === "cmd.longGap")).toBe(true);
    const farItem = farGapResults.find((i) => i.id === "cmd.longGap");
    expect(farItem?.matchIndices).toEqual([0, 31]);

    // Category + label match maps label indices cleanly.
    const catResults = palette.filter("editor doc");
    expect(catResults[0]?.id).toBe("cmd.formatDoc");
    expect(catResults[0]?.matchIndices).toEqual([7, 8, 9]);

    // Alias fallback match when label doesn't match.
    const aliasResults = palette.filter("naming");
    expect(aliasResults.map((i) => i.id)).toEqual(["cmd.camelCase"]);
    expect(aliasResults[0]?.matchIndices).toEqual([]);

    // Mac formatting flag is respected.
    const macPalette = new CommandPaletteModel(actions, keybindings, true);
    expect(macPalette.filter("format")[0]?.keybindingLabel).toBe("Cmd+Shift+F");

    // Non-matching query returns empty array.
    expect(palette.filter("zzzzzzzzzz")).toEqual([]);

    // Execute runs the registered action; unknown id throws FourError.
    await palette.execute("cmd.format");
    expect(ran).toEqual(["cmd.format"]);

    expect(() => palette.execute("cmd.unknown")).toThrowError(FourError);
    try {
      await palette.execute("cmd.unknown");
    } catch (err) {
      expect((err as FourError).code).toBe("INVALID_APPLICATION_STATE");
    }
  });

  it("uses shorter label and deterministic tie-breakers when fuzzy scores tie", () => {
    const ctx = new ContextKeyService();
    const commands = new CommandRegistry();
    const keybindings = new KeybindingService();
    const actions = new ActionRegistry(commands, keybindings, ctx);

    actions.addAction({ id: "b", label: "Save As", run: () => {} });
    actions.addAction({ id: "a", label: "Save All", run: () => {} });
    actions.addAction({ id: "c2", label: "Copy", run: () => {} });
    actions.addAction({ id: "c1", label: "Copy", run: () => {} });

    const palette = new CommandPaletteModel(actions, keybindings);

    // "Save As" (7) beats "Save All" (8) on identical prefix score for "save".
    const saveMatches = palette.filter("save");
    expect(saveMatches.map((i) => i.label)).toEqual(["Save As", "Save All"]);

    // Identical score & label break ties deterministically by id.
    const copyMatches = palette.filter("copy");
    expect(copyMatches.map((i) => i.id)).toEqual(["c1", "c2"]);
  });
});
