/**
 * Command bus, two-step chord keybinding service, action registry, and command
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

import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";

import type { ContextKeyService } from "./context-keys.js";
import {
  KeyCode,
  decodeKeybinding,
  encodeKeybinding,
  formatKeybinding,
  isModifierKeyCode,
  keyCodeFromKey,
} from "./keycodes.js";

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
   * Throws a `FourError` with code `"INVALID_APPLICATION_STATE"` if no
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

function toMatchedResolution(
  commandId: string,
  args: readonly unknown[] | undefined,
): KeybindingResolution {
  return args !== undefined
    ? { status: "matched", commandId, args }
    : { status: "matched", commandId };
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
        return toMatchedResolution(winningChord.command, winningChord.args);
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
      return toMatchedResolution(winningSingle.command, winningSingle.args);
    }

    if (bestChord !== null) {
      this.#pendingChord = part;
      return { status: "chord-pending", pendingChord: part };
    }

    if (winningSingle && winningSingle.command !== null) {
      return toMatchedResolution(winningSingle.command, winningSingle.args);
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
  /** Optional context menu group identifier. */
  readonly contextMenuGroupId?: string;
  /** Optional sort order within {@link contextMenuGroupId}. */
  readonly contextMenuOrder?: number;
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

    // A replacement owns its own shortcuts. Retire the previous action
    // before installing its command so the old keys cannot invoke the new one.
    this.#actions.get(descriptor.id)?.handle.dispose();

    const isSupported = (): boolean =>
      this.#contextKeys.evaluateWhen(descriptor.precondition);

    const action: IEditorAction = {
      id: descriptor.id,
      label: descriptor.label,
      alias: descriptor.alias ?? descriptor.label,
      ...(descriptor.category !== undefined
        ? { category: descriptor.category }
        : {}),
      ...(descriptor.contextMenuGroupId !== undefined
        ? { contextMenuGroupId: descriptor.contextMenuGroupId }
        : {}),
      ...(descriptor.contextMenuOrder !== undefined
        ? { contextMenuOrder: descriptor.contextMenuOrder }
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
   * Throws a `FourError` with code `"INVALID_APPLICATION_STATE"` if no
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
