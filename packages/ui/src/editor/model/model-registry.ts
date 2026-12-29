/**
 * URI-keyed text model registry (`ModelRegistry`) and default singleton
 * helpers for the `@fourjs/ui` code editor subsystem.
 *
 * Lifecycle events (`onDidCreateModel`, `onWillDisposeModel`), URI lookup, and
 * automatic disposal cleanup are compatible with the MIT-licensed Monaco Editor
 * / VS Code `editor` namespace model registry API.
 */

import { FourError } from "@fourjs/core";

import type { ITextModel, ITextModelOptions } from "./text-model-types.js";
import { TextModel } from "./text-model.js";
import { EventSignal, Uri, type IEvent } from "./uri-events.js";

/** Lazy singleton backing module-level model registry helpers. */
let defaultRegistry: ModelRegistry | null = null;

/**
 * Registry managing active {@link TextModel} instances keyed by canonical
 * {@link Uri} string, with lifecycle events and automatic cleanup on disposal.
 */
export class ModelRegistry {
  readonly #models = new Map<string, TextModel>();
  readonly #onDidCreateModel = new EventSignal<TextModel>();
  readonly #onWillDisposeModel = new EventSignal<TextModel>();
  #nextUriCounter = 1;

  /** Event fired immediately after a model is created and registered. */
  readonly onDidCreateModel: IEvent<TextModel> = this.#onDidCreateModel.event;

  /** Event fired immediately before a registered model is disposed. */
  readonly onWillDisposeModel: IEvent<TextModel> =
    this.#onWillDisposeModel.event;

  /**
   * Creates and registers a new {@link TextModel}.
   *
   * When `uri` is omitted, a deterministic `inmemory://model/<counter>` URI is
   * assigned. Throws `FourError` (`INVALID_APPLICATION_STATE`) if an
   * active model with the same canonical URI already exists.
   */
  createModel(
    value: string,
    language = "plaintext",
    uri?: Uri,
    options?: ITextModelOptions,
  ): TextModel {
    let resolvedUri: Uri;
    if (uri !== undefined) {
      resolvedUri = uri;
    } else {
      let candidate: Uri;
      do {
        candidate = Uri.parse(`inmemory://model/${this.#nextUriCounter++}`);
      } while (this.#models.has(candidate.toString()));
      resolvedUri = candidate;
    }

    const key = resolvedUri.toString();
    if (this.#models.has(key)) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `A model with URI ${JSON.stringify(key)} is already registered.`,
        { context: { uri: key } },
      );
    }

    const model = new TextModel(value, language, resolvedUri, options);
    this.#models.set(key, model);

    model.onWillDispose(() => {
      if (this.#models.get(key) === model) {
        this.#models.delete(key);
      }
      this.#onWillDisposeModel.fire(model);
    });

    this.#onDidCreateModel.fire(model);
    return model;
  }

  /**
   * Looks up an active model by {@link Uri} or URI string, returning `null` if
   * not registered.
   */
  getModel(uri: Uri | string): TextModel | null {
    if (typeof uri === "string") {
      return (
        this.#models.get(uri) ??
        this.#models.get(Uri.parse(uri).toString()) ??
        null
      );
    }
    return this.#models.get(uri.toString()) ?? null;
  }

  /** Returns a snapshot array of all active models registered in insertion order. */
  getModels(): TextModel[] {
    return Array.from(this.#models.values());
  }

  /** Updates the language identifier of `model`. */
  setModelLanguage(model: ITextModel, languageId: string): void {
    model.setLanguage(languageId);
  }

  /** Disposes every active model managed by this registry. */
  disposeAll(): void {
    const snapshot = this.getModels();
    for (const model of snapshot) {
      model.dispose();
    }
  }
}

/**
 * Returns the lazily created default {@link ModelRegistry} singleton.
 */
export function getDefaultModelRegistry(): ModelRegistry {
  if (defaultRegistry === null) {
    defaultRegistry = new ModelRegistry();
  }
  return defaultRegistry;
}

/**
 * Creates and registers a {@link TextModel} in the default {@link ModelRegistry}.
 */
export function createModel(
  value: string,
  language?: string,
  uri?: Uri,
  options?: ITextModelOptions,
): TextModel {
  return getDefaultModelRegistry().createModel(value, language, uri, options);
}

/**
 * Retrieves an active {@link TextModel} from the default {@link ModelRegistry}
 * by {@link Uri} or URI string, or `null` if not found.
 */
export function getModel(uri: Uri | string): TextModel | null {
  return getDefaultModelRegistry().getModel(uri);
}

/**
 * Returns all active {@link TextModel} instances in the default
 * {@link ModelRegistry}.
 */
export function getModels(): TextModel[] {
  return getDefaultModelRegistry().getModels();
}

/**
 * Sets the language identifier of `model` via the default {@link ModelRegistry}.
 */
export function setModelLanguage(model: ITextModel, languageId: string): void {
  getDefaultModelRegistry().setModelLanguage(model, languageId);
}

/**
 * Subscribes to model creation events on the default {@link ModelRegistry}.
 */
export const onDidCreateModel: IEvent<TextModel> = (listener) =>
  getDefaultModelRegistry().onDidCreateModel(listener);

/**
 * Subscribes to model disposal events on the default {@link ModelRegistry}.
 */
export const onWillDisposeModel: IEvent<TextModel> = (listener) =>
  getDefaultModelRegistry().onWillDisposeModel(listener);
