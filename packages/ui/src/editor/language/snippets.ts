/**
 * TextMate-style Snippet Parser and Session Controller (`parseSnippet`,
 * `SnippetController`) for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Snippet tabstop,
 * variable fallback, choice placeholder, and edit-tracking semantics are
 * designed to be compatible with the MIT-licensed Monaco Editor / VS Code
 * snippet architecture.
 */

import {
  Position,
  Range,
  Selection,
  type IPosition,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  EditorDisposable,
  IModelContentChangedEvent,
} from "../model/uri-events.js";

/** ASCII carriage return character code (`'\r'`). */
const CHAR_CR = 13;

/** ASCII line feed character code (`'\n'`). */
const CHAR_LF = 10;

// ---------------------------------------------------------------------------
// TextMate-Style Snippet Parser & Session Controller
// ---------------------------------------------------------------------------

/**
 * Variable values substituted into snippet templates (e.g. `$TM_SELECTED_TEXT`
 * or `${TM_FILENAME:untitled}`).
 */
export interface SnippetVariables {
  /** Text selected at the time the snippet was inserted. */
  readonly TM_SELECTED_TEXT?: string;
  /** Full contents of the line where the snippet was inserted. */
  readonly TM_CURRENT_LINE?: string;
  /** 1-based line number where the snippet was inserted. */
  readonly TM_LINE_NUMBER?: string;
  /** Base filename of the current document. */
  readonly TM_FILENAME?: string;
  /** Additional custom variables accessible by name. */
  readonly [key: string]: string | undefined;
}

/** Deterministic context for resolving VS Code / TextMate snippet variables. */
export interface SnippetExpansionContext {
  readonly filePath?: string;
  readonly selectedText?: string;
  readonly currentLine?: string;
  readonly lineNumber?: number;
  readonly column?: number;
  readonly lineComment?: string;
  /** Instant for the $CURRENT_* variables, in UTC. Without it they are undefined. */
  readonly now?: Date;
  readonly extraVariables?: Readonly<Record<string, string>>;
}

/** Resolves the file, selection, line and date variables of a snippet from its context. */
export function resolveSnippetVariables(
  context: SnippetExpansionContext,
): SnippetVariables {
  const { now } = context;
  const filePath = context.filePath ?? "untitled";
  const normalized = filePath.replaceAll("\\", "/");
  const slash = normalized.lastIndexOf("/");
  const filename = normalized.slice(slash + 1);
  const dot = filename.lastIndexOf(".");
  const pad2 = (value: number) => String(value).padStart(2, "0");
  return {
    TM_FILENAME: filename,
    TM_FILENAME_BASE: dot > 0 ? filename.slice(0, dot) : filename,
    TM_DIRECTORY: slash === -1 ? "" : normalized.slice(0, slash),
    TM_FILEPATH: filePath,
    TM_SELECTED_TEXT: context.selectedText ?? "",
    TM_CURRENT_LINE: context.currentLine ?? "",
    TM_LINE_NUMBER: String(context.lineNumber ?? 1),
    LINE_COMMENT: context.lineComment ?? "//",
    ...(now && {
      CURRENT_YEAR: String(now.getUTCFullYear()),
      CURRENT_YEAR_SHORT: String(now.getUTCFullYear()).slice(-2),
      CURRENT_MONTH: pad2(now.getUTCMonth() + 1),
      CURRENT_DATE: pad2(now.getUTCDate()),
      CURRENT_HOUR: pad2(now.getUTCHours()),
      CURRENT_MINUTE: pad2(now.getUTCMinutes()),
      CURRENT_SECOND: pad2(now.getUTCSeconds()),
    }),
    ...context.extraVariables,
  };
}

/**
 * Single tabstop group inside a {@link ParsedSnippet}, combining all mirrored
 * occurrences of the same tabstop index.
 */
export interface SnippetTabstop {
  /** Numeric tabstop index (`1, 2, ..., N`, or `0` for the final exit tabstop). */
  readonly index: number;
  /** One or more 1-based document ranges belonging to this tabstop (multiple when mirrored). */
  readonly ranges: readonly Range[];
  /** Expanded default placeholder text for this tabstop. */
  readonly defaultText: string;
  /** Optional choice list for `${n|a,b,c|}` choice tabstops. */
  readonly choices?: readonly string[];
}

