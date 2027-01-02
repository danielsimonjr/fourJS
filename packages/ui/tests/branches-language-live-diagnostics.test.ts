import { describe, expect, it, vi } from "vitest";
import {
  LanguageRegistry,
  MarkerService,
  ModelRegistry,
  TextModel,
  Uri,
  registerCssLanguageFeatures,
  registerIniLanguageFeatures,
  registerJsTsLanguageFeatures,
  registerShellLanguageFeatures,
  registerSqlLanguageFeatures,
} from "../src/editor/index.js";

interface RegistryOptions {
  readonly modelRegistry: ModelRegistry;
  readonly markerService: MarkerService;
}

describe("live diagnostics after a language change", () => {
  it.each([
    ["ini", registerIniLanguageFeatures, "[open"],
    ["sql", registerSqlLanguageFeatures, "select 'open"],
    ["shell", registerShellLanguageFeatures, "echo 'open"],
  ] as const)(
    "clears %s markers for an unrelated language and restores them",
    (language, register, broken) => {
      const markers = new MarkerService();
      const handle = register(new LanguageRegistry(), {
        markerService: markers,
      });
      const model = new TextModel(
        broken,
        language,
        Uri.parse(`inmemory://live.${language}`),
      );
      const count = () =>
        markers.getModelMarkers({ resource: model.uri }).length;

      handle.attachModel(model);
      const initial = count();
      expect(initial).toBeGreaterThan(0);

      model.setLanguage("plaintext");
      expect(count()).toBe(0);
      model.setValue(`${broken}\n`);
      expect(count()).toBe(0);

      model.setLanguage(language);
      expect(count()).toBe(initial);
      handle.dispose();
      expect(count()).toBe(0);
    },
  );
});

describe("live diagnostics of attached models", () => {
  it("publishes nothing while the language is not served", () => {
    const markers = new MarkerService();
    const publish = vi.spyOn(markers, "setModelMarkers");
    const handle = registerSqlLanguageFeatures(new LanguageRegistry(), {
      markerService: markers,
    });
    const model = new TextModel("select 'open", "plaintext");
    const attachment = handle.attachModel(model);
    model.setValue("select 'still open");
    attachment.dispose();
    expect(publish).not.toHaveBeenCalled();
    handle.attachModel(model);
    model.setLanguage("sql");
    expect(markers.getModelMarkers({ resource: model.uri })).toHaveLength(1);
    handle.dispose();
  });

  it("clears the markers of a language that returns while they are removed", () => {
    const markers = new MarkerService();
    const handle = registerSqlLanguageFeatures(new LanguageRegistry(), {
      markerService: markers,
    });
    const model = new TextModel("select 'open", "sql");
    const count = () => markers.getModelMarkers({ resource: model.uri }).length;
    handle.attachModel(model);
    const listener = markers.onDidChangeMarkers(() => {
      listener.dispose();
      model.setLanguage("sql");
    });
    model.setLanguage("plaintext");
    expect(count()).toBe(1);
    handle.dispose();
    expect(count()).toBe(0);
  });

  it("ignores the release of an attachment whose model was disposed", () => {
    const markers = new MarkerService();
    const handle = registerSqlLanguageFeatures(new LanguageRegistry(), {
      markerService: markers,
    });
    const model = new TextModel("select 'open", "sql");
    const attachment = handle.attachModel(model);
    model.dispose();
    const publish = vi.spyOn(markers, "setModelMarkers");
    attachment.dispose();
    handle.attachModel(model).dispose();
    handle.dispose();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe.each([
  [
    "css",
    "a { color",
    (registry: LanguageRegistry, options: RegistryOptions) =>
      registerCssLanguageFeatures({ registry, ...options }),
  ],
  [
    "typescript",
    "const a = (",
    (registry: LanguageRegistry, options: RegistryOptions) =>
      registerJsTsLanguageFeatures(registry, options),
  ],
] as const)(
  "%s live diagnostics of a model registry",
  (lang, text, register) => {
    it("follows present and future models until disposal", () => {
      const modelRegistry = new ModelRegistry();
      const markerService = new MarkerService();
      const count = (model: TextModel) =>
        markerService.getModelMarkers({ resource: model.uri }).length;
      const present = modelRegistry.createModel(text, lang);
      const registration = register(new LanguageRegistry(), {
        modelRegistry,
        markerService,
      });
      const future = modelRegistry.createModel(text, lang);
      const other = modelRegistry.createModel(text, "plaintext");
      expect(count(present)).toBeGreaterThan(0);
      expect(count(future)).toBe(count(present));
      expect(count(other)).toBe(0);

      present.dispose();
      expect(count(present)).toBe(0);
      registration.dispose();
      expect(count(future)).toBe(0);
      expect(count(modelRegistry.createModel(text, lang))).toBe(0);
    });
  },
);
