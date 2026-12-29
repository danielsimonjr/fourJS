/**
 * Monarch-style syntax tokenizer, incremental line-state cache, built-in
 * language grammars, and LSP/Monaco semantic tokens overlay controller for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. The Monarch grammar
 * schema, sticky state-stack tokenization engine, incremental line-state
 * convergence caching, and 5-integer semantic token delta encoding are
 * inspired by the MIT-licensed Monaco Editor / VS Code tokenization
 * architecture.
 */

import type { ITextModel } from "./text-model.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IModelContentChangedEvent,
} from "./types.js";

/** Maximum zero-width state transitions allowed at a single character offset. */
const MAX_ZERO_WIDTH_STEPS = 64;

/** Number of `uint32` elements encoding a single LSP/Monaco semantic token. */
const SEMANTIC_TOKEN_STRIDE = 5;

/** ASCII line feed character code (`'\n'`). */
const CHAR_LF = 10;

// ---------------------------------------------------------------------------
// Monarch Grammar Schema
// ---------------------------------------------------------------------------

/**
 * Bracket delimiter definition within a Monarch language grammar.
 */
export interface IMonarchLanguageBracket {
  /** Opening delimiter sequence (e.g. `"{"`). */
  readonly open: string;
  /** Closing delimiter sequence (e.g. `"}"`). */
  readonly close: string;
  /** Token type assigned when matched via `"@brackets"` (e.g. `"delimiter.curly"`). */
  readonly token: string;
}

/**
 * Object form of a Monarch rule action supporting token emission, state-stack
 * transitions, case dispatch, rewind (`goBack`), and embedded language hints.
 */
export interface IMonarchLanguageActionObject {
  /** Token type emitted for the matched text (e.g. `"keyword"`, `"string"`, `""`). */
  readonly token?: string;
  /** State transition (`"@push"`, `"@pop"`, `"@popall"`, `"@stateName"`, or `"stateName"`). */
  readonly next?: string;
  /** Replaces the entire state stack with the target state name. */
  readonly switchTo?: string;
  /** Rewinds the scanning offset by this many characters after matching. */
  readonly goBack?: number;
  /** Optional bracket direction hint (`"@open"` or `"@close"`). */
  readonly bracket?: "@open" | "@close";
  /** Case dispatch map keyed by `@listName`, `@default`, exact literal, or regex patterns. */
  readonly cases?: Readonly<Record<string, IMonarchLanguageAction>>;
  /** Optional embedded language switch (`"@pop"` restores the outer language). */
  readonly nextEmbedded?: string;
  /** Optional diagnostic log text attached to a rule (no-op at runtime). */
  readonly log?: string;
}

/**
 * Action associated with a Monarch tokenizer rule: a token string, a detailed
 * {@link IMonarchLanguageActionObject}, or an array of actions corresponding to
 * capture groups in the rule's regular expression.
 */
export type IMonarchLanguageAction =
  string | IMonarchLanguageActionObject | readonly IMonarchLanguageAction[];

/**
 * Single rule inside a Monarch tokenizer state: an `{ include }` directive, a
 * `[pattern, action]` pair, or a `[pattern, action, nextState]` triple.
 */
export type IMonarchLanguageRule =
  | {
      /** Name of another tokenizer state to inline (with optional leading `@`). */
      readonly include: string;
    }
  | readonly [RegExp | string, IMonarchLanguageAction]
  | readonly [RegExp | string, IMonarchLanguageAction, string];

/**
 * Monaco-compatible Monarch language definition describing states, rules,
 * keyword/operator tables, regex helpers, and token formatting options.
 */
export interface IMonarchLanguage {
  /** Fallback token type emitted when no rule matches or loop protection advances. */
  readonly defaultToken?: string;
  /** Whether rule matching and case lookups are case-insensitive. */
  readonly ignoreCase?: boolean;
  /** Postfix appended to non-empty emitted token types (e.g. `".ts"`). */
  readonly tokenPostfix?: string;
  /** Initial tokenizer state name. Defaults to `"root"`. */
  readonly start?: string;
  /** Keyword table referenced via `@keywords` in `cases`. */
  readonly keywords?: readonly string[];
  /** Type keyword table referenced via `@typeKeywords` in `cases`. */
  readonly typeKeywords?: readonly string[];
  /** Operator table referenced via `@operators` in `cases`. */
  readonly operators?: readonly string[];
  /** Symbol character class referenced via `@symbols` in rule patterns. */
  readonly symbols?: RegExp;
  /** Escape sequence pattern referenced via `@escapes` in rule patterns. */
  readonly escapes?: RegExp;
  /** Bracket definitions referenced via `"@brackets"`. */
  readonly brackets?: readonly IMonarchLanguageBracket[];
  /** Map from tokenizer state names to ordered rule lists. */
  readonly tokenizer: Readonly<Record<string, readonly IMonarchLanguageRule[]>>;
  /** Additional custom language attributes referenced via `@key` in patterns or `cases`. */
  readonly [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Token Output & State Interfaces
// ---------------------------------------------------------------------------

/**
 * Single coalesced token span on a tokenized line.
 */
export interface LineToken {
  /** Zero-based UTF-16 character offset within the line. */
  readonly offset: number;
  /** Dot-separated token type identifier (e.g. `"keyword.ts"`, `"comment.js"`, `""`). */
  readonly type: string;
  /** Language identifier active for this token. */
  readonly language: string;
}

/**
 * Immutable line-boundary state passed from one tokenized line to the next.
 */
export interface ITokenizationState {
  /** Returns an independent copy of this tokenization state. */
  clone(): ITokenizationState;
  /** Returns `true` if `other` represents an identical tokenization state. */
  equals(other: ITokenizationState): boolean;
}

/**
 * Result produced by tokenizing a single line of text.
 */
export interface ITokenizeLineResult {
  /** Sorted, non-overlapping, coalesced tokens for the line. */
  readonly tokens: readonly LineToken[];
  /** End-of-line tokenization state to pass to the following line. */
  readonly endState: ITokenizationState;
}

/**
 * Provider capable of stateful line-by-line syntax tokenization.
 */
export interface ITokensProvider {
  /** Returns the initial state before line 1. */
  getInitialState(): ITokenizationState;
  /** Tokenizes `line` starting from `state` and returns tokens plus the new end state. */
  tokenize(line: string, state: ITokenizationState): ITokenizeLineResult;
}

/**
 * Immutable Monarch tokenization state holding a stack of active state names
 * and an optional embedded language identifier.
 */
export class MonarchState implements ITokenizationState {
  /** Immutable stack of Monarch state names from bottom to top. */
  readonly stack: readonly string[];

  /** Active embedded language identifier, or `null` when in the root language. */
  readonly embeddedLanguage: string | null;

  /**
   * Creates a new immutable {@link MonarchState}.
   */
  constructor(
    stack: readonly string[],
    embeddedLanguage: string | null = null,
  ) {
    this.stack =
      stack.length > 0 ? Object.freeze([...stack]) : Object.freeze(["root"]);
    this.embeddedLanguage = embeddedLanguage;
  }

  /**
   * Name of the active state at the top of the stack.
   */
  get currentState(): string {
    return this.stack[this.stack.length - 1];
  }

  /**
   * Returns a new state with `stateName` pushed onto the top of the stack.
   */
  push(stateName: string): MonarchState {
    return new MonarchState([...this.stack, stateName], this.embeddedLanguage);
  }

  /**
   * Returns a new state with the top state removed (preserving the bottom state
   * when the stack has length 1).
   */
  pop(): MonarchState {
    if (this.stack.length <= 1) {
      return this;
    }
    return new MonarchState(
      this.stack.slice(0, this.stack.length - 1),
      this.embeddedLanguage,
    );
  }

  /**
   * Returns a new state containing only the bottom state on the stack.
   */
  popAll(): MonarchState {
    if (this.stack.length <= 1) {
      return this;
    }
    return new MonarchState([this.stack[0]], this.embeddedLanguage);
  }

  /**
   * Returns a new state replacing the entire stack with `[stateName]`.
   */
  switchTo(stateName: string): MonarchState {
    if (this.stack.length === 1 && this.stack[0] === stateName) {
      return this;
    }
    return new MonarchState([stateName], this.embeddedLanguage);
  }

  /**
   * Returns a new state with the embedded language updated.
   */
  withEmbedded(embeddedLanguage: string | null): MonarchState {
    if (this.embeddedLanguage === embeddedLanguage) {
      return this;
    }
    return new MonarchState(this.stack, embeddedLanguage);
  }

  /**
   * Returns a copy of this state.
   */
  clone(): MonarchState {
    return new MonarchState(this.stack, this.embeddedLanguage);
  }

  /**
   * Tests whether `other` is a {@link MonarchState} with an identical state
   * stack and embedded language.
   */
  equals(other: ITokenizationState): boolean {
    if (this === other) {
      return true;
    }
    if (!(other instanceof MonarchState)) {
      return false;
    }
    if (this.embeddedLanguage !== other.embeddedLanguage) {
      return false;
    }
    if (this.stack.length !== other.stack.length) {
      return false;
    }
    for (let i = 0; i < this.stack.length; i++) {
      if (this.stack[i] !== other.stack[i]) {
        return false;
      }
    }
    return true;
  }
}

// ---------------------------------------------------------------------------
// Compiled Monarch Internal Types & Helpers
// ---------------------------------------------------------------------------

interface CompiledCaseEntry {
  readonly kind: "default" | "eos" | "wordSet" | "regex" | "literal";
  readonly wordSet?: ReadonlySet<string>;
  readonly regex?: RegExp;
  readonly literal?: string;
  readonly action: CompiledAction;
}

interface CompiledAction {
  readonly kind: "simple" | "cases" | "group";
  readonly token?: string;
  readonly next?: string;
  readonly switchTo?: string;
  readonly goBack?: number;
  readonly nextEmbedded?: string;
  readonly cases?: readonly CompiledCaseEntry[];
  readonly group?: readonly CompiledAction[];
}

interface CompiledRule {
  readonly regex: RegExp;
  readonly action: CompiledAction;
}

function stripLeadingAt(name: string): string {
  return name.startsWith("@") ? name.slice(1) : name;
}

function isIncludeRule(
  rule: IMonarchLanguageRule,
): rule is { readonly include: string } {
  return !Array.isArray(rule);
}

function isActionArray(
  action: IMonarchLanguageAction,
): action is readonly IMonarchLanguageAction[] {
  return Array.isArray(action);
}

function isStringArray(value: unknown): value is readonly string[] {
  if (!Array.isArray(value)) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== "string") {
      return false;
    }
  }
  return true;
}

