import type { IMarkerData, MarkerService } from "../model/markers.js";
import type { ModelRegistry } from "../model/model-registry.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { EditorDisposable } from "../model/uri-events.js";

/** Settings of {@link createLiveDiagnostics}. */
export interface LiveDiagnosticsOptions {
  readonly markerService: MarkerService;
  /** Owner of the published markers. */
  readonly owner: string;
  /** Languages that receive markers. */
  readonly languageIds: readonly string[];
  readonly analyze: (model: ITextModel) => readonly IMarkerData[];
  /** Attaches each present and future model of this registry. */
  readonly modelRegistry?: ModelRegistry;
}

/**
 * Publishes the markers of `analyze` for attached models and keeps them current. A model receives
 * markers only while its language is one of `languageIds`. The markers go away when the language
 * changes to a different one, when the last attachment of the model is released, when the model is
 * disposed, and when the returned handle is disposed.
 */
export function createLiveDiagnostics({
  markerService,
  owner,
  languageIds,
  analyze,
  modelRegistry,
}: LiveDiagnosticsOptions): EditorDisposable & {
  readonly attachModel: (model: ITextModel) => EditorDisposable;
} {
  const models = new Map<ITextModel, { references: number; detach(): void }>();
  let disposed = false;

  const attachModel = (model: ITextModel): EditorDisposable => {
    if (disposed || model.isDisposed()) return { dispose() {} };
    let attachment = models.get(model);
    if (attachment) attachment.references++;
    else {
      let publishing = false;
      const clear = () => {
        if (!publishing) return;
        // A marker listener can publish again, so reset the flag first.
        publishing = false;
        markerService.setModelMarkers(model, owner, []);
      };
      const update = () => {
        if (!languageIds.includes(model.getLanguageId())) return clear();
        publishing = true;
        markerService.setModelMarkers(model, owner, analyze(model));
      };
      const subscriptions = [
        model.onDidChangeContent(update),
        model.onDidChangeLanguage(update),
        model.onWillDispose(detach),
      ];
      function detach() {
        models.delete(model);
        for (const subscription of subscriptions) subscription.dispose();
        clear();
      }
      attachment = { references: 1, detach };
      models.set(model, attachment);
      // A marker listener can attach and release the model again in this call.
      update();
    }

    const shared = attachment;
    let released = false;
    return {
      dispose() {
        if (released || models.get(model) !== shared) return;
        released = true;
        if (--shared.references === 0) shared.detach();
      },
    };
  };

  const created = modelRegistry?.onDidCreateModel(attachModel);
  for (const model of modelRegistry?.getModels() ?? []) attachModel(model);

  return {
    attachModel,
    dispose() {
      disposed = true;
      created?.dispose();
      for (const attachment of models.values()) attachment.detach();
    },
  };
}