/**
 * Result of parsing and expanding a TextMate-style snippet template via
 * {@link parseSnippet}.
 */
export interface ParsedSnippet {
  /** Fully expanded text ready for insertion into a text model. */
  readonly text: string;
  /** Ordered tabstops (`1, 2, ..., N, 0`) with `$0` always positioned last. */
  readonly tabstops: readonly SnippetTabstop[];
}

type SnippetAstNode =
  | { readonly kind: "text"; readonly value: string }
  | {
      readonly kind: "tabstop";
      readonly index: number;
      readonly children: readonly SnippetAstNode[];
      readonly choices?: readonly string[];
    }
  | {
      readonly kind: "variable";
      readonly name: string;
      readonly fallback: readonly SnippetAstNode[];
    };

function isDigitChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigitChar(ch);
}

function parseSnippetNodes(
  template: string,
  startPos: number,
  stopOnCloseBrace: boolean,
): { readonly nodes: SnippetAstNode[]; readonly nextPos: number } {
  const nodes: SnippetAstNode[] = [];
  let pos = startPos;
  let plain = "";

  const flushPlain = (): void => {
    if (plain.length > 0) {
      nodes.push({ kind: "text", value: plain });
      plain = "";
    }
  };

  while (pos < template.length) {
    const ch = template[pos];

    if (stopOnCloseBrace && ch === "}") {
      break;
    }

    if (ch === "\\" && pos + 1 < template.length) {
      const next = template[pos + 1];
      if (next === "$" || next === "}" || next === "\\") {
        plain += next;
        pos += 2;
        continue;
      }
      plain += ch;
      pos += 1;
      continue;
    }

    if (ch === "$" && pos + 1 < template.length) {
      const next = template[pos + 1];

      // $0, $1, $12...
      if (isDigitChar(next)) {
        let end = pos + 1;
        while (end < template.length && isDigitChar(template[end])) {
          end++;
        }
        flushPlain();
        nodes.push({
          kind: "tabstop",
          index: Number(template.slice(pos + 1, end)),
          children: [],
        });
        pos = end;
        continue;
      }

      // $VAR
      if (isIdentStart(next)) {
        let end = pos + 1;
        while (end < template.length && isIdentPart(template[end])) {
          end++;
        }
        flushPlain();
        nodes.push({
          kind: "variable",
          name: template.slice(pos + 1, end),
          fallback: [],
        });
        pos = end;
        continue;
      }

      // ${...}
      if (next === "{") {
        const braced = parseBracedExpression(template, pos + 2);
        if (braced !== null) {
          flushPlain();
          nodes.push(braced.node);
          pos = braced.nextPos;
          continue;
        }
      }
    }

    plain += ch;
    pos += 1;
  }

  flushPlain();
  return { nodes, nextPos: pos };
}

function parseChoices(
  template: string,
  startPos: number,
): { readonly choices: string[]; readonly nextPos: number } | null {
  const choices: string[] = [];
  let current = "";
  let pos = startPos;

  while (pos < template.length) {
    const ch = template[pos];
    if (ch === "\\" && pos + 1 < template.length) {
      const escaped = template[pos + 1];
      if (escaped === "," || escaped === "|" || escaped === "\\") {
        current += escaped;
        pos += 2;
        continue;
      }
      current += ch;
      pos += 1;
      continue;
    }
    if (ch === ",") {
      choices.push(current);
      current = "";
      pos += 1;
      continue;
    }
    if (ch === "|" && pos + 1 < template.length && template[pos + 1] === "}") {
      choices.push(current);
      return { choices, nextPos: pos + 2 };
    }
    current += ch;
    pos += 1;
  }

  return null;
}

