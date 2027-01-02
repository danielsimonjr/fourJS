/**
 * Pure TypeScript built-in Shell (`sh` / `bash` / `zsh`) language registration
 * and language service for `@fourjs/ui/editor`: Monarch grammar, language
 * configuration, block/quote/duplicate-function diagnostics, function and
 * variable outline symbols, folding ranges, hover docs, and completions.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import { Range, type IPosition } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { FoldingRangeKind, type FoldingRange } from "./folding-indent.js";
import type { LanguageConfiguration } from "./language-config.js";
import type { LanguageRegistry } from "./language-registry.js";
import { createLiveDiagnostics } from "./live-diagnostics.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { IMonarchLanguage } from "./monarch-tokenizer.js";
import {
  CompletionItemKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Monarch syntax grammar for POSIX Shell / Bash / Zsh scripts. */
export const SHELL_MONARCH_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenizer: {
    root: [
      [/#.*$/, "comment"],
      [
        /\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|in|function|select|return|exit|local|export|readonly|unset|shift|trap|set)\b/,
        "keyword",
      ],
      [/\$\{[^}]+\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?$!-]/, "variable"],
      [/"([^"\\]|\\.)*"/, "string"],
      [/'[^']*'/, "string"],
      [/\b\d+\b/, "number"],
      [/[|&;()<>]/, "delimiter"],
    ],
  },
};

/** Language configuration for Shell scripts. */
export const SHELL_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
  comments: { lineComment: "#" },
  brackets: [
    ["{", "}"],
    ["[", "]"],
    ["(", ")"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
};

/** Shell function declaration extracted by {@link analyzeShellText}. */
export interface ShellFunctionDecl {
  readonly name: string;
  readonly lineNumber: number;
  readonly endLine: number;
}

/** Shell variable assignment extracted by {@link analyzeShellText}. */
export interface ShellVariableDecl {
  readonly name: string;
  readonly exported: boolean;
  readonly lineNumber: number;
}

/** Structural analysis result returned by {@link analyzeShellText}. */
export interface ShellAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly functions: ShellFunctionDecl[];
  readonly variables: ShellVariableDecl[];
}

/** Options accepted by {@link registerShellLanguageFeatures}. */
export interface ShellLanguageFeaturesOptions {
  readonly markerService?: MarkerService;
  readonly owner?: string;
  readonly languageIds?: readonly string[];
}

/** Disposable handle returned by {@link registerShellLanguageFeatures}. */
export interface ShellLanguageFeaturesHandle extends EditorDisposable {
  attachModel(model: ITextModel): EditorDisposable;
}

const SHELL_BUILTINS: Readonly<Record<string, string>> = {
  echo: "Write arguments to standard output.",
  printf: "Format and print data according to a format string.",
  export: "Mark shell variables for export to child processes.",
  local: "Declare a function-scoped local variable.",
  readonly: "Mark variables or functions as read-only.",
  set: "Set or unset shell options and positional parameters.",
  cd: "Change the current working directory.",
  read: "Read a line from standard input into shell variables.",
  exit: "Exit the shell with an optional status code.",
  return: "Return from a shell function with a status code.",
  source: "Execute commands from a file in the current shell.",
  trap: "Catch and handle signals or exit events.",
};

const SHELL_KEYWORDS = [
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "for",
  "select",
  "while",
  "until",
  "do",
  "done",
  "case",
  "esac",
  "function",
  "export",
  "local",
] as const;

type OpenBlock = {
  readonly keyword: string;
  readonly lineNumber: number;
} & (
  | { kind: "if"; needsThen: boolean }
  | { kind: "loop" }
  | { kind: "case"; phase: "head" | "pattern" | "body"; patternDepth: number }
);

type ShellQuote = "'" | '"';

/**
 * Blanks quoted text and drops the comment of one line. Columns are preserved.
 * `open` is the quote that is open at the start of the line.
 */
