import type { ITextModel } from "../model/text-model-types.js";
import type { EditorDisposable } from "../model/uri-events.js";

/**
 * Keeps diagnostics current for attached models: refreshes on each content change, clears them when
 * the model changes to a language outside `languageIds` (and resumes when it changes back) and
 * clears them when the last attachment of a model is disposed.
 */
export function createLiveDiagnostics(
  refresh: (model: ITextModel) => void,
  clear: (model: ITextModel) => void,
  languageIds: readonly string[],
): EditorDisposable & {
  readonly attachModel: (model: ITextModel) => EditorDisposable;
} {
  const models = new Map<ITextModel, { references: number; detach(): void }>();
  let disposed = false;

  return {
    attachModel(model) {
      if (disposed || model.isDisposed()) return { dispose() {} };
      let attachment = models.get(model);
      if (!attachment) {
        let active = true;
        const content = model.onDidChangeContent(() => {
          if (active) refresh(model);
        });
        const language = model.onDidChangeLanguage(() => {
          active = languageIds.includes(model.getLanguageId());
          if (active) refresh(model);
          else clear(model);
        });
        const modelDisposal = model.onWillDispose(detach);
        function detach() {
          if (models.get(model)?.detach !== detach) return;
          models.delete(model);
          content.dispose();
          language.dispose();
          modelDisposal.dispose();
          clear(model);
        }
        attachment = { references: 0, detach };
        models.set(model, attachment);
        refresh(model);
      }

      attachment.references++;
      let held: typeof attachment | undefined = attachment;
      return {
        dispose() {
          const current = held;
          if (!current) return;
          held = undefined;
          if (--current.references === 0) current.detach();
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const attachment of models.values()) attachment.detach();
    },
  };
}