function parseBracedExpression(
  template: string,
  startPos: number,
): { readonly node: SnippetAstNode; readonly nextPos: number } | null {
  if (startPos >= template.length) {
    return null;
  }

  // Tabstop: ${1}, ${1:default}, ${1|a,b,c|}
  if (isDigitChar(template[startPos])) {
    let end = startPos;
    while (end < template.length && isDigitChar(template[end])) {
      end++;
    }
    const index = Number(template.slice(startPos, end));
    if (end >= template.length) {
      return null;
    }

    const delim = template[end];
    if (delim === "}") {
      return {
        node: { kind: "tabstop", index, children: [] },
        nextPos: end + 1,
      };
    }
    if (delim === ":") {
      const inner = parseSnippetNodes(template, end + 1, true);
      if (inner.nextPos < template.length && template[inner.nextPos] === "}") {
        return {
          node: { kind: "tabstop", index, children: inner.nodes },
          nextPos: inner.nextPos + 1,
        };
      }
      return null;
    }
    if (delim === "|") {
      const parsed = parseChoices(template, end + 1);
      if (parsed !== null) {
        const firstChoice = parsed.choices[0];
        return {
          node: {
            kind: "tabstop",
            index,
            children:
              firstChoice.length > 0
                ? [{ kind: "text", value: firstChoice }]
                : [],
            choices: parsed.choices,
          },
          nextPos: parsed.nextPos,
        };
      }
      return null;
    }
    return null;
  }

  // Variable: ${VAR}, ${VAR:fallback}
  if (isIdentStart(template[startPos])) {
    let end = startPos;
    while (end < template.length && isIdentPart(template[end])) {
      end++;
    }
    const name = template.slice(startPos, end);
    if (end >= template.length) {
      return null;
    }

    const delim = template[end];
    if (delim === "}") {
      return {
        node: { kind: "variable", name, fallback: [] },
        nextPos: end + 1,
      };
    }
    if (delim === ":") {
      const inner = parseSnippetNodes(template, end + 1, true);
      if (inner.nextPos < template.length && template[inner.nextPos] === "}") {
        return {
          node: { kind: "variable", name, fallback: inner.nodes },
          nextPos: inner.nextPos + 1,
        };
      }
      return null;
    }
    return null;
  }

  return null;
}

function resolveVariableValue(
  name: string,
  variables: SnippetVariables | undefined,
): string | undefined {
  if (!variables) {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(variables, name)) {
    return variables[name];
  }
  return undefined;
}

function previewNodesText(
  nodes: readonly SnippetAstNode[],
  variables: SnippetVariables | undefined,
): string {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.kind === "text") {
      out += node.value;
    } else if (node.kind === "tabstop") {
      out += previewNodesText(node.children, variables);
    } else {
      const val = resolveVariableValue(node.name, variables);
      if (val !== undefined && (val.length > 0 || node.fallback.length === 0)) {
        out += val;
      } else {
        out += previewNodesText(node.fallback, variables);
      }
    }
  }
  return out;
}

function collectCanonicalDefaults(
  nodes: readonly SnippetAstNode[],
  variables: SnippetVariables | undefined,
  defaults: Map<number, string>,
  choicesMap: Map<number, readonly string[]>,
): void {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.kind === "tabstop") {
      if (node.choices !== undefined && !choicesMap.has(node.index)) {
        choicesMap.set(node.index, node.choices);
      }
      if (node.children.length > 0) {
        if (!defaults.has(node.index)) {
          defaults.set(node.index, previewNodesText(node.children, variables));
        }
        collectCanonicalDefaults(
          node.children,
          variables,
          defaults,
          choicesMap,
        );
      }
    } else if (node.kind === "variable") {
      const val = resolveVariableValue(node.name, variables);
      if ((val === undefined || val.length === 0) && node.fallback.length > 0) {
        collectCanonicalDefaults(
          node.fallback,
          variables,
          defaults,
          choicesMap,
        );
      }
    }
  }
}

/**
 * Parses and expands a TextMate/Monaco snippet `template` anchored at 1-based
 * `basePosition`, resolving `$1`, `${1:default}`, `${1|a,b,c|}`, `$0`, `$VAR`,
 * `${VAR:fallback}`, escaped `\$`/`\}`/`\\`, multi-line coordinate offsets,
 * and mirrored tabstops.
 *
 * Returned tabstops are ordered `1, 2, ..., N, 0` with `$0` always positioned
 * last (an implicit `$0` is appended at the end of the expanded snippet when
 * omitted from `template`).
 */