function maskShellLine(
  line: string,
  open: ShellQuote | null,
): {
  readonly text: string;
  readonly open: ShellQuote | null;
  /** Whether the open quote started on this line. */
  readonly openedHere: boolean;
  /** Whether a backslash joins the next line to this one. */
  readonly joinsNext: boolean;
} {
  let quote = open;
  let openedHere = false;
  let joinsNext = false;
  let text = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && quote !== "'") {
      joinsNext = i + 1 === line.length;
      text += joinsNext ? " " : "  ";
      i++;
    } else if (quote) {
      if (ch === quote) quote = null;
      text += " ";
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      openedHere = true;
      text += " ";
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      break;
    } else {
      text += ch;
    }
  }
  return { text, open: quote, openedHere, joinsNext };
}

interface Heredoc {
  readonly delimiter: string;
  readonly stripTabs: boolean;
  readonly line: number;
  readonly column: number;
}

/** Reads one delimiter word, including shell quote removal. */
function readHeredocDelimiter(line: string, from: number): string | undefined {
  let i = from;
  while (line[i] === " " || line[i] === "\t") i++;
  const start = i;
  if (line[i] === "#") return undefined;
  let quote: ShellQuote | null = null;
  let delimiter = "";
  for (; i < line.length; i++) {
    const ch = line[i];
    if (!quote && /\s|[<>;&|()]/.test(ch)) break;
    if (
      ch === "\\" &&
      (quote === null ||
        (quote === '"' && /["\\$\x60]/.test(line[i + 1] ?? "")))
    ) {
      if (++i === line.length) return undefined;
      delimiter += line[i];
    } else if (ch === quote) {
      quote = null;
    } else if (!quote && (ch === "'" || ch === '"')) {
      quote = ch;
    } else {
      delimiter += ch;
    }
  }
  return i === start || quote !== null ? undefined : delimiter;
}

function heredocsOnLine(raw: string, masked: string, line: number): Heredoc[] {
  const found: Heredoc[] = [];
  let arithmeticDepth = 0;
  for (const token of masked.matchAll(/\(\(|\)\)|(?<!<)<<-?(?!<)/g)) {
    const operator = token[0];
    if (operator === "((") arithmeticDepth++;
    else if (operator === "))")
      arithmeticDepth = Math.max(0, arithmeticDepth - 1);
    else if (arithmeticDepth === 0) {
      const delimiter = readHeredocDelimiter(
        raw,
        token.index + operator.length,
      );
      if (delimiter !== undefined) {
        found.push({
          delimiter,
          stripTabs: operator === "<<-",
          line,
          column: token.index + 1,
        });
      }
    }
  }
  return found;
}

interface MaskedShellLine {
  readonly text: string;
  /** False when the line starts inside a string or a heredoc. */
  readonly startsInCode: boolean;
  /** Whether the line goes on with the command of the line before it. */
  readonly continues: boolean;
  readonly unterminated: ShellQuote | null;
}

/** Masks strings and heredocs, including those that span lines. */
function maskShellLines(lines: readonly string[]): {
  masked: MaskedShellLine[];
  unclosedHeredocs: Heredoc[];
} {
  const out: MaskedShellLine[] = [];
  const pendingHeredocs: Heredoc[] = [];
  const unclosedHeredocs: Heredoc[] = [];
  let quote: ShellQuote | null = null;
  let continues = false;
  while (out.length < lines.length) {
    const index = out.length;
    const startsInCode = quote === null;
    const line = maskShellLine(lines[index], quote);
    quote = line.open;
    let unterminated: ShellQuote | null = null;
    if (quote && line.openedHere) {
      const open: ShellQuote = quote;
      const closes = lines
        .slice(index + 1)
        .some((next) => maskShellLine(next, open).open !== open);
      // Without a closing quote, treat the next line as code again.
      if (!closes) {
        unterminated = open;
        quote = null;
      }
    }
    out.push({ text: line.text, startsInCode, continues, unterminated });
    continues = quote !== null || line.joinsNext;
    for (const heredoc of heredocsOnLine(lines[index], line.text, index + 1)) {
      pendingHeredocs.push(heredoc);
    }
    if (continues) continue;
    for (const heredoc of pendingHeredocs) {
      let closed = false;
      while (out.length < lines.length) {
        const raw = lines[out.length];
        out.push({
          text: "",
          startsInCode: false,
          continues: false,
          unterminated: null,
        });
        const line = heredoc.stripTabs ? raw.replace(/^\t+/, "") : raw;
        if (line === heredoc.delimiter) {
          closed = true;
          break;
        }
      }
      if (!closed) unclosedHeredocs.push(heredoc);
    }
    pendingHeredocs.length = 0;
  }
  return {
    masked: out,
    unclosedHeredocs: unclosedHeredocs.concat(pendingHeredocs),
  };
}

const BLOCK_WORDS = new Set([
  "if",
  "then",
  "elif",
  "else",
  "fi",
  "for",
  "select",
  "while",
  "until",
  "done",
  "case",
  "esac",
]);

/** Words that a command follows. */
const COMMAND_PREFIXES = new Set([
  "if",
  "then",
  "elif",
  "else",
  "while",
  "until",
  "do",
  "!",
  "time",
]);

/** Parser position that a continued line takes over from the line before it. */
interface CommandState {
  /** Whether the next word is a command. */
  command: boolean;
  /** Value of `command` after each open parenthesis closes. */
  readonly resume: boolean[];
}

/**
 * Lists the block keywords that stand where the shell reads a command, and
 * updates `state` to the end of the line.
 */
function* blockKeywords(
  masked: string,
  state: CommandState,
  blocks: readonly OpenBlock[],
): Iterable<string> {
  const text = masked.replace(/\$\{[^}]*\}/g, (m) => "_".repeat(m.length));
  const { resume } = state;
  let { command } = state;
  for (const token of text.matchAll(/;;&|;;|;&|[;&|(){}`]|[^\s;&|(){}`]+/g)) {
    const word = token[0];
    const top = blocks.at(-1);
    if (top?.kind === "case") {
      if (top.phase === "head") {
        if (word === "in") top.phase = "pattern";
        continue;
      }
      if (top.phase === "pattern") {
        const after = text.slice(token.index + word.length).trimStart()[0];
        if (
          word === "esac" &&
          top.patternDepth === 0 &&
          after !== ")" &&
          after !== "|"
        ) {
          yield word;
          command = false;
        } else if (
          word === "(" &&
          (top.patternDepth > 0 ||
            "?*+@!".includes(text[token.index - 1] ?? " "))
        ) {
          top.patternDepth++;
        } else if (word === ")") {
          if (top.patternDepth > 0) top.patternDepth--;
          else {
            top.phase = "body";
            command = true;
          }
        }
        continue;
      }
      if (word === ";;" || word === ";&" || word === ";;&") {
        top.phase = "pattern";
        command = true;
        continue;
      }
    }

    if (word === "(") {
      // The arguments of a command go on after "$(…)".
      resume.push(text[token.index - 1] !== "$");
      command = true;
    } else if (word === ")") {
      command = resume.pop() ?? true;
    } else if (
      word === ";;" ||
      word === ";&" ||
      word === ";;&" ||
      ";&|`".includes(word)
    ) {
      command = true;
    } else if (word === "}") {
      command = false;
    } else if (word !== "{") {
      if (command && BLOCK_WORDS.has(word)) yield word;
      command = command && COMMAND_PREFIXES.has(word);
    }
  }
  state.command = command;
}

/** Registers the built-in `"shell"` language, grammar, and configuration on `registry`. */
export function registerShellLanguage(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
): EditorDisposable {
  registry.register({
    id: "shell",
    extensions: [".sh", ".bash", ".zsh"],
    aliases: ["Shell", "shell", "Bash", "bash", "sh"],
    mimetypes: ["text/x-shellscript"],
  });
  const disposables: EditorDisposable[] = [
    registry.setLanguageConfiguration("shell", SHELL_LANGUAGE_CONFIGURATION),
    registry.setMonarchTokensProvider("shell", SHELL_MONARCH_LANGUAGE),
  ];
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}

/** Analyzes Shell source text for declarations, folds, and syntax diagnostics. */
export function analyzeShellText(text: string): ShellAnalysisResult {
  const lines = text.split(/\r?\n/);
  const diagnostics: IMarkerData[] = [];
  const symbols: DocumentSymbol[] = [];
  const foldingRanges: FoldingRange[] = [];
  const functions: ShellFunctionDecl[] = [];
  const variables: ShellVariableDecl[] = [];
  const seenFunctions = new Map<string, number>();
  const blockStack: OpenBlock[] = [];

  let commentStart: number | null = null;
  let commentEnd = 0;
  const openFunctions: { name: string; startLine: number; depth: number }[] =
    [];
  let braceDepth = 0;
  // A function whose body has not started yet.
  let pending: { name: string; startLine: number } | null = null;
  let commandState: CommandState = { command: true, resume: [] };
  const { masked, unclosedHeredocs } = maskShellLines(lines);

  const finishFunction = (name: string, startLine: number, endLine: number) => {
    functions.push({ name, lineNumber: startLine, endLine });
    if (endLine > startLine) {
      foldingRanges.push({
        start: startLine,
        end: endLine,
        kind: FoldingRangeKind.Region,
      });
    }
    symbols.push({
      name,
      detail: "function",
      kind: SymbolKind.Function,
      range: new Range(startLine, 1, endLine, lines[endLine - 1].length + 1),
      selectionRange: new Range(
        startLine,
        1,
        startLine,
        lines[startLine - 1].length + 1,
      ),
    });
  };

  const flushComment = () => {
    if (commentStart !== null && commentEnd > commentStart) {
      foldingRanges.push({
        start: commentStart,
        end: commentEnd,
        kind: FoldingRangeKind.Comment,
      });
    }
    commentStart = null;
    commentEnd = 0;
  };

  const report = (message: string, lineNumber: number, startColumn = 1) => {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message,
      startLineNumber: lineNumber,
      startColumn,
      endLineNumber: lineNumber,
      endColumn: lines[lineNumber - 1].length + 1,
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed.length === 0) {
      flushComment();
      continue;
    }
    const { text: stripped, startsInCode, continues, unterminated } = masked[i];
    if (!continues) commandState = { command: true, resume: [] };
    if (startsInCode && trimmed.startsWith("#")) {
      if (commentStart === null) commentStart = lineNumber;
      commentEnd = lineNumber;
      continue;
    }
    flushComment();

    if (unterminated) {
      diagnostics.push({
        severity: MarkerSeverity.Error,
        message: `Unterminated ${unterminated === "'" ? "single" : "double"}-quoted string.`,
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: raw.length + 1,
      });
    }

    if (pending) {
      const { name, startLine } = pending;
      pending = null;
      if (/^\s*\{/.test(stripped)) {
        openFunctions.push({ name, startLine, depth: braceDepth });
      } else {
        finishFunction(name, startLine, startLine);
      }
    }

    const fnMatch =
      !continues &&
      /^\s*(?:function\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(\s*\))?|([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\))\s*(\{)?/.exec(
        stripped,
      );
    if (fnMatch) {
      const name = fnMatch[1] ?? fnMatch[2];
      const prev = seenFunctions.get(name);
      if (prev !== undefined) {
        diagnostics.push({
          severity: MarkerSeverity.Warning,
          message: `Duplicate function '${name}' (first defined on line ${prev}).`,
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: raw.length + 1,
        });
      } else {
        seenFunctions.set(name, lineNumber);
      }
      if (fnMatch[3]) {
        openFunctions.push({ name, startLine: lineNumber, depth: braceDepth });
      } else if (stripped.slice(fnMatch[0].length).trim() === "") {
        pending = { name, startLine: lineNumber };
      } else {
        finishFunction(name, lineNumber, lineNumber);
      }
    }

    for (const ch of stripped) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    }
    for (
      let open = openFunctions.at(-1);
      open && braceDepth <= open.depth;
      open = openFunctions.at(-1)
    ) {
      openFunctions.pop();
      const { name, startLine } = open;
      finishFunction(name, startLine, lineNumber);
    }

    const varMatch =
      !continues &&
      /^\s*(export\s+|local\s+|readonly\s+)?([A-Za-z_][A-Za-z0-9_]*)=/.exec(
        stripped,
      );
    if (varMatch) {
      const exported = (varMatch[1] ?? "").trim() === "export";
      const name = varMatch[2];
      variables.push({ name, exported, lineNumber });
      symbols.push({
        name,
        detail: exported ? "exported" : "variable",
        kind: SymbolKind.Variable,
        range: new Range(lineNumber, 1, lineNumber, raw.length + 1),
        selectionRange: new Range(lineNumber, 1, lineNumber, raw.length + 1),
      });
    }

    for (const word of blockKeywords(stripped, commandState, blockStack)) {
      const top = blockStack.at(-1);
      if (word === "if") {
        blockStack.push({
          kind: "if",
          keyword: word,
          lineNumber,
          needsThen: true,
        });
      } else if (
        word === "for" ||
        word === "select" ||
        word === "while" ||
        word === "until"
      ) {
        blockStack.push({ kind: "loop", keyword: word, lineNumber });
      } else if (word === "case") {
        blockStack.push({
          kind: "case",
          keyword: word,
          lineNumber,
          phase: "head",
          patternDepth: 0,
        });
      } else if (word === "then" || word === "elif" || word === "else") {
        if (top?.kind === "if") {
          if (word !== "then" && top.needsThen)
            report("Expected 'then' before '" + word + "'.", lineNumber);
          top.needsThen = word === "elif";
        }
      } else {
        const expectedKind =
          word === "fi" ? "if" : word === "done" ? "loop" : "case";
        if (top?.kind === expectedKind) {
          if (top.kind === "if" && top.needsThen)
            report("Expected 'then' before 'fi'.", lineNumber);
          blockStack.pop();
          if (lineNumber > top.lineNumber) {
            foldingRanges.push({
              start: top.lineNumber,
              end: lineNumber,
              kind: FoldingRangeKind.Region,
            });
          }
        } else {
          report(
            "Unexpected '" + word + "' without matching opening block.",
            lineNumber,
          );
        }
      }
    }
  }

  flushComment();
  if (pending) {
    report(
      "Missing body for function '" + pending.name + "'.",
      pending.startLine,
    );
    finishFunction(pending.name, pending.startLine, pending.startLine);
  }
  for (const { name, startLine } of openFunctions.reverse()) {
    report("Unclosed function '" + name + "'.", startLine);
    finishFunction(name, startLine, lines.length);
  }
  for (const { delimiter, line, column } of unclosedHeredocs) {
    report("Unterminated heredoc '" + delimiter + "'.", line, column);
  }

  for (const unclosed of blockStack) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: `Unclosed '${unclosed.keyword}' block starting on line ${unclosed.lineNumber}.`,
      startLineNumber: unclosed.lineNumber,
      startColumn: 1,
      endLineNumber: unclosed.lineNumber,
      endColumn: (lines[unclosed.lineNumber - 1]?.length ?? 0) + 1,
    });
  }

  return { diagnostics, symbols, foldingRanges, functions, variables };
}