function buildPatternMap(language: IMonarchLanguage): Map<string, string> {
  const raw = new Map<string, string>();
  for (const key of Object.keys(language)) {
    if (
      key === "tokenizer" ||
      key === "defaultToken" ||
      key === "tokenPostfix" ||
      key === "start" ||
      key === "ignoreCase" ||
      key === "brackets"
    ) {
      continue;
    }
    const val = language[key];
    if (val instanceof RegExp) {
      raw.set(key, val.source);
    } else if (typeof val === "string") {
      raw.set(key, val);
    }
  }
  return raw;
}

function buildWordSets(
  language: IMonarchLanguage,
  ignoreCase: boolean,
): Map<string, ReadonlySet<string>> {
  const sets = new Map<string, ReadonlySet<string>>();
  for (const key of Object.keys(language)) {
    if (key === "tokenizer" || key === "brackets") {
      continue;
    }
    const val = language[key];
    if (isStringArray(val)) {
      const set = new Set<string>();
      for (const item of val) {
        set.add(ignoreCase ? item.toLowerCase() : item);
      }
      sets.set(key, set);
    }
  }
  return sets;
}

function expandPatternReferences(
  source: string,
  patterns: ReadonlyMap<string, string>,
  visiting: Set<string>,
): string {
  let out = "";
  let inCharClass = false;
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      // Preserve escape sequences verbatim so \@ is not expanded.
      out += source.slice(i, i + 2);
      i += 2;
      continue;
    }

    if (ch === "[" && !inCharClass) {
      inCharClass = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "]" && inCharClass) {
      inCharClass = false;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "@") {
      let end = i + 1;
      while (end < source.length && /[a-zA-Z0-9_]/.test(source[end])) {
        end++;
      }
      const key = source.slice(i + 1, end);
      const target = key.length > 0 ? patterns.get(key) : undefined;
      if (target !== undefined && !visiting.has(key)) {
        visiting.add(key);
        const expanded = expandPatternReferences(target, patterns, visiting);
        visiting.delete(key);
        out += inCharClass ? expanded : `(?:${expanded})`;
        i = end;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function compileStickyRegex(
  pattern: RegExp | string,
  patterns: ReadonlyMap<string, string>,
  ignoreCase: boolean,
): RegExp {
  const rawSource = pattern instanceof RegExp ? pattern.source : pattern;
  const expanded = expandPatternReferences(rawSource, patterns, new Set());
  let flags = "y";
  if (ignoreCase || (pattern instanceof RegExp && pattern.ignoreCase)) {
    flags += "i";
  }
  if (pattern instanceof RegExp && pattern.unicode) {
    flags += "u";
  }
  return new RegExp(expanded, flags);
}

// ---------------------------------------------------------------------------
// MonarchTokenizer
// ---------------------------------------------------------------------------

/**
 * Compiled Monarch syntax tokenizer implementing {@link ITokensProvider}.
 *
 * Compiles an {@link IMonarchLanguage} once at construction time (expanding
 * `{ include }` directives safely against cycles, interpolating `@key` pattern
 * references, compiling sticky `y`-flag regular expressions, and indexing
 * `cases` tables) for fast, deterministic line-by-line tokenization.
 */
export class MonarchTokenizer implements ITokensProvider {
  /** Language identifier assigned to emitted {@link LineToken}s. */
  readonly languageId: string;

  readonly #startState: string;
  readonly #defaultToken: string;
  readonly #ignoreCase: boolean;
  readonly #tokenPostfix: string;
  readonly #bracketTokens: ReadonlyMap<string, string>;
  readonly #compiledStates: ReadonlyMap<string, readonly CompiledRule[]>;

  /**
   * Compiles `language` into a reusable {@link MonarchTokenizer}.
   */
  constructor(languageId: string, language: IMonarchLanguage) {
    this.languageId = languageId;
    this.#startState = language.start ?? "root";
    this.#defaultToken = language.defaultToken ?? "";
    this.#ignoreCase = language.ignoreCase ?? false;
    this.#tokenPostfix = language.tokenPostfix ?? "";

    const bracketMap = new Map<string, string>();
    if (language.brackets) {
      for (const b of language.brackets) {
        bracketMap.set(b.open, b.token);
        bracketMap.set(b.close, b.token);
      }
    }
    this.#bracketTokens = bracketMap;

    const patterns = buildPatternMap(language);
    const wordSets = buildWordSets(language, this.#ignoreCase);

    const states = new Map<string, readonly CompiledRule[]>();
    for (const stateName of Object.keys(language.tokenizer)) {
      const flattened = this.#flattenStateRules(
        language,
        stateName,
        new Set<string>([stateName]),
      );
      const compiled: CompiledRule[] = [];
      for (const tuple of flattened) {
        const regex = compileStickyRegex(
          tuple.pattern,
          patterns,
          this.#ignoreCase,
        );
        const action = this.#compileAction(
          tuple.action,
          tuple.nextState,
          patterns,
          wordSets,
        );
        compiled.push({ regex, action });
      }
      states.set(stateName, compiled);
    }
    this.#compiledStates = states;
  }

  /**
   * Returns the initial {@link MonarchState} positioned at the grammar's start
   * state (default `"root"`).
   */
  getInitialState(): MonarchState {
    return new MonarchState([this.#startState], null);
  }

  /**
   * Tokenizes a single line of text starting from `state` and returns coalesced
   * non-overlapping {@link LineToken}s plus the resulting end-of-line state.
   */
  tokenize(line: string, state: ITokenizationState): ITokenizeLineResult {
    let currentState =
      state instanceof MonarchState ? state : this.getInitialState();
    const tokens: LineToken[] = [];

    if (line.length === 0) {
      return { tokens, endState: currentState.clone() };
    }

    let pos = 0;
    let zeroWidthSteps = 0;

    while (pos < line.length) {
      const rules =
        this.#compiledStates.get(currentState.currentState) ??
        this.#compiledStates.get(this.#startState) ??
        [];

      let matched = false;
      for (let r = 0; r < rules.length; r++) {
        const rule = rules[r];
        rule.regex.lastIndex = pos;
        const match = rule.regex.exec(line);
        if (!match) {
          continue;
        }

        matched = true;
        const prevPos = pos;
        const prevState = currentState;

        const outcome = this.#executeAction(
          rule.action,
          match,
          pos,
          line.length,
          currentState,
          tokens,
        );
        currentState = outcome.state;
        pos = outcome.nextPos;

        if (pos === prevPos) {
          // Guard against zero-length loops (either identical state or cycle).
          zeroWidthSteps++;
          if (
            currentState.equals(prevState) ||
            zeroWidthSteps > MAX_ZERO_WIDTH_STEPS
          ) {
            this.#pushToken(
              tokens,
              pos,
              1,
              this.#formatToken(this.#defaultToken, match, currentState),
              currentState,
            );
            pos = prevPos + 1;
            zeroWidthSteps = 0;
          }
        } else {
          zeroWidthSteps = 0;
        }
        break;
      }

      if (!matched) {
        this.#pushToken(
          tokens,
          pos,
          1,
          this.#formatToken(this.#defaultToken, null, currentState),
          currentState,
        );
        pos += 1;
        zeroWidthSteps = 0;
      }
    }

    return { tokens, endState: currentState };
  }

  #flattenStateRules(
    language: IMonarchLanguage,
    stateName: string,
    visiting: Set<string>,
  ): {
    readonly pattern: RegExp | string;
    readonly action: IMonarchLanguageAction;
    readonly nextState?: string;
  }[] {
    const rawRules = language.tokenizer[stateName];
    const out: {
      readonly pattern: RegExp | string;
      readonly action: IMonarchLanguageAction;
      readonly nextState?: string;
    }[] = [];

    for (let i = 0; i < rawRules.length; i++) {
      const rule = rawRules[i];
      if (isIncludeRule(rule)) {
        const target = stripLeadingAt(rule.include);
        if (!visiting.has(target) && language.tokenizer[target]) {
          visiting.add(target);
          const nested = this.#flattenStateRules(language, target, visiting);
          visiting.delete(target);
          for (let j = 0; j < nested.length; j++) {
            out.push(nested[j]);
          }
        }
      } else if (rule.length === 3) {
        out.push({ pattern: rule[0], action: rule[1], nextState: rule[2] });
      } else {
        out.push({ pattern: rule[0], action: rule[1] });
      }
    }

    return out;
  }

  #compileAction(
    action: IMonarchLanguageAction,
    nextState: string | undefined,
    patterns: ReadonlyMap<string, string>,
    wordSets: ReadonlyMap<string, ReadonlySet<string>>,
  ): CompiledAction {
    if (typeof action === "string") {
      return {
        kind: "simple",
        token: action,
        next: nextState,
      };
    }

    if (isActionArray(action)) {
      const group: CompiledAction[] = [];
      for (let i = 0; i < action.length; i++) {
        group.push(
          this.#compileAction(action[i], undefined, patterns, wordSets),
        );
      }
      return {
        kind: "group",
        group,
        next: nextState,
      };
    }

    const obj = action;
    const effectiveNext = obj.next ?? nextState;

    if (obj.cases) {
      const entries: CompiledCaseEntry[] = [];
      for (const caseKey of Object.keys(obj.cases)) {
        const compiledTarget = this.#compileAction(
          obj.cases[caseKey],
          undefined,
          patterns,
          wordSets,
        );
        entries.push(
          this.#compileCaseEntry(caseKey, compiledTarget, patterns, wordSets),
        );
      }
      return {
        kind: "cases",
        cases: entries,
        next: effectiveNext,
        switchTo: obj.switchTo,
        goBack: obj.goBack,
        nextEmbedded: obj.nextEmbedded,
      };
    }

    return {
      kind: "simple",
      token: obj.token,
      next: effectiveNext,
      switchTo: obj.switchTo,
      goBack: obj.goBack,
      nextEmbedded: obj.nextEmbedded,
    };
  }

  #compileCaseEntry(
    caseKey: string,
    action: CompiledAction,
    patterns: ReadonlyMap<string, string>,
    wordSets: ReadonlyMap<string, ReadonlySet<string>>,
  ): CompiledCaseEntry {
    if (caseKey === "@default") {
      return { kind: "default", action };
    }
    if (caseKey === "@eos") {
      return { kind: "eos", action };
    }
    if (caseKey.startsWith("@")) {
      const prop = caseKey.slice(1);
      const set = wordSets.get(prop);
      if (set) {
        return { kind: "wordSet", wordSet: set, action };
      }
      const pat = patterns.get(prop);
      if (pat !== undefined) {
        const expanded = expandPatternReferences(pat, patterns, new Set());
        return {
          kind: "regex",
          regex: new RegExp(`^(?:${expanded})$`, this.#ignoreCase ? "i" : ""),
          action,
        };
      }
    }

    try {
      const expanded = expandPatternReferences(caseKey, patterns, new Set());
      const regex = new RegExp(
        `^(?:${expanded})$`,
        this.#ignoreCase ? "i" : "",
      );
      return { kind: "regex", regex, action };
    } catch {
      return {
        kind: "literal",
        literal: this.#ignoreCase ? caseKey.toLowerCase() : caseKey,
        action,
      };
    }
  }

  #executeAction(
    action: CompiledAction,
    match: RegExpExecArray,
    pos: number,
    lineLength: number,
    state: MonarchState,
    tokens: LineToken[],
  ): { readonly state: MonarchState; readonly nextPos: number } {
    const fullLen = match[0].length;

    if (action.kind === "group" && action.group) {
      let currentState = state;
      let localCursor = 0;

      for (let i = 0; i < action.group.length; i++) {
        const groupText = match[i + 1];
        if (groupText === undefined) {
          continue;
        }
        const startOffset = Math.max(
          localCursor,
          match[0].indexOf(groupText, localCursor),
        );

        if (startOffset > localCursor) {
          this.#pushToken(
            tokens,
            pos + localCursor,
            startOffset - localCursor,
            this.#formatToken(this.#defaultToken, match, currentState),
            currentState,
          );
        }

        const sub = this.#executeSpanAction(
          action.group[i],
          groupText,
          match,
          pos + startOffset,
          lineLength,
          currentState,
          tokens,
        );
        currentState = sub.state;
        localCursor = startOffset + groupText.length;
      }

      if (localCursor < fullLen) {
        this.#pushToken(
          tokens,
          pos + localCursor,
          fullLen - localCursor,
          this.#formatToken(this.#defaultToken, match, currentState),
          currentState,
        );
      }

      if (action.next !== undefined) {
        currentState = this.#applyTransition(
          currentState,
          action.next,
          undefined,
          undefined,
        );
      }

      return { state: currentState, nextPos: pos + fullLen };
    }

    return this.#executeSpanAction(
      action,
      match[0],
      match,
      pos,
      lineLength,
      state,
      tokens,
    );
  }

  #executeSpanAction(
    action: CompiledAction,
    text: string,
    match: RegExpExecArray,
    pos: number,
    lineLength: number,
    state: MonarchState,
    tokens: LineToken[],
  ): { readonly state: MonarchState; readonly nextPos: number } {
    let resolved = action;
    let outerNext = action.next;
    let outerSwitchTo = action.switchTo;
    let outerGoBack = action.goBack;
    let outerEmbedded = action.nextEmbedded;

    if (action.kind === "cases" && action.cases) {
      const matchedCase = this.#matchCase(
        action.cases,
        text,
        pos + text.length >= lineLength,
      );
      if (matchedCase) {
        resolved = matchedCase;
      } else {
        const nextState = this.#applyTransition(
          state,
          outerNext,
          outerSwitchTo,
          outerEmbedded,
        );
        const advance = this.#computeAdvance(text.length, outerGoBack);
        this.#pushToken(
          tokens,
          pos,
          advance,
          this.#formatToken(this.#defaultToken, match, state),
          state,
        );
        return { state: nextState, nextPos: pos + advance };
      }
      outerNext = resolved.next ?? outerNext;
      outerSwitchTo = resolved.switchTo ?? outerSwitchTo;
      outerGoBack = resolved.goBack ?? outerGoBack;
      outerEmbedded = resolved.nextEmbedded ?? outerEmbedded;
    }

    const advance = this.#computeAdvance(text.length, outerGoBack);
    const rawToken =
      resolved.token !== undefined ? resolved.token : this.#defaultToken;
    const formatted = this.#formatToken(rawToken, match, state, text);

    this.#pushToken(tokens, pos, advance, formatted, state);

    const nextState = this.#applyTransition(
      state,
      outerNext,
      outerSwitchTo,
      outerEmbedded,
    );

    return { state: nextState, nextPos: pos + advance };
  }

  #matchCase(
    entries: readonly CompiledCaseEntry[],
    text: string,
    atEos: boolean,
  ): CompiledAction | null {
    const lookup = this.#ignoreCase ? text.toLowerCase() : text;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.kind === "default") {
        return entry.action;
      }
      if (entry.kind === "eos") {
        if (atEos) {
          return entry.action;
        }
        continue;
      }
      if (entry.kind === "wordSet" && entry.wordSet) {
        if (entry.wordSet.has(lookup)) {
          return entry.action;
        }
        continue;
      }
      if (entry.kind === "regex" && entry.regex) {
        if (entry.regex.test(text)) {
          return entry.action;
        }
        continue;
      }
      if (entry.literal !== undefined && lookup === entry.literal) {
        return entry.action;
      }
    }
    return null;
  }

  #computeAdvance(matchLen: number, goBack: number | undefined): number {
    if (goBack === undefined || goBack <= 0) {
      return matchLen;
    }
    return Math.max(0, matchLen - Math.floor(goBack));
  }

  #applyTransition(
    state: MonarchState,
    next: string | undefined,
    switchTo: string | undefined,
    nextEmbedded: string | undefined,
  ): MonarchState {
    let result = state;

    if (switchTo !== undefined && switchTo.length > 0) {
      result = result.switchTo(stripLeadingAt(switchTo));
    } else if (next !== undefined && next.length > 0) {
      if (next === "@push") {
        result = result.push(result.currentState);
      } else if (next === "@pop") {
        result = result.pop();
      } else if (next === "@popall") {
        result = result.switchTo(this.#startState);
      } else {
        result = result.push(stripLeadingAt(next));
      }
    }

    if (nextEmbedded !== undefined && nextEmbedded.length > 0) {
      result =
        nextEmbedded === "@pop"
          ? result.withEmbedded(null)
          : result.withEmbedded(nextEmbedded);
    }

    return result;
  }

  #formatToken(
    rawToken: string,
    match: RegExpExecArray | null,
    state: MonarchState,
    spanText?: string,
  ): string {
    let token = rawToken;
    if (token === "@brackets") {
      const key = spanText ?? "";
      token = this.#bracketTokens.get(key) ?? "delimiter.bracket";
    }

    if (match && token.includes("$")) {
      token = token.replace(/\$(\d+|S0)/g, (_whole, ref: string) => {
        if (ref === "S0") {
          return state.currentState;
        }
        const idx = Number(ref);
        return match[idx] ?? "";
      });
    }

    if (token.length === 0) {
      return "";
    }

    if (this.#tokenPostfix.length > 0 && !token.endsWith(this.#tokenPostfix)) {
      return `${token}${this.#tokenPostfix}`;
    }

    return token;
  }

  #pushToken(
    tokens: LineToken[],
    offset: number,
    length: number,
    type: string,
    state: MonarchState,
  ): void {
    if (length <= 0) {
      return;
    }
    const language = state.embeddedLanguage ?? this.languageId;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === type && prev.language === language) {
      return;
    }
    tokens.push({ offset, type, language });
  }
}