export function parseSnippet(
  template: string,
  basePosition: IPosition,
  variables?: SnippetVariables,
): ParsedSnippet {
  const { nodes } = parseSnippetNodes(template, 0, false);
  const canonicalDefaults = new Map<number, string>();
  const canonicalChoices = new Map<number, readonly string[]>();
  collectCanonicalDefaults(
    nodes,
    variables,
    canonicalDefaults,
    canonicalChoices,
  );

  const chunks: string[] = [];
  let line = basePosition.lineNumber;
  let col = basePosition.column;

  const tabstopBuckets = new Map<
    number,
    {
      readonly ranges: Range[];
      defaultText: string;
      choices?: readonly string[];
    }
  >();

  const emitText = (value: string): void => {
    if (value.length === 0) {
      return;
    }
    chunks.push(value);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code === CHAR_CR) {
        if (i + 1 < value.length && value.charCodeAt(i + 1) === CHAR_LF) {
          i++;
        }
        line += 1;
        col = 1;
      } else if (code === CHAR_LF) {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
  };

  const renderNodes = (list: readonly SnippetAstNode[]): void => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (node.kind === "text") {
        emitText(node.value);
      } else if (node.kind === "variable") {
        const val = resolveVariableValue(node.name, variables);
        if (
          val !== undefined &&
          (val.length > 0 || node.fallback.length === 0)
        ) {
          emitText(val);
        } else if (node.fallback.length > 0) {
          renderNodes(node.fallback);
        }
      } else {
        const startLine = line;
        const startCol = col;
        const startChunkLen = chunks.length;

        if (node.children.length > 0) {
          renderNodes(node.children);
        } else {
          const mirrored = canonicalDefaults.get(node.index);
          if (mirrored !== undefined && mirrored.length > 0) {
            emitText(mirrored);
          }
        }

        const range = new Range(startLine, startCol, line, col);
        const emitted = chunks.slice(startChunkLen).join("");
        const bucket = tabstopBuckets.get(node.index);
        if (bucket) {
          bucket.ranges.push(range);
        } else {
          const choices = canonicalChoices.get(node.index);
          tabstopBuckets.set(
            node.index,
            choices !== undefined
              ? { ranges: [range], defaultText: emitted, choices }
              : { ranges: [range], defaultText: emitted },
          );
        }
      }
    }
  };

  renderNodes(nodes);

  if (!tabstopBuckets.has(0)) {
    tabstopBuckets.set(0, {
      ranges: [new Range(line, col, line, col)],
      defaultText: "",
    });
  }

  const sortedIndices = Array.from(tabstopBuckets.keys()).sort((a, b) => {
    if (a === 0) return 1;
    if (b === 0) return -1;
    return a - b;
  });

  const tabstops: SnippetTabstop[] = [];
  for (let i = 0; i < sortedIndices.length; i++) {
    const idx = sortedIndices[i];
    const bucket = tabstopBuckets.get(idx)!;
    tabstops.push(
      bucket.choices !== undefined
        ? {
            index: idx,
            ranges: bucket.ranges,
            defaultText: bucket.defaultText,
            choices: bucket.choices,
          }
        : {
            index: idx,
            ranges: bucket.ranges,
            defaultText: bucket.defaultText,
          },
    );
  }

  return {
    text: chunks.join(""),
    tabstops,
  };
}

function indentMultilineTemplate(template: string, lineIndent: string): string {
  if (lineIndent.length === 0) {
    return template;
  }
  return template.replace(/\r\n|\n/g, (newline) => `${newline}${lineIndent}`);
}

interface TrackedSnippetTabstop {
  readonly index: number;
  readonly defaultText: string;
  readonly choices?: readonly string[];
  ranges: Range[];
}

interface ActiveSnippetSession {
  readonly model: ITextModel;
  readonly contentListener: EditorDisposable;
  readonly disposeListener: EditorDisposable;
  readonly tabstops: readonly TrackedSnippetTabstop[];
  activeTabstopPos: number;
}

function computeTextEndPosition(start: IPosition, text: string): IPosition {
  if (text.length === 0) {
    return { lineNumber: start.lineNumber, column: start.column };
  }
  let lineDelta = 0;
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === CHAR_CR) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === CHAR_LF) {
        i++;
      }
      lineDelta++;
      lastLineStart = i + 1;
    } else if (code === CHAR_LF) {
      lineDelta++;
      lastLineStart = i + 1;
    }
  }
  if (lineDelta === 0) {
    return {
      lineNumber: start.lineNumber,
      column: start.column + text.length,
    };
  }
  return {
    lineNumber: start.lineNumber + lineDelta,
    column: 1 + (text.length - lastLineStart),
  };
}