function wordAt(
  line: string,
  column: number,
): {
  readonly word: string;
  readonly start: number;
  readonly end: number;
} | null {
  const idx = Math.max(0, Math.min(line.length, column - 1));
  let start = idx;
  let end = idx;
  while (start > 0 && /[A-Za-z0-9_]/.test(line[start - 1])) start--;
  while (end < line.length && /[A-Za-z0-9_]/.test(line[end])) end++;
  if (start === end) return null;
  return { word: line.slice(start, end), start: start + 1, end: end + 1 };
}

/** Registers Shell symbols, folds, hover, completions, and live diagnostics on `registry`. */
export function registerShellLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: ShellLanguageFeaturesOptions = {},
): ShellLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "shell-service";
  const languageIds = options.languageIds ?? ["shell"];
  const disposables: EditorDisposable[] = [];

  for (const languageId of languageIds) {
    disposables.push(
      registry.registerDocumentSymbolProvider(languageId, {
        provideDocumentSymbols(model) {
          return analyzeShellText(model.getValue()).symbols;
        },
      }),
    );
    disposables.push(
      registry.registerFoldingRangeProvider(languageId, {
        provideFoldingRanges(model) {
          return analyzeShellText(model.getValue()).foldingRanges;
        },
      }),
    );
    disposables.push(
      registry.registerHoverProvider(languageId, {
        provideHover(model, position: IPosition) {
          const line = model.getLineContent(position.lineNumber);
          const hit = wordAt(line, position.column);
          if (!hit) return null;
          const range = new Range(
            position.lineNumber,
            hit.start,
            position.lineNumber,
            hit.end,
          );
          if (Object.hasOwn(SHELL_BUILTINS, hit.word)) {
            return {
              range,
              contents: [
                {
                  value: `Shell builtin \`${hit.word}\`: ${SHELL_BUILTINS[hit.word]}`,
                },
              ],
            };
          }
          const analysis = analyzeShellText(model.getValue());
          const fn = analysis.functions.find((f) => f.name === hit.word);
          if (fn) {
            return {
              range,
              contents: [
                {
                  value: `Shell function \`${fn.name}()\` (line ${fn.lineNumber})`,
                },
              ],
            };
          }
          const variable = analysis.variables.find((v) => v.name === hit.word);
          if (variable) {
            return {
              range,
              contents: [
                {
                  value: `${variable.exported ? "Exported" : "Shell"} variable \`${variable.name}\` (line ${variable.lineNumber})`,
                },
              ],
            };
          }
          return null;
        },
      }),
    );
    disposables.push(
      registry.registerCompletionItemProvider(languageId, {
        triggerCharacters: ["$"],
        provideCompletionItems(model, position: IPosition) {
          const analysis = analyzeShellText(model.getValue());
          const line = model.getLineContent(position.lineNumber);
          const before = line.slice(0, position.column - 1);
          const m = /([A-Za-z0-9_]*)$/.exec(before);
          const len = m ? m[1].length : 0;
          const range = new Range(
            position.lineNumber,
            position.column - len,
            position.lineNumber,
            position.column,
          );
          const suggestions: CompletionItem[] = [];
          const seen = new Set<string>();
          for (const kw of SHELL_KEYWORDS) {
            seen.add(kw);
            suggestions.push({
              label: kw,
              kind: CompletionItemKind.Keyword,
              insertText: kw,
              range,
            });
          }
          for (const [name, doc] of Object.entries(SHELL_BUILTINS)) {
            if (seen.has(name)) continue;
            seen.add(name);
            suggestions.push({
              label: name,
              kind: CompletionItemKind.Function,
              detail: doc,
              insertText: name,
              range,
            });
          }
          for (const fn of analysis.functions) {
            if (seen.has(fn.name)) continue;
            seen.add(fn.name);
            suggestions.push({
              label: fn.name,
              kind: CompletionItemKind.Function,
              detail: `Line ${fn.lineNumber}`,
              insertText: fn.name,
              range,
            });
          }
          for (const v of analysis.variables) {
            if (seen.has(v.name)) continue;
            seen.add(v.name);
            suggestions.push({
              label: v.name,
              kind: CompletionItemKind.Variable,
              detail: v.exported ? "Exported variable" : "Variable",
              insertText: v.name,
              range,
            });
          }
          return { suggestions };
        },
      }),
    );
  }

  const diagnostics = createLiveDiagnostics(
    (model) =>
      markerService.setModelMarkers(
        model,
        owner,
        analyzeShellText(model.getValue()).diagnostics,
      ),
    (model) => markerService.setModelMarkers(model, owner, []),
    languageIds,
  );
  return {
    attachModel: diagnostics.attachModel,
    dispose() {
      diagnostics.dispose();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
