import type { IMarkerData, MarkerService } from "../model/markers.js";
import type { ModelRegistry } from "../model/model-registry.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { EditorDisposable } from "../model/uri-events.js";

/** Publishes the markers of analyze for each model whose language matches, until it is disposed. */
export function registerLanguageDiagnostics(
  modelRegistry: ModelRegistry,
  markerService: MarkerService,
  owner: string,
  matchesLanguage: (languageId: string) => boolean,
  analyze: (text: string) => readonly IMarkerData[],
): EditorDisposable {
  const tracked = new Map<ITextModel, EditorDisposable>();
  const track = (model: ITextModel): void => {
    if (tracked.has(model)) return;
    let active = false;
    const update = () => {
      if (matchesLanguage(model.getLanguageId())) {
        active = true;
        markerService.setModelMarkers(model, owner, analyze(model.getValue()));
      } else if (active) {
        active = false;
        markerService.setModelMarkers(model, owner, []);
      }
    };
    const content = model.onDidChangeContent(update);
    const language = model.onDidChangeLanguage(update);
    tracked.set(model, {
      dispose() {
        content.dispose();
        language.dispose();
        if (active) markerService.setModelMarkers(model, owner, []);
      },
    });
    update();
  };
  const created = modelRegistry.onDidCreateModel(track);
  const removed = modelRegistry.onWillDisposeModel((model) => {
    tracked.get(model)?.dispose();
    tracked.delete(model);
  });
  for (const model of modelRegistry.getModels()) track(model);
  return {
    dispose() {
      created.dispose();
      removed.dispose();
      for (const subscription of tracked.values()) subscription.dispose();
      tracked.clear();
    },
  };
}
