/**
 * Deterministic editor macro recorder and replay registry for
 * `@fourjs/ui/editor`. Records typing, commands, cursor moves, selections, and
 * explicit edits, serializes macros safely to/from JSON, and replays them with
 * bounded step limits.
 */

import {
  type IPosition,
  type IRange,
  type ISelection,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { IIdentifiedSingleEditOperation } from "../model/uri-events.js";

/** Default hard cap on total executed steps during one macro replay. */
export const DEFAULT_MAX_MACRO_REPLAY_STEPS = 10_000;

/** Single recorded action inside an {@link EditorMacroDefinition}. */
export type EditorMacroStep =
  | { readonly kind: "type"; readonly text: string }
  | {
      readonly kind: "command";
      readonly commandId: string;
      readonly args?: readonly unknown[];
    }
  | {
      readonly kind: "cursor";
      readonly lineNumber: number;
      readonly column: number;
    }
  | {
      readonly kind: "selection";
      readonly selectionStartLineNumber: number;
      readonly selectionStartColumn: number;
      readonly positionLineNumber: number;
      readonly positionColumn: number;
    }
  | {
      readonly kind: "edit";
      readonly range: {
        readonly startLineNumber: number;
        readonly startColumn: number;
        readonly endLineNumber: number;
        readonly endColumn: number;
      };
      readonly text: string | null;
    };

/** Named, serializable editor macro. */
export interface EditorMacroDefinition {
  readonly name: string;
  readonly description?: string;
  readonly steps: readonly EditorMacroStep[];
}

/**
 * Minimal editor target contract satisfied by {@link CodeEditor} and test
 * doubles for {@link EditorMacroRegistry.replay}.
 */
export interface EditorMacroReplayTarget {
  getModel(): ITextModel | null;
  getPosition(): IPosition | null;
  setPosition(position: IPosition, source?: string): void;
  setSelection(selection: ISelection, source?: string): void;
  executeEdits(
    source: string | null | undefined,
    edits: readonly IIdentifiedSingleEditOperation[],
  ): boolean;
  trigger(
    source: string | null | undefined,
    handlerId: string,
    payload?: unknown,
  ): void;
  executeCommand(
    source: string | null | undefined,
    commandId: string,
    ...args: unknown[]
  ): unknown;
}

/** Options accepted by {@link EditorMacroRegistry.replay}. */
export interface EditorMacroReplayOptions {
  /** Number of consecutive iterations to run (defaults to `1`). */
  readonly count?: number;
  /** Maximum total steps allowed across all iterations (defaults to `10_000`). */
  readonly maxSteps?: number;
  /** Source identifier passed to editor edit/command APIs. */
  readonly source?: string;
}

/** Summary returned by {@link EditorMacroRegistry.replay}. */
export interface EditorMacroReplayResult {
  readonly macroName: string;
  readonly iterations: number;
  readonly executedSteps: number;
  readonly truncated: boolean;
}

function snapshotCommandArgs(args: readonly unknown[]): unknown[] {
  const ancestors = new Set<object>();
  const invalid = () =>
    new TypeError("Macro command arguments must be JSON data.");

  function copy(value: unknown): unknown {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" &&
        Number.isFinite(value) &&
        !Object.is(value, -0))
    ) {
      return value;
    }
    if (typeof value !== "object" || value === null || ancestors.has(value))
      throw invalid();

    ancestors.add(value);
    let result: unknown;
    if (Array.isArray(value)) {
      if (Reflect.ownKeys(value).length !== value.length + 1) throw invalid();
      result = Array.from({ length: value.length }, (_, index) => {
        const item = Object.getOwnPropertyDescriptor(value, index);
        if (!item || !("value" in item)) throw invalid();
        return copy(item.value);
      });
    } else {
      const prototype: unknown = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) throw invalid();
      result = Object.fromEntries(
        Reflect.ownKeys(value).map((key) => {
          const item = Object.getOwnPropertyDescriptor(value, key);
          if (
            typeof key !== "string" ||
            !item?.enumerable ||
            !("value" in item)
          )
            throw invalid();
          return [key, copy(item.value)];
        }),
      );
    }
    ancestors.delete(value);
    return result;
  }

  return Array.from(args, copy);
}

function snapshotMacro(macro: EditorMacroDefinition): EditorMacroDefinition {
  return {
    name: macro.name.trim(),
    ...(macro.description !== undefined
      ? { description: macro.description }
      : {}),
    steps: macro.steps.map((step) =>
      step.kind === "command" && step.args !== undefined
        ? { ...step, args: snapshotCommandArgs(step.args) }
        : step,
    ),
  };
}