function shiftPosAfterEdit(
  pos: IPosition,
  editEnd: IPosition,
  newEnd: IPosition,
): IPosition {
  if (pos.lineNumber > editEnd.lineNumber) {
    return {
      lineNumber: pos.lineNumber + (newEnd.lineNumber - editEnd.lineNumber),
      column: pos.column,
    };
  }
  return {
    lineNumber: newEnd.lineNumber,
    column: newEnd.column + (pos.column - editEnd.column),
  };
}

function adjustTabstopRangeForEdit(
  range: Range,
  editStart: IPosition,
  editEnd: IPosition,
  newEnd: IPosition,
): Range {
  const start = range.getStartPosition();
  const end = range.getEndPosition();
  const isPureInsert = Position.equals(editStart, editEnd);

  // Pure insertion at an empty tabstop expands it to cover the typed text.
  if (
    isPureInsert &&
    Position.equals(start, end) &&
    Position.equals(editStart, start)
  ) {
    return Range.fromPositions(start, newEnd);
  }

  // Edit strictly before (or ending right at) this range -> shift both ends.
  if (Position.compare(editEnd, start) <= 0) {
    return Range.fromPositions(
      shiftPosAfterEdit(start, editEnd, newEnd),
      shiftPosAfterEdit(end, editEnd, newEnd),
    );
  }

  // Edit strictly after (or starting right at) this range -> unaffected.
  if (Position.compare(end, editStart) <= 0) {
    return range;
  }

  // Exact replacement of the tabstop range -> update range to the new text.
  if (Position.equals(editStart, start) && Position.equals(editEnd, end)) {
    return Range.fromPositions(editStart, newEnd);
  }

  // Edit inside the range -> keep start and shift end.
  if (
    Position.compare(start, editStart) <= 0 &&
    Position.compare(editEnd, end) <= 0
  ) {
    return Range.fromPositions(start, shiftPosAfterEdit(end, editEnd, newEnd));
  }

  // Edit spans across start or end -> clamp conservatively.
  const nextStart = Position.compare(editStart, start) <= 0 ? newEnd : start;
  const nextEnd =
    Position.compare(editEnd, end) < 0
      ? shiftPosAfterEdit(end, editEnd, newEnd)
      : newEnd;
  return Range.fromPositions(nextStart, nextEnd);
}

/**
 * Manages an interactive TextMate/Monaco snippet expansion session on an
 * {@link ITextModel}, tracking tabstop ranges through live document edits and
 * advancing or rewinding across tabstops until `$0` is reached.
 */
export class SnippetController implements EditorDisposable {
  #session: ActiveSnippetSession | null = null;

