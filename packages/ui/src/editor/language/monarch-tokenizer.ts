/**
 * Monarch-style syntax tokenizer schema, immutable line-boundary state stack,
 * and compiled {@link MonarchTokenizer} engine for the `@fourjs/ui` code
 * editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. The Monarch grammar
 * schema and sticky state-stack tokenization engine are inspired by the
 * MIT-licensed Monaco Editor / VS Code tokenization architecture.
 */

/** Maximum zero-width state transitions allowed at a single character offset. */
const MAX_ZERO_WIDTH_STEPS = 64;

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