// ---------------------------------------------------------------------------
// Incremental Line-State Cache (TokenizationController)
// ---------------------------------------------------------------------------

/**
 * Inclusive 1-based line range reported by {@link ITokensChangedEvent}.
 */
export interface ITokensChangedRange {
  /** 1-based inclusive starting line number whose tokens changed. */
  readonly fromLineNumber: number;
  /** 1-based inclusive ending line number whose tokens changed. */
  readonly toLineNumber: number;
}

/**
 * Event payload fired when cached tokenization changes for one or more line ranges.
 */
export interface ITokensChangedEvent {
  /** Line ranges whose tokens were updated or invalidated. */
  readonly ranges: readonly ITokensChangedRange[];
}

/**
 * Diagnostic summary returned by {@link TokenizationController.revalidateFrom}.
 */
export interface RevalidationResult {
  /** 1-based first line actually tokenized during this call. */
  readonly fromLineNumber: number;
  /** 1-based last line tokenized during this call (less than `fromLineNumber` if none). */
  readonly toLineNumber: number;
  /** Total number of lines tokenized during this call. */
  readonly linesTokenized: number;
  /** `true` if tokenization converged with previously cached state or reached EOF. */
  readonly converged: boolean;
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === CHAR_LF) {
      count++;
    }
  }
  return count;
}