/** Stateful recorder capturing {@link EditorMacroStep} items into a macro. */
export class EditorMacroRecorder {
  #recording = false;
  #paused = false;
  #steps: EditorMacroStep[] = [];

  /** Whether recording is currently active. */
  get isRecording(): boolean {
    return this.#recording;
  }

  /** Whether an active recording is currently paused. */
  get isPaused(): boolean {
    return this.#paused;
  }

  /** Number of captured steps in the current recording buffer. */
  get stepCount(): number {
    return this.#steps.length;
  }

  /** Starts a fresh recording session, clearing any prior unsaved steps. */
  start(): void {
    this.#steps = [];
    this.#recording = true;
    this.#paused = false;
  }

  /** Temporarily pauses step capture without discarding recorded steps. */
  pause(): void {
    if (this.#recording) this.#paused = true;
  }

  /** Resumes step capture after {@link pause}. */
  resume(): void {
    if (this.#recording) this.#paused = false;
  }

  /** Captures a typed text step when actively recording and not paused. */
  recordType(text: string): void {
    if (!this.#recording || this.#paused) return;
    this.#steps.push({ kind: "type", text });
  }

  /** Captures a command invocation step when actively recording and not paused. */
  recordCommand(commandId: string, ...args: unknown[]): void {
    if (!this.#recording || this.#paused) return;
    this.#steps.push(
      args.length > 0
        ? { kind: "command", commandId, args: snapshotCommandArgs(args) }
        : { kind: "command", commandId },
    );
  }

  /** Captures an absolute cursor movement when actively recording and not paused. */
  recordCursor(position: IPosition): void {
    if (!this.#recording || this.#paused) return;
    this.#steps.push({
      kind: "cursor",
      lineNumber: position.lineNumber,
      column: position.column,
    });
  }

  /** Captures an explicit selection change when actively recording and not paused. */
  recordSelection(selection: ISelection): void {
    if (!this.#recording || this.#paused) return;
    this.#steps.push({
      kind: "selection",
      selectionStartLineNumber: selection.selectionStartLineNumber,
      selectionStartColumn: selection.selectionStartColumn,
      positionLineNumber: selection.positionLineNumber,
      positionColumn: selection.positionColumn,
    });
  }

  /** Captures an explicit text edit operation when actively recording and not paused. */
  recordEdit(range: IRange, text: string | null): void {
    if (!this.#recording || this.#paused) return;
    this.#steps.push({
      kind: "edit",
      range: {
        startLineNumber: range.startLineNumber,
        startColumn: range.startColumn,
        endLineNumber: range.endLineNumber,
        endColumn: range.endColumn,
      },
      text,
    });
  }

  /** Stops recording and returns an immutable {@link EditorMacroDefinition}. */
  stop(name: string, description?: string): EditorMacroDefinition {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      throw new Error("Macro name must be a non-empty string.");
    }
    this.#recording = false;
    this.#paused = false;
    const steps = this.#steps.slice();
    this.#steps = [];
    return description !== undefined
      ? { name: trimmed, description, steps }
      : { name: trimmed, steps };
  }
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function isValidStep(raw: unknown): raw is EditorMacroStep {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case "type":
      return typeof r.text === "string";
    case "command":
      return (
        typeof r.commandId === "string" &&
        r.commandId.length > 0 &&
        (r.args === undefined || Array.isArray(r.args))
      );
    case "cursor":
      return isPositiveInt(r.lineNumber) && isPositiveInt(r.column);
    case "selection":
      return (
        isPositiveInt(r.selectionStartLineNumber) &&
        isPositiveInt(r.selectionStartColumn) &&
        isPositiveInt(r.positionLineNumber) &&
        isPositiveInt(r.positionColumn)
      );
    case "edit": {
      if (typeof r.range !== "object" || r.range === null) return false;
      const rng = r.range as Record<string, unknown>;
      return (
        isPositiveInt(rng.startLineNumber) &&
        isPositiveInt(rng.startColumn) &&
        isPositiveInt(rng.endLineNumber) &&
        isPositiveInt(rng.endColumn) &&
        (r.text === null || typeof r.text === "string")
      );
    }
    default:
      return false;
  }
}

/** Named storage, JSON serialization, and bounded replay engine for editor macros. */
export class EditorMacroRegistry {
  readonly #macros = new Map<string, EditorMacroDefinition>();

  /** Registers or replaces a named macro definition. */
  register(macro: EditorMacroDefinition): void {
    const name = macro.name.trim();
    if (name.length === 0) {
      throw new Error("Macro name must be a non-empty string.");
    }
    this.#macros.set(name, snapshotMacro(macro));
  }