  /**
   * Expands `template`, replaces `selection` in `model`, starts a tracked
   * tabstop session when numbered tabstops (`$1`..`$N`) exist, and returns the
   * initial cursor {@link Selection}s for the first tabstop (or `$0`).
   */
  insertSnippet(
    model: ITextModel,
    selection: Selection,
    template: string,
    variables?: SnippetVariables,
  ): Selection[] {
    this.cancel();

    const startPos = selection.getStartPosition();
    const currentLine = model.getLineContent(startPos.lineNumber);
    const prefix = currentLine.slice(0, startPos.column - 1);
    const indentMatch = /^([ \t]*)/.exec(prefix);
    const lineIndent = indentMatch ? indentMatch[1] : "";

    const mergedVariables: Record<string, string | undefined> = {
      ...resolveSnippetVariables({
        filePath: model.uri.path,
        selectedText: model.getValueInRange(selection),
        currentLine,
        lineNumber: startPos.lineNumber,
      }),
      ...variables,
    };

    const preparedTemplate = indentMultilineTemplate(template, lineIndent);
    const parsed = parseSnippet(preparedTemplate, startPos, mergedVariables);

    const firstTabstop = parsed.tabstops[0];
    const initialSelections = firstTabstop.ranges.map((r) =>
      Selection.fromRange(r),
    );

    model.pushEditOperations(
      [selection],
      [
        {
          range: selection,
          text: parsed.text,
          forceMoveMarkers: true,
        },
      ],
      () => initialSelections,
    );

    if (firstTabstop.index === 0) {
      return initialSelections;
    }

    const trackedTabstops: TrackedSnippetTabstop[] = parsed.tabstops.map(
      (ts) =>
        ts.choices !== undefined
          ? {
              index: ts.index,
              defaultText: ts.defaultText,
              choices: ts.choices,
              ranges: [...ts.ranges],
            }
          : {
              index: ts.index,
              defaultText: ts.defaultText,
              ranges: [...ts.ranges],
            },
    );

    const contentListener = model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });
    const disposeListener = model.onWillDispose(() => {
      this.cancel();
    });

    this.#session = {
      model,
      contentListener,
      disposeListener,
      tabstops: trackedTabstops,
      activeTabstopPos: 0,
    };

    return this.#readTabstopSelections(this.#session, 0);
  }

  /**
   * Returns `true` when an interactive snippet tabstop session is active.
   */
  isActive(): boolean {
    return this.#session !== null;
  }

  /**
   * Returns the currently active {@link SnippetTabstop} with live tracked
   * ranges, or `null` when no snippet session is active.
   */
  getActiveTabstop(): SnippetTabstop | null {
    if (this.#session === null) {
      return null;
    }
    return this.#materializeTabstop(
      this.#session,
      this.#session.activeTabstopPos,
    );
  }

  /**
   * Advances to the next tabstop and returns {@link Selection}s covering all
   * of its (possibly mirrored) ranges. Reaching `$0` ends the snippet session.
   * Returns `null` when no session is active.
   */
  nextTabstop(): Selection[] | null {
    const session = this.#session;
    if (session === null) {
      return null;
    }

    const nextPos = session.activeTabstopPos + 1;
    session.activeTabstopPos = nextPos;
    const selections = this.#readTabstopSelections(session, nextPos);
    const target = session.tabstops[nextPos];

    if (target.index === 0) {
      this.cancel();
    }

    return selections;
  }

  /**
   * Moves backward to the previous tabstop (clamped at the first tabstop) and
   * returns {@link Selection}s covering all of its ranges. Returns `null` when
   * no session is active.
   */
  prevTabstop(): Selection[] | null {
    const session = this.#session;
    if (session === null) {
      return null;
    }

    if (session.activeTabstopPos > 0) {
      session.activeTabstopPos -= 1;
    }
    return this.#readTabstopSelections(session, session.activeTabstopPos);
  }

  /**
   * Cancels the active snippet session and unsubscribes from model events.
   * Safe to call when no session is active.
   */
  cancel(): void {
    const session = this.#session;
    if (session === null) {
      return;
    }
    this.#session = null;
    session.contentListener.dispose();
    session.disposeListener.dispose();
  }

  /**
   * Disposes the controller and cancels any active snippet session.
   */
  dispose(): void {
    this.cancel();
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    const session = this.#session!;
    if (event.isFlush) {
      this.cancel();
      return;
    }
    for (let c = 0; c < event.changes.length; c++) {
      const change = event.changes[c];
      const editStart = change.range.getStartPosition();
      const editEnd = change.range.getEndPosition();
      const newEnd = computeTextEndPosition(editStart, change.text);

      for (let t = 0; t < session.tabstops.length; t++) {
        const ts = session.tabstops[t];
        ts.ranges = ts.ranges.map((r) =>
          adjustTabstopRangeForEdit(r, editStart, editEnd, newEnd),
        );
      }
    }
  }

  #readTabstopSelections(
    session: ActiveSnippetSession,
    tabstopPos: number,
  ): Selection[] {
    return session.tabstops[tabstopPos].ranges.map((r) =>
      Selection.fromRange(r),
    );
  }

  #materializeTabstop(
    session: ActiveSnippetSession,
    tabstopPos: number,
  ): SnippetTabstop {
    const ts = session.tabstops[tabstopPos];
    const ranges = [...ts.ranges];
    return ts.choices !== undefined
      ? {
          index: ts.index,
          ranges,
          defaultText: ts.defaultText,
          choices: ts.choices,
        }
      : {
          index: ts.index,
          ranges,
          defaultText: ts.defaultText,
        };
  }
}
