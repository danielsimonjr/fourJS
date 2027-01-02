import { describe, expect, it } from "vitest";
import {
  LanguageRegistry,
  MarkerService,
  TextModel,
  Uri,
  registerIniLanguageFeatures,
  registerShellLanguageFeatures,
  registerSqlLanguageFeatures,
} from "../src/editor/index.js";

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