  /** Looks up a macro by name, returning `null` if absent. */
  get(name: string): EditorMacroDefinition | null {
    return this.#macros.get(name) ?? null;
  }

  /** Lists all registered macros in insertion order. */
  list(): readonly EditorMacroDefinition[] {
    return Array.from(this.#macros.values());
  }

  /** Removes a macro by name; returns `true` when removed. */
  remove(name: string): boolean {
    return this.#macros.delete(name);
  }

  /** Serializes all registered macros to formatted JSON. */
  toJson(): string {
    return JSON.stringify(this.list(), null, 2);
  }

  /**
   * Parses and registers macros from untrusted JSON produced by {@link toJson}.
   * Throws an `Error` if the payload is malformed or contains invalid steps, and
   * then registers no macro.
   */
  fromJson(json: string): number {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (err) {
      throw new Error("Invalid macro JSON payload.", { cause: err });
    }
    if (!Array.isArray(parsed)) {
      throw new Error("Expected a JSON array of macro definitions.");
    }
    const macros: EditorMacroDefinition[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) {
        throw new Error("Invalid macro entry in JSON payload.");
      }
      const record = item as Record<string, unknown>;
      if (
        typeof record.name !== "string" ||
        record.name.trim().length === 0 ||
        (record.description !== undefined &&
          typeof record.description !== "string") ||
        !Array.isArray(record.steps) ||
        !record.steps.every(isValidStep)
      ) {
        throw new Error("Malformed macro definition in JSON payload.");
      }
      macros.push({
        name: record.name,
        description: record.description,
        steps: record.steps,
      });
    }
    for (const macro of macros.map(snapshotMacro))
      this.#macros.set(macro.name, macro);
    return macros.length;
  }

  /**
   * Replays a registered macro (by name) or inline {@link EditorMacroDefinition}
   * against `target`, enforcing `maxSteps` to prevent runaway execution.
   * Throws a `RangeError` for non-finite limits and an `Error` for a rejected edit.
   */
  replay(
    macroOrName: string | EditorMacroDefinition,
    target: EditorMacroReplayTarget,
    options: EditorMacroReplayOptions = {},
  ): EditorMacroReplayResult {
    let macro: EditorMacroDefinition;
    if (typeof macroOrName === "string") {
      const resolved = this.get(macroOrName);
      if (!resolved) {
        throw new Error(`Unknown editor macro '${macroOrName}'.`);
      }
      macro = resolved;
    } else {
      macro = macroOrName;
    }
    const requestedCount = options.count ?? 1;
    const requestedSteps = options.maxSteps ?? DEFAULT_MAX_MACRO_REPLAY_STEPS;
    if (!Number.isFinite(requestedCount) || !Number.isFinite(requestedSteps)) {
      throw new RangeError("Macro replay count and maxSteps must be finite.");
    }
    const count =
      macro.steps.length === 0 ? 0 : Math.max(0, Math.floor(requestedCount));
    const maxSteps = Math.max(0, Math.floor(requestedSteps));
    const source = options.source ?? `macro:${macro.name}`;

    let executedSteps = 0;
    let iterations = 0;
    let truncated = false;

    outer: for (let iter = 0; iter < count; iter++) {
      for (const step of macro.steps) {
        if (executedSteps >= maxSteps) {
          truncated = true;
          break outer;
        }
        switch (step.kind) {
          case "type":
            target.trigger(source, "type", { text: step.text });
            break;
          case "command": {
            const args = step.args ?? [];
            target.executeCommand(
              source,
              step.commandId,
              ...(typeof macroOrName === "string"
                ? snapshotCommandArgs(args)
                : args),
            );
            break;
          }
          case "cursor":
            target.setPosition(
              { lineNumber: step.lineNumber, column: step.column },
              source,
            );
            break;
          case "selection":
            target.setSelection(
              {
                selectionStartLineNumber: step.selectionStartLineNumber,
                selectionStartColumn: step.selectionStartColumn,
                positionLineNumber: step.positionLineNumber,
                positionColumn: step.positionColumn,
              },
              source,
            );
            break;
          case "edit":
            if (
              !target.executeEdits(source, [
                {
                  range: step.range,
                  text: step.text,
                },
              ])
            ) {
              throw new Error(
                `Macro "${macro.name}" edit rejected at step ${executedSteps + 1}.`,
              );
            }
            break;
        }
        executedSteps++;
      }
      iterations++;
    }

    return {
      macroName: macro.name,
      iterations,
      executedSteps,
      truncated,
    };
  }
}