/**
 * Incremental line-state tokenization cache bound to an {@link ITextModel}.
 *
 * Tracks cached line tokens, line end states, dirty flags, and a
 * `validUpToLine` watermark. Edits shift cached entries across line insertions
 * and deletions, mark affected lines dirty, and stop re-tokenizing immediately
 * once a re-tokenized line's end state equals its previously cached end state.
 */
export class TokenizationController implements EditorDisposable {
  readonly #model: ITextModel;
  #provider: ITokensProvider | null;
  #lineTokens: (readonly LineToken[] | null)[] = [];
  #lineEndStates: (ITokenizationState | null)[] = [];
  #lineDirty: boolean[] = [];
  #validUpToLine = 0;
  #disposed = false;
  readonly #modelSubscription: EditorDisposable;
  readonly #onDidChangeTokens = new EventSignal<ITokensChangedEvent>();

  /** Event fired whenever tokenized line ranges change or are invalidated. */
  readonly onDidChangeTokens: IEvent<ITokensChangedEvent> =
    this.#onDidChangeTokens.event;

  /**
   * Creates an incremental tokenization controller observing `model`.
   */
  constructor(model: ITextModel, provider: ITokensProvider | null = null) {
    this.#model = model;
    this.#provider = provider;
    this.#resetCache(model.getLineCount());
    this.#modelSubscription = model.onDidChangeContent((event) => {
      this.#handleModelChange(event);
    });
  }

  /**
   * 1-based line number watermark up to which all lines (`1..validUpToLine`)
   * have up-to-date cached tokens and end states.
   */
  get validUpToLine(): number {
    return this.#validUpToLine;
  }

  /**
   * Replaces the active {@link ITokensProvider}, clears all cached lines, and
   * emits {@link onDidChangeTokens} for the full document.
   */
  setTokensProvider(provider: ITokensProvider | null): void {
    if (this.#disposed) {
      return;
    }
    this.#provider = provider;
    const lineCount = this.#model.getLineCount();
    this.#resetCache(lineCount);
    this.#onDidChangeTokens.fire({
      ranges: [{ fromLineNumber: 1, toLineNumber: lineCount }],
    });
  }

  /**
   * Returns cached tokens for 1-based `lineNumber`, lazily tokenizing only the
   * dirty/uncached lines needed up to `lineNumber`.
   */
  getLineTokens(lineNumber: number): readonly LineToken[] {
    if (this.#disposed || !this.#provider) {
      return [];
    }
    const lineCount = this.#model.getLineCount();
    if (lineNumber < 1 || lineNumber > lineCount) {
      return [];
    }
    this.#ensureTokenizedUpTo(lineNumber);
    return this.#lineTokens[lineNumber - 1]!;
  }

  /**
   * Returns the cached end-of-line {@link ITokenizationState} for 1-based
   * `lineNumber`, or `null` if `lineNumber` has not yet been validly tokenized.
   */
  getLineEndState(lineNumber: number): ITokenizationState | null {
    if (this.#disposed || !this.#provider) {
      return null;
    }
    const lineCount = this.#model.getLineCount();
    if (lineNumber < 1 || lineNumber > lineCount) {
      return null;
    }
    if (lineNumber > this.#validUpToLine || this.#lineDirty[lineNumber - 1]) {
      return null;
    }
    return this.#lineEndStates[lineNumber - 1];
  }

  /**
   * Synchronously ensures tokenization through 1-based `lineNumber` and returns
   * its tokens.
   */
  forceTokenize(lineNumber: number): readonly LineToken[] {
    return this.getLineTokens(lineNumber);
  }

  /**
   * Re-tokenizes starting at `startLine` (or earlier if `validUpToLine < startLine - 1`),
   * optionally bounded by `maxLines`, stopping immediately once the new end
   * state matches the previously cached end state of a line followed by a clean
   * cached line.
   */
  revalidateFrom(startLine: number, maxLines?: number): RevalidationResult {
    const lineCount = this.#model.getLineCount();
    if (this.#disposed || !this.#provider || lineCount === 0) {
      return {
        fromLineNumber: startLine,
        toLineNumber: startLine - 1,
        linesTokenized: 0,
        converged: true,
      };
    }

    const clampedStart = Math.max(
      1,
      Math.min(lineCount, Math.floor(startLine)),
    );
    const fromLine = Math.min(clampedStart, this.#validUpToLine + 1);
    const budget =
      maxLines !== undefined
        ? Math.max(0, Math.floor(maxLines))
        : lineCount - fromLine + 1;

    let currentLine = fromLine;
    let linesTokenized = 0;
    let lastTokenizedLine = fromLine - 1;
    let converged = false;

    while (currentLine <= lineCount && linesTokenized < budget) {
      const idx = currentLine - 1;
      const inState =
        currentLine === 1
          ? this.#provider.getInitialState()
          : this.#lineEndStates[idx - 1]!;

      const prevEndState = this.#lineEndStates[idx];
      const lineText = this.#model.getLineContent(currentLine);
      const result = this.#provider.tokenize(lineText, inState);

      this.#lineTokens[idx] = result.tokens;
      this.#lineEndStates[idx] = result.endState;
      this.#lineDirty[idx] = false;

      linesTokenized++;
      lastTokenizedLine = currentLine;

      if (currentLine > this.#validUpToLine) {
        this.#validUpToLine = currentLine;
      }

      if (currentLine >= clampedStart) {
        if (currentLine === lineCount) {
          converged = true;
          break;
        }
        if (
          prevEndState !== null &&
          result.endState.equals(prevEndState) &&
          !this.#lineDirty[currentLine] &&
          this.#lineTokens[currentLine] !== null &&
          this.#lineEndStates[currentLine] !== null
        ) {
          this.#advanceValidWatermark(lineCount);
          converged = true;
          break;
        }
      }

      currentLine++;
    }

    if (linesTokenized > 0) {
      this.#onDidChangeTokens.fire({
        ranges: [
          {
            fromLineNumber: fromLine,
            toLineNumber: lastTokenizedLine,
          },
        ],
      });
    }

    return {
      fromLineNumber: fromLine,
      toLineNumber: lastTokenizedLine,
      linesTokenized,
      converged,
    };
  }

  /**
   * Releases model listeners and clears all cached tokenization state.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#modelSubscription.dispose();
    this.#onDidChangeTokens.dispose();
    this.#lineTokens = [];
    this.#lineEndStates = [];
    this.#lineDirty = [];
    this.#validUpToLine = 0;
  }

  #ensureTokenizedUpTo(targetLine: number): void {
    while (this.#validUpToLine < targetLine) {
      const nextStart = this.#validUpToLine + 1;
      const needed = targetLine - nextStart + 1;
      this.revalidateFrom(nextStart, needed);
    }
  }

  #advanceValidWatermark(lineCount: number): void {
    while (
      this.#validUpToLine < lineCount &&
      !this.#lineDirty[this.#validUpToLine] &&
      this.#lineTokens[this.#validUpToLine] !== null &&
      this.#lineEndStates[this.#validUpToLine] !== null
    ) {
      this.#validUpToLine++;
    }
  }

  #resetCache(lineCount: number): void {
    this.#lineTokens = new Array<readonly LineToken[] | null>(lineCount).fill(
      null,
    );
    this.#lineEndStates = new Array<ITokenizationState | null>(lineCount).fill(
      null,
    );
    this.#lineDirty = new Array<boolean>(lineCount).fill(true);
    this.#validUpToLine = 0;
  }

  #handleModelChange(event: IModelContentChangedEvent): void {
    if (event.isEolChange && event.changes.length === 0) {
      return;
    }

    const lineCount = this.#model.getLineCount();

    if (event.isFlush) {
      this.#resetCache(lineCount);
      this.#onDidChangeTokens.fire({
        ranges: [{ fromLineNumber: 1, toLineNumber: lineCount }],
      });
      return;
    }

    let minChangedLine = lineCount + 1;

    for (let i = 0; i < event.changes.length; i++) {
      const change = event.changes[i];
      const startLine = change.range.startLineNumber;
      const endLine = change.range.endLineNumber;
      const oldSpan = endLine - startLine + 1;
      const newSpan = countNewlines(change.text) + 1;
      const startIdx = startLine - 1;
      const tailPrevEndState = this.#lineEndStates[endLine - 1];

      if (oldSpan === newSpan) {
        for (let offset = 0; offset < newSpan; offset++) {
          const idx = startIdx + offset;
          this.#lineTokens[idx] = null;
          this.#lineDirty[idx] = true;
          if (offset < newSpan - 1) {
            this.#lineEndStates[idx] = null;
          }
        }
      } else {
        const insertedTokens = new Array<readonly LineToken[] | null>(
          newSpan,
        ).fill(null);
        const insertedStates = new Array<ITokenizationState | null>(
          newSpan,
        ).fill(null);
        insertedStates[newSpan - 1] = tailPrevEndState;
        const insertedDirty = new Array<boolean>(newSpan).fill(true);

        this.#lineTokens.splice(startIdx, oldSpan, ...insertedTokens);
        this.#lineEndStates.splice(startIdx, oldSpan, ...insertedStates);
        this.#lineDirty.splice(startIdx, oldSpan, ...insertedDirty);
      }

      if (startLine < minChangedLine) {
        minChangedLine = startLine;
      }
    }

    this.#validUpToLine = Math.min(this.#validUpToLine, minChangedLine - 1);
  }
}

// ---------------------------------------------------------------------------
// Built-in Monarch Language Grammars
// ---------------------------------------------------------------------------

const JS_KEYWORDS: readonly string[] = [
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "from",
  "function",
  "get",
  "if",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "null",
  "of",
  "return",
  "set",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "undefined",
  "var",
  "void",
  "while",
  "with",
  "yield",
];

const TS_EXTRA_KEYWORDS: readonly string[] = [
  "abstract",
  "as",
  "asserts",
  "declare",
  "enum",
  "implements",
  "infer",
  "interface",
  "is",
  "keyof",
  "module",
  "namespace",
  "override",
  "private",
  "protected",
  "public",
  "readonly",
  "satisfies",
  "type",
  "using",
];

const JS_OPERATORS: readonly string[] = [
  "<=",
  ">=",
  "==",
  "!=",
  "===",
  "!==",
  "=>",
  "+",
  "-",
  "**",
  "*",
  "/",
  "%",
  "++",
  "--",
  "<<",
  ">>",
  ">>>",
  "&",
  "|",
  "^",
  "!",
  "~",
  "&&",
  "||",
  "??",
  "?",
  ":",
  "=",
  "+=",
  "-=",
  "*=",
  "**=",
  "/=",
  "%=",
  "<<=",
  ">>=",
  ">>>=",
  "&=",
  "|=",
  "^=",
  "&&=",
  "||=",
  "??=",
];

const C_LIKE_BRACKETS: readonly IMonarchLanguageBracket[] = [
  { open: "{", close: "}", token: "delimiter.curly" },
  { open: "[", close: "]", token: "delimiter.square" },
  { open: "(", close: ")", token: "delimiter.parenthesis" },
];

const PLAINTEXT_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: "",
  tokenizer: {
    root: [[/.+/, ""]],
  },
};

const JAVASCRIPT_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".js",
  keywords: JS_KEYWORDS,
  operators: JS_OPERATORS,
  symbols: /[=><!~?:&|+\-*/^%]+/,
  escapes:
    /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|u\{[0-9A-Fa-f]+\})/,
  brackets: C_LIKE_BRACKETS,
  tokenizer: {
    root: [
      { include: "@whitespace" },
      [
        /[a-zA-Z_$][\w$]*/,
        {
          cases: {
            "@keywords": "keyword",
            "@default": "identifier",
          },
        },
      ],
      [/[{}()[\]]/, "@brackets"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "",
          },
        },
      ],
      [/0[xX][0-9a-fA-F_]+n?/, "number.hex"],
      [/0[bB][01_]+n?/, "number.binary"],
      [/0[oO][0-7_]+n?/, "number.octal"],
      [/\d[\d_]*\.[\d_]*(?:[eE][+-]?\d[\d_]*)?/, "number.float"],
      [/\d[\d_]*(?:[eE][+-]?\d[\d_]*)?n?/, "number"],
      [/[;,.]/, "delimiter"],
      [/"([^"\\]|\\.)*$/, "string.invalid"],
      [/'([^'\\]|\\.)*$/, "string.invalid"],
      [/"/, "string", "@string_double"],
      [/'/, "string", "@string_single"],
      [/`/, "string", "@string_backtick"],
    ],
    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*\*(?!\/)/, "comment.doc", "@jsdoc"],
      [/\/\*/, "comment", "@comment"],
      [/\/\/.*$/, "comment"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
    jsdoc: [
      [/[^/*]+/, "comment.doc"],
      [/\*\//, "comment.doc", "@pop"],
      [/[/*]/, "comment.doc"],
    ],
    string_double: [
      [/[^\\"]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, "string", "@pop"],
    ],
    string_single: [
      [/[^\\']+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/'/, "string", "@pop"],
    ],
    string_backtick: [
      [/\$\{/, { token: "delimiter.bracket", next: "@bracketCounting" }],
      [/[^\\`$]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/`/, "string", "@pop"],
      [/\$/, "string"],
    ],
    bracketCounting: [
      [/\{/, "delimiter.bracket", "@bracketCounting"],
      [/\}/, "delimiter.bracket", "@pop"],
      { include: "@root" },
    ],
  },
};

const TYPESCRIPT_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".ts",
  keywords: [...JS_KEYWORDS, ...TS_EXTRA_KEYWORDS],
  typeKeywords: [
    "any",
    "bigint",
    "boolean",
    "never",
    "number",
    "object",
    "string",
    "symbol",
    "unknown",
    "void",
  ],
  operators: JS_OPERATORS,
  symbols: /[=><!~?:&|+\-*/^%]+/,
  escapes:
    /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|u\{[0-9A-Fa-f]+\})/,
  brackets: C_LIKE_BRACKETS,
  tokenizer: {
    root: [
      { include: "@whitespace" },
      [/@[a-zA-Z_$][\w$]*/, "annotation"],
      [
        /[a-zA-Z_$][\w$]*/,
        {
          cases: {
            "@typeKeywords": "type",
            "@keywords": "keyword",
            "@default": "identifier",
          },
        },
      ],
      [/[{}()[\]]/, "@brackets"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "",
          },
        },
      ],
      [/0[xX][0-9a-fA-F_]+n?/, "number.hex"],
      [/0[bB][01_]+n?/, "number.binary"],
      [/0[oO][0-7_]+n?/, "number.octal"],
      [/\d[\d_]*\.[\d_]*(?:[eE][+-]?\d[\d_]*)?/, "number.float"],
      [/\d[\d_]*(?:[eE][+-]?\d[\d_]*)?n?/, "number"],
      [/[;,.]/, "delimiter"],
      [/"([^"\\]|\\.)*$/, "string.invalid"],
      [/'([^'\\]|\\.)*$/, "string.invalid"],
      [/"/, "string", "@string_double"],
      [/'/, "string", "@string_single"],
      [/`/, "string", "@string_backtick"],
    ],
    whitespace: JAVASCRIPT_LANGUAGE.tokenizer.whitespace,
    comment: JAVASCRIPT_LANGUAGE.tokenizer.comment,
    jsdoc: JAVASCRIPT_LANGUAGE.tokenizer.jsdoc,
    string_double: JAVASCRIPT_LANGUAGE.tokenizer.string_double,
    string_single: JAVASCRIPT_LANGUAGE.tokenizer.string_single,
    string_backtick: JAVASCRIPT_LANGUAGE.tokenizer.string_backtick,
    bracketCounting: JAVASCRIPT_LANGUAGE.tokenizer.bracketCounting,
  },
};

const JSON_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".json",
  keywords: ["true", "false", "null"],
  escapes: /\\(?:["\\/bfnrt]|u[0-9A-Fa-f]{4})/,
  brackets: [
    { open: "{", close: "}", token: "delimiter.curly" },
    { open: "[", close: "]", token: "delimiter.square" },
  ],
  tokenizer: {
    root: [
      [/[ \t\r\n]+/, ""],
      [/"(?:[^"\\]|\\.)*"(?=\s*:)/, "string.key"],
      [/"/, "string.value", "@string"],
      [/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/, "number"],
      [
        /[a-zA-Z]+/,
        {
          cases: {
            "@keywords": "keyword",
            "@default": "invalid",
          },
        },
      ],
      [/[{}[\]]/, "@brackets"],
      [/:/, "delimiter.colon"],
      [/,/, "delimiter.comma"],
    ],
    string: [
      [/[^\\"]+/, "string.value"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, "string.value", "@pop"],
    ],
  },
};

const HTML_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".html",
  ignoreCase: true,
  tokenizer: {
    root: [
      [/<!DOCTYPE[^>]*>/, "metatag"],
      [/<!--/, "comment", "@comment"],
      [/(<\/)([\w-]+)(\s*)(>)/, ["delimiter", "tag", "", "delimiter"]],
      [/(<)([\w-]+)/, ["delimiter", { token: "tag", next: "@tag" }]],
      [/&[a-zA-Z0-9#]+;/, "string.escape"],
      [/[^<&]+/, ""],
      [/[<&]/, ""],
    ],
    comment: [
      [/-->/, "comment", "@pop"],
      [/[^-]+/, "comment"],
      [/-/, "comment"],
    ],
    tag: [
      [/[ \t\r\n]+/, ""],
      [/\/?>/, "delimiter", "@pop"],
      [/([\w:-]+)(\s*)(=)/, ["attribute.name", "", "delimiter"]],
      [/"[^"]*"/, "attribute.value"],
      [/'[^']*'/, "attribute.value"],
      [/[\w:-]+/, "attribute.name"],
    ],
  },
};

const CSS_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".css",
  ignoreCase: true,
  brackets: C_LIKE_BRACKETS,
  tokenizer: {
    root: [
      { include: "@whitespace" },
      [/@[a-zA-Z-]+/, "keyword"],
      [/#[a-zA-Z_-][\w-]*/, "tag.id"],
      [/\.[a-zA-Z_-][\w-]*/, "tag.class"],
      [/::?[a-zA-Z_-][\w-]*/, "tag.pseudo"],
      [/[a-zA-Z_-][\w-]*/, "tag"],
      [/\{/, "delimiter.curly", "@ruleBody"],
      [/[[\](),>+~*]/, "delimiter"],
      [/"[^"]*"/, "string"],
      [/'[^']*'/, "string"],
    ],
    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*/, "comment", "@comment"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
    ruleBody: [
      { include: "@whitespace" },
      [/\{/, "delimiter.curly", "@ruleBody"],
      [/\}/, "delimiter.curly", "@pop"],
      [/([a-zA-Z_-][\w-]*)(\s*)(:)/, ["attribute.name", "", "delimiter"]],
      [/!important\b/, "keyword"],
      [/#[0-9a-fA-F]{3,8}\b/, "number.hex"],
      [
        /[+-]?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|%|vh|vw|vmin|vmax|deg|rad|turn|s|ms|fr|ch|ex)?/,
        "number",
      ],
      [/[a-zA-Z_-][\w-]*(?=\()/, "support.function"],
      [/"[^"]*"/, "string"],
      [/'[^']*'/, "string"],
      [/[a-zA-Z_-][\w-]*/, "attribute.value"],
      [/[;(),/]/, "delimiter"],
    ],
  },
};

const MARKDOWN_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".md",
  tokenizer: {
    root: [
      [/^#{1,6}\s.*$/, "keyword.heading"],
      [
        /^(\s*`{3,})(\s*[\w-]*)(.*)$/,
        ["string.code", "variable.language", "string.code"],
        "@codeblock",
      ],
      [/^\s*(?:---+|\*\*\*+|___+)\s*$/, "keyword.hr"],
      [/^\s*>+/, "comment.quote"],
      [/^\s*(?:[-*+]|\d+\.)\s/, "keyword.list"],
      [/`[^`]+`/, "string.code"],
      [/\*\*[^*]+\*\*|__[^_]+__/, "strong"],
      [/\*[^*]+\*|_[^_]+_/, "emphasis"],
      [/!?\[[^\]]*\]\([^)]*\)/, "string.link"],
      [/[^`*_![\]]+/, ""],
      [/[`*_![\]]/, ""],
    ],
    codeblock: [
      [/^\s*`{3,}\s*$/, "string.code", "@pop"],
      [/.+/, "string.code"],
    ],
  },
};

const PYTHON_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".py",
  keywords: [
    "and",
    "as",
    "assert",
    "async",
    "await",
    "break",
    "case",
    "class",
    "continue",
    "def",
    "del",
    "elif",
    "else",
    "except",
    "False",
    "finally",
    "for",
    "from",
    "global",
    "if",
    "import",
    "in",
    "is",
    "lambda",
    "match",
    "None",
    "nonlocal",
    "not",
    "or",
    "pass",
    "raise",
    "return",
    "True",
    "try",
    "while",
    "with",
    "yield",
  ],
  typeKeywords: [
    "bool",
    "bytes",
    "dict",
    "float",
    "int",
    "list",
    "object",
    "set",
    "str",
    "tuple",
    "type",
  ],
  operators: [
    "+",
    "-",
    "*",
    "**",
    "/",
    "//",
    "%",
    "@",
    "<<",
    ">>",
    "&",
    "|",
    "^",
    "~",
    ":=",
    "<",
    ">",
    "<=",
    ">=",
    "==",
    "!=",
    "=",
    "+=",
    "-=",
    "*=",
    "/=",
    "//=",
    "%=",
    "**=",
    "->",
  ],
  symbols: /[=><!~?:&|+\-*/^%@]+/,
  escapes:
    /\\(?:[abfnrtv\\"'\n]|x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,
  brackets: C_LIKE_BRACKETS,
  tokenizer: {
    root: [
      [/[ \t\r\n]+/, ""],
      [/#.*$/, "comment"],
      [/@[a-zA-Z_]\w*/, "annotation"],
      [/[rRuUbBfF]{0,2}"""/, "string", "@triple_double"],
      [/[rRuUbBfF]{0,2}'''/, "string", "@triple_single"],
      [/[rRuUbBfF]{0,2}"/, "string", "@string_double"],
      [/[rRuUbBfF]{0,2}'/, "string", "@string_single"],
      [
        /[a-zA-Z_]\w*/,
        {
          cases: {
            "@keywords": "keyword",
            "@typeKeywords": "type",
            "@default": "identifier",
          },
        },
      ],
      [/[{}()[\]]/, "@brackets"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "",
          },
        },
      ],
      [/0[xX][0-9a-fA-F_]+/, "number.hex"],
      [/0[bB][01_]+/, "number.binary"],
      [/0[oO][0-7_]+/, "number.octal"],
      [/\d[\d_]*\.[\d_]*(?:[eE][+-]?\d[\d_]*)?[jJ]?/, "number.float"],
      [/\d[\d_]*(?:[eE][+-]?\d[\d_]*)?[jJ]?/, "number"],
      [/[,.:;]/, "delimiter"],
    ],
    triple_double: [
      [/"""/, "string", "@pop"],
      [/@escapes/, "string.escape"],
      [/[^\\"]+/, "string"],
      [/[\\"]/, "string"],
    ],
    triple_single: [
      [/'''/, "string", "@pop"],
      [/@escapes/, "string.escape"],
      [/[^\\']+/, "string"],
      [/[\\']/, "string"],
    ],
    string_double: [
      [/[^\\"]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, "string", "@pop"],
    ],
    string_single: [
      [/[^\\']+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/'/, "string", "@pop"],
    ],
  },
};

const GLSL_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".glsl",
  keywords: [
    "attribute",
    "break",
    "case",
    "centroid",
    "const",
    "continue",
    "default",
    "discard",
    "do",
    "else",
    "false",
    "flat",
    "for",
    "highp",
    "if",
    "in",
    "inout",
    "invariant",
    "layout",
    "lowp",
    "mediump",
    "noperspective",
    "out",
    "patch",
    "precision",
    "return",
    "sample",
    "smooth",
    "struct",
    "subroutine",
    "switch",
    "true",
    "uniform",
    "varying",
    "while",
  ],
  typeKeywords: [
    "void",
    "bool",
    "int",
    "uint",
    "float",
    "double",
    "vec2",
    "vec3",
    "vec4",
    "bvec2",
    "bvec3",
    "bvec4",
    "ivec2",
    "ivec3",
    "ivec4",
    "uvec2",
    "uvec3",
    "uvec4",
    "dvec2",
    "dvec3",
    "dvec4",
    "mat2",
    "mat3",
    "mat4",
    "mat2x2",
    "mat2x3",
    "mat2x4",
    "mat3x2",
    "mat3x3",
    "mat3x4",
    "mat4x2",
    "mat4x3",
    "mat4x4",
    "sampler1D",
    "sampler2D",
    "sampler3D",
    "samplerCube",
    "sampler2DShadow",
    "isampler2D",
    "usampler2D",
  ],
  operators: [
    "=",
    ">",
    "<",
    "!",
    "~",
    "?",
    ":",
    "==",
    "<=",
    ">=",
    "!=",
    "&&",
    "||",
    "++",
    "--",
    "+",
    "-",
    "*",
    "/",
    "&",
    "|",
    "^",
    "%",
    "<<",
    ">>",
    "+=",
    "-=",
    "*=",
    "/=",
    "&=",
    "|=",
    "^=",
    "%=",
    "<<=",
    ">>=",
  ],
  symbols: /[=><!~?:&|+\-*/^%]+/,
  brackets: C_LIKE_BRACKETS,
  tokenizer: {
    root: [
      { include: "@whitespace" },
      [/^\s*#\s*[a-zA-Z_]\w*/, "metatag"],
      [
        /[a-zA-Z_]\w*/,
        {
          cases: {
            "@typeKeywords": "type",
            "@keywords": "keyword",
            "@default": "identifier",
          },
        },
      ],
      [/[{}()[\]]/, "@brackets"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "",
          },
        },
      ],
      [/0[xX][0-9a-fA-F]+[uU]?/, "number.hex"],
      [/\d+\.\d*(?:[eE][+-]?\d+)?(?:lf|LF|[fF])?/, "number.float"],
      [/\.\d+(?:[eE][+-]?\d+)?(?:lf|LF|[fF])?/, "number.float"],
      [/\d+[uU]?/, "number"],
      [/[;,.]/, "delimiter"],
    ],
    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*/, "comment", "@comment"],
      [/\/\/.*$/, "comment"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
  },
};

const WGSL_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".wgsl",
  keywords: [
    "alias",
    "break",
    "case",
    "const",
    "const_assert",
    "continue",
    "continuing",
    "default",
    "diagnostic",
    "discard",
    "else",
    "enable",
    "false",
    "fn",
    "for",
    "if",
    "let",
    "loop",
    "override",
    "requires",
    "return",
    "struct",
    "switch",
    "true",
    "var",
    "while",
  ],
  typeKeywords: [
    "array",
    "atomic",
    "bool",
    "f16",
    "f32",
    "i32",
    "u32",
    "mat2x2",
    "mat2x3",
    "mat2x4",
    "mat3x2",
    "mat3x3",
    "mat3x4",
    "mat4x2",
    "mat4x3",
    "mat4x4",
    "ptr",
    "sampler",
    "sampler_comparison",
    "texture_1d",
    "texture_2d",
    "texture_2d_array",
    "texture_3d",
    "texture_cube",
    "texture_cube_array",
    "texture_depth_2d",
    "texture_multisampled_2d",
    "texture_storage_2d",
    "vec2",
    "vec3",
    "vec4",
    "vec2f",
    "vec3f",
    "vec4f",
    "vec2i",
    "vec3i",
    "vec4i",
    "vec2u",
    "vec3u",
    "vec4u",
    "vec2h",
    "vec3h",
    "vec4h",
  ],
  operators: [
    "=",
    ">",
    "<",
    "!",
    "~",
    ":",
    "->",
    "==",
    "<=",
    ">=",
    "!=",
    "&&",
    "||",
    "++",
    "--",
    "+",
    "-",
    "*",
    "/",
    "&",
    "|",
    "^",
    "%",
    "<<",
    ">>",
    "+=",
    "-=",
    "*=",
    "/=",
    "&=",
    "|=",
    "^=",
    "%=",
    "<<=",
    ">>=",
  ],
  symbols: /[=><!~?:&|+\-*/^%]+/,
  brackets: C_LIKE_BRACKETS,
  tokenizer: {
    root: [
      { include: "@whitespace" },
      [/@[a-zA-Z_]\w*/, "annotation"],
      [
        /[a-zA-Z_]\w*/,
        {
          cases: {
            "@typeKeywords": "type",
            "@keywords": "keyword",
            "@default": "identifier",
          },
        },
      ],
      [/[{}()[\]]/, "@brackets"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "",
          },
        },
      ],
      [/0[xX][0-9a-fA-F]+[iu]?/, "number.hex"],
      [/\d+\.\d*(?:[eE][+-]?\d+)?[fh]?/, "number.float"],
      [/\.\d+(?:[eE][+-]?\d+)?[fh]?/, "number.float"],
      [/\d+[iufh]?/, "number"],
      [/[;,.]/, "delimiter"],
    ],
    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*/, "comment", "@comment"],
      [/\/\/.*$/, "comment"],
    ],
    comment: [
      [/\/\*/, "comment", "@push"],
      [/\*\//, "comment", "@pop"],
      [/[^/*]+/, "comment"],
      [/[/*]/, "comment"],
    ],
  },
};

/**
 * Registry of built-in Monarch language grammars shipped with `@fourjs/ui`:
 * `"plaintext"`, `"javascript"`, `"typescript"`, `"json"`, `"html"`, `"css"`,
 * `"markdown"`, `"python"`, `"glsl"`, and `"wgsl"`.
 */
export const BUILTIN_MONARCH_LANGUAGES: Readonly<
  Record<string, IMonarchLanguage>
> = {
  plaintext: PLAINTEXT_LANGUAGE,
  javascript: JAVASCRIPT_LANGUAGE,
  typescript: TYPESCRIPT_LANGUAGE,
  json: JSON_LANGUAGE,
  html: HTML_LANGUAGE,
  css: CSS_LANGUAGE,
  markdown: MARKDOWN_LANGUAGE,
  python: PYTHON_LANGUAGE,
  glsl: GLSL_LANGUAGE,
  wgsl: WGSL_LANGUAGE,
};

/**
 * Looks up a built-in Monarch language definition by `languageId`, returning
 * `null` if no built-in grammar exists for that identifier.
 */
export function getBuiltinMonarchLanguage(
  languageId: string,
): IMonarchLanguage | null {
  if (
    Object.prototype.hasOwnProperty.call(BUILTIN_MONARCH_LANGUAGES, languageId)
  ) {
    return BUILTIN_MONARCH_LANGUAGES[languageId];
  }
  return null;
}

/**
 * Tokenizes a complete multi-line string using `customProvider` if given, or
 * the built-in Monarch grammar for `languageId` (falling back to `"plaintext"`).
 * Matches Monaco's `monaco.editor.tokenize` behavior.
 */
export function tokenizeText(
  text: string,
  languageId: string,
  customProvider?: ITokensProvider,
): LineToken[][] {
  const provider: ITokensProvider =
    customProvider ??
    new MonarchTokenizer(
      languageId,
      getBuiltinMonarchLanguage(languageId) ?? PLAINTEXT_LANGUAGE,
    );

  const lines = text.split(/\r\n|\r|\n/);
  const result: LineToken[][] = [];
  let state = provider.getInitialState();

  for (let i = 0; i < lines.length; i++) {
    const tokenized = provider.tokenize(lines[i], state);
    result.push([...tokenized.tokens]);
    state = tokenized.endState;
  }

  return result;
}

// ---------------------------------------------------------------------------
// Semantic Tokens Overlay Controller
// ---------------------------------------------------------------------------

/**
 * Legend mapping numeric semantic token type indices and modifier bit positions
 * to human-readable names (LSP / Monaco compatible).
 */
export interface SemanticTokensLegend {
  /** Ordered list of token type names (e.g. `["variable", "function", "class"]`). */
  readonly tokenTypes: readonly string[];
  /** Ordered list of token modifier names indexed by bit position (e.g. `["declaration", "readonly"]`). */
  readonly tokenModifiers: readonly string[];
}

/**
 * Full semantic tokens payload encoded in the standard LSP/Monaco 5-uint32
 * delta format (`[deltaLine, deltaStartChar, length, tokenTypeIndex, tokenModifiersBitset]`).
 */
export interface SemanticTokens {
  /** Optional server-assigned result identifier used for incremental edits. */
  readonly resultId?: string;
  /** Delta-encoded semantic token buffer. */
  readonly data: Uint32Array;
}

/**
 * Single splice operation against the delta-encoded semantic tokens buffer.
 */
export interface SemanticTokensEdit {
  /** Zero-based element index in the encoded `Uint32Array` where the edit starts. */
  readonly start: number;
  /** Number of `uint32` elements deleted starting at `start`. */
  readonly deleteCount: number;
  /** Optional replacement `uint32` elements inserted at `start`. */
  readonly data?: Uint32Array;
}

/**
 * Incremental delta update against a previous {@link SemanticTokens} payload.
 */
export interface SemanticTokensEdits {
  /** Optional replacement result identifier after applying the edits. */
  readonly resultId?: string;
  /** Non-overlapping edits indexed against the prior encoded buffer. */
  readonly edits: readonly SemanticTokensEdit[];
}

/**
 * Decoded semantic token span on a single 1-based line.
 */
export interface SemanticLineToken {
  /** 1-based inclusive UTF-16 start column. */
  readonly startColumn: number;
  /** 1-based exclusive UTF-16 end column. */
  readonly endColumn: number;
  /** Resolved semantic token type name from the legend. */
  readonly tokenType: string;
  /** Resolved semantic token modifier names decoded from the modifier bitset. */
  readonly tokenModifiers: readonly string[];
}

interface SpanSegment {
  readonly start: number;
  readonly end: number;
  readonly type: string;
  readonly language: string;
}

/**
 * Decodes LSP/Monaco delta-encoded semantic tokens, applies incremental delta
 * edits, and overlays resolved semantic spans cleanly on top of Monarch syntax
 * {@link LineToken}s.
 */
export class SemanticTokensController {
  #legend: SemanticTokensLegend | null = null;
  #rawData: Uint32Array = new Uint32Array(0);
  #resultId: string | undefined = undefined;
  #lineTokens = new Map<number, SemanticLineToken[]>();

  /**
   * Currently active {@link SemanticTokensLegend}, or `null` if not yet set.
   */
  get legend(): SemanticTokensLegend | null {
    return this.#legend;
  }

  /**
   * Result identifier from the most recently applied full or delta payload.
   */
  get resultId(): string | undefined {
    return this.#resultId;
  }

  /**
   * Sets the {@link SemanticTokensLegend} used to decode token type indices and
   * modifier bitsets, re-decoding any existing buffered data immediately.
   */
  setLegend(legend: SemanticTokensLegend): void {
    this.#legend = {
      tokenTypes: [...legend.tokenTypes],
      tokenModifiers: [...legend.tokenModifiers],
    };
    this.#decodeBuffer();
  }

  /**
   * Replaces the semantic token buffer with a full {@link SemanticTokens}
   * payload and decodes all lines.
   */
  applyFullTokens(tokens: SemanticTokens): void {
    this.#rawData = new Uint32Array(tokens.data);
    this.#resultId = tokens.resultId;
    this.#decodeBuffer();
  }

  /**
   * Applies a batch of {@link SemanticTokensEdits} against the previously stored
   * delta-encoded buffer and re-decodes affected lines.
   */
  applyDeltaEdits(edits: SemanticTokensEdits): void {
    this.#resultId = edits.resultId;
    if (edits.edits.length === 0) {
      return;
    }

    const oldData = this.#rawData;
    const oldLen = oldData.length;
    const sorted = [...edits.edits].sort((a, b) => a.start - b.start);

    let newLen = oldLen;
    for (let i = 0; i < sorted.length; i++) {
      const edit = sorted[i];
      const clampedStart = Math.max(0, Math.min(oldLen, edit.start));
      const clampedDelete = Math.max(
        0,
        Math.min(oldLen - clampedStart, edit.deleteCount),
      );
      const insertLen = edit.data ? edit.data.length : 0;
      newLen = newLen - clampedDelete + insertLen;
    }

    const nextData = new Uint32Array(Math.max(0, newLen));
    let readCursor = 0;
    let writeCursor = 0;

    for (let i = 0; i < sorted.length; i++) {
      const edit = sorted[i];
      const clampedStart = Math.max(readCursor, Math.min(oldLen, edit.start));
      const clampedDelete = Math.max(
        0,
        Math.min(oldLen - clampedStart, edit.deleteCount),
      );

      if (clampedStart > readCursor) {
        const unchanged = oldData.subarray(readCursor, clampedStart);
        nextData.set(unchanged, writeCursor);
        writeCursor += unchanged.length;
      }

      if (edit.data && edit.data.length > 0) {
        nextData.set(edit.data, writeCursor);
        writeCursor += edit.data.length;
      }

      readCursor = clampedStart + clampedDelete;
    }

    if (readCursor < oldLen) {
      const tail = oldData.subarray(readCursor, oldLen);
      nextData.set(tail, writeCursor);
    }

    this.#rawData = nextData;
    this.#decodeBuffer();
  }

  /**
   * Returns all decoded semantic tokens for 1-based `lineNumber`.
   */
  getLineSemanticTokens(lineNumber: number): readonly SemanticLineToken[] {
    return this.#lineTokens.get(lineNumber) ?? [];
  }

  /**
   * Overlays decoded semantic tokens for 1-based `lineNumber` on top of Monarch
   * `syntaxTokens`, splitting underlying syntax spans where necessary and
   * coalescing adjacent identical token types.
   */
  mergeWithSyntaxTokens(
    lineNumber: number,
    lineLength: number,
    syntaxTokens: readonly LineToken[],
  ): LineToken[] {
    if (lineLength <= 0) {
      return [];
    }

    const semantic = this.#lineTokens.get(lineNumber);
    if (!semantic || semantic.length === 0) {
      return [...syntaxTokens];
    }

    const fallbackLanguage = syntaxTokens[0]?.language ?? "";
    const baseSpans: SpanSegment[] = [];

    if (syntaxTokens.length === 0) {
      baseSpans.push({
        start: 0,
        end: lineLength,
        type: "",
        language: fallbackLanguage,
      });
    } else {
      const firstOffset = Math.min(syntaxTokens[0].offset, lineLength);
      if (firstOffset > 0) {
        baseSpans.push({
          start: 0,
          end: firstOffset,
          type: "",
          language: fallbackLanguage,
        });
      }
      for (let i = 0; i < syntaxTokens.length; i++) {
        const start = Math.max(0, Math.min(lineLength, syntaxTokens[i].offset));
        const end =
          i + 1 < syntaxTokens.length
            ? Math.max(start, Math.min(lineLength, syntaxTokens[i + 1].offset))
            : lineLength;
        if (start < end) {
          baseSpans.push({
            start,
            end,
            type: syntaxTokens[i].type,
            language: syntaxTokens[i].language,
          });
        }
      }
    }

    const semSpans: {
      readonly start: number;
      readonly end: number;
      readonly type: string;
    }[] = [];

    for (let i = 0; i < semantic.length; i++) {
      const tok = semantic[i];
      const start = Math.max(0, Math.min(lineLength, tok.startColumn - 1));
      const end = Math.max(start, Math.min(lineLength, tok.endColumn - 1));
      if (start < end) {
        const type =
          tok.tokenModifiers.length > 0
            ? `${tok.tokenType}.${tok.tokenModifiers.join(".")}`
            : tok.tokenType;
        semSpans.push({ start, end, type });
      }
    }

    if (semSpans.length === 0) {
      return [...syntaxTokens];
    }

    semSpans.sort((a, b) => a.start - b.start);

    const merged: LineToken[] = [];
    const append = (offset: number, type: string, language: string): void => {
      const prev = merged[merged.length - 1];
      if (prev && prev.type === type && prev.language === language) {
        return;
      }
      merged.push({ offset, type, language });
    };

    for (let i = 0; i < baseSpans.length; i++) {
      const span = baseSpans[i];
      let cursor = span.start;

      for (let j = 0; j < semSpans.length; j++) {
        const sem = semSpans[j];
        if (sem.end <= cursor) {
          continue;
        }
        if (sem.start >= span.end) {
          break;
        }
        const overlapStart = Math.max(cursor, sem.start);
        const overlapEnd = Math.min(span.end, sem.end);
        if (overlapStart > cursor) {
          append(cursor, span.type, span.language);
        }
        append(overlapStart, sem.type, span.language);
        cursor = overlapEnd;
      }

      if (cursor < span.end) {
        append(cursor, span.type, span.language);
      }
    }

    return merged;
  }

  /**
   * Clears all buffered and decoded semantic tokens while retaining the
   * configured legend.
   */
  clear(): void {
    this.#rawData = new Uint32Array(0);
    this.#resultId = undefined;
    this.#lineTokens.clear();
  }

  #decodeBuffer(): void {
    this.#lineTokens.clear();
    if (!this.#legend || this.#rawData.length < SEMANTIC_TOKEN_STRIDE) {
      return;
    }

    const { tokenTypes, tokenModifiers } = this.#legend;
    const data = this.#rawData;
    const maxBit = Math.min(32, tokenModifiers.length);

    let line = 0;
    let startChar = 0;

    for (
      let i = 0;
      i + SEMANTIC_TOKEN_STRIDE - 1 < data.length;
      i += SEMANTIC_TOKEN_STRIDE
    ) {
      const deltaLine = data[i];
      const deltaStartChar = data[i + 1];
      const length = data[i + 2];
      const typeIndex = data[i + 3];
      const modifiersBitset = data[i + 4];

      if (deltaLine > 0) {
        line += deltaLine;
        startChar = deltaStartChar;
      } else {
        startChar += deltaStartChar;
      }

      if (length === 0) {
        continue;
      }

      const tokenType = tokenTypes[typeIndex];
      if (tokenType === undefined) {
        continue;
      }

      const modifiers: string[] = [];
      if (modifiersBitset !== 0) {
        for (let bit = 0; bit < maxBit; bit++) {
          if (((modifiersBitset >>> bit) & 1) !== 0) {
            modifiers.push(tokenModifiers[bit]);
          }
        }
      }

      const lineNumber = line + 1;
      const entry: SemanticLineToken = {
        startColumn: startChar + 1,
        endColumn: startChar + 1 + length,
        tokenType,
        tokenModifiers: modifiers,
      };

      const bucket = this.#lineTokens.get(lineNumber);
      if (bucket) {
        bucket.push(entry);
      } else {
        this.#lineTokens.set(lineNumber, [entry]);
      }
    }
  }
}
