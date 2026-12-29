import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDefaultMarkerService,
  getModelMarkers,
  MarkerService,
  onDidChangeMarkers,
  removeAllMarkers,
  setModelMarkers,
  type IMarker,
  type IMarkerData,
} from "../src/editor/markers.js";
import { TextModel } from "../src/editor/text-model.js";
import {
  MarkerSeverity,
  MarkerTag,
  OverviewRulerLane,
  TrackedRangeStickiness,
  Uri,
} from "../src/editor/types.js";

function createSampleModel(uriStr: string, text?: string): TextModel {
  return new TextModel(
    text ??
      [
        "const alpha = 1;",
        "const beta = alpha + 2;",
        "function greet(name: string) {",
        "  return name;",
        "}",
      ].join("\n"),
    "typescript",
    Uri.parse(uriStr),
  );
}

describe("MarkerService", () => {
  const modelsToDispose: TextModel[] = [];

  function trackModel(model: TextModel): TextModel {
    modelsToDispose.push(model);
    return model;
  }

  afterEach(() => {
    while (modelsToDispose.length > 0) {
      modelsToDispose.pop()!.dispose();
    }
    getDefaultMarkerService().clear();
  });

  describe("setModelMarkers and multi-owner / multi-model storage", () => {
    it("stores validated markers per (model, owner), replaces cleanly, and isolates owners", () => {
      const service = new MarkerService();
      const modelA = trackModel(createSampleModel("file:///a.ts"));
      const modelB = trackModel(createSampleModel("file:///b.ts"));
      const events: (readonly Uri[])[] = [];
      service.onDidChangeMarkers((uris) => events.push(uris));

      const relatedUri = Uri.parse("file:///types.ts");
      const inputTags: MarkerTag[] = [MarkerTag.Unnecessary];
      const inputRelated = [
        {
          resource: relatedUri,
          message: "Originally declared here",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 10,
        },
      ];
      const codeObj = {
        value: "TS6133",
        target: Uri.parse("https://typescriptlang.org/docs/TS6133"),
      };

      service.setModelMarkers(modelA, "typescript", [
        {
          severity: MarkerSeverity.Error,
          message: "Out of bounds range",
          source: "ts",
          code: codeObj,
          startLineNumber: 99,
          startColumn: 99,
          endLineNumber: 1,
          endColumn: -5,
          tags: inputTags,
          relatedInformation: inputRelated,
        },
      ]);

      // Mutate caller inputs to verify defensive cloning.
      inputTags.push(MarkerTag.Deprecated);
      inputRelated.push({
        resource: relatedUri,
        message: "Mutated",
        startLineNumber: 2,
        startColumn: 1,
        endLineNumber: 2,
        endColumn: 2,
      });

      service.setModelMarkers(modelA, "eslint", [
        {
          severity: MarkerSeverity.Warning,
          message: "Prefer const",
          source: "eslint",
          code: "prefer-const",
          startLineNumber: 2,
          startColumn: 7,
          endLineNumber: 2,
          endColumn: 11,
        },
      ]);

      service.setModelMarkers(modelB, "typescript", [
        {
          severity: MarkerSeverity.Info,
          message: "Info note",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 6,
        },
      ]);

      expect(events).toHaveLength(3);
      expect(events[0].map((u) => u.toString())).toEqual(["file:///a.ts"]);
      expect(events[1].map((u) => u.toString())).toEqual(["file:///a.ts"]);
      expect(events[2].map((u) => u.toString())).toEqual(["file:///b.ts"]);

      const tsA = service.getModelMarkers({
        resource: modelA.uri,
        owner: "typescript",
      });
      expect(tsA).toHaveLength(1);
      // Inverted and out-of-bounds range validated to [1,1 -> 5,2] (last line "}" has length 1 -> max col 2).
      expect(tsA[0].startLineNumber).toBe(1);
      expect(tsA[0].startColumn).toBe(1);
      expect(tsA[0].endLineNumber).toBe(5);
      expect(tsA[0].endColumn).toBe(2);
      expect(tsA[0].owner).toBe("typescript");
      expect(tsA[0].resource.equals(modelA.uri)).toBe(true);
      expect(tsA[0].tags).toEqual([MarkerTag.Unnecessary]);
      expect(tsA[0].relatedInformation).toHaveLength(1);
      expect(tsA[0].relatedInformation![0].message).toBe(
        "Originally declared here",
      );
      expect(tsA[0].code).toEqual(codeObj);
      expect(tsA[0].code).not.toBe(codeObj);

      // Replacing "typescript" markers on modelA does not affect "eslint" markers or decorations.
      service.setModelMarkers(modelA, "typescript", [
        {
          severity: MarkerSeverity.Error,
          message: "Replaced error",
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 12,
        },
      ]);

      expect(
        service.getModelMarkers({ resource: modelA.uri, owner: "typescript" }),
      ).toHaveLength(1);
      expect(
        service.getModelMarkers({
          resource: modelA.uri,
          owner: "typescript",
        })[0].message,
      ).toBe("Replaced error");
      expect(
        service.getModelMarkers({ resource: modelA.uri, owner: "eslint" }),
      ).toHaveLength(1);
      expect(modelA.getAllDecorations()).toHaveLength(2);

      // Clearing "eslint" leaves "typescript" intact.
      service.setModelMarkers(modelA, "eslint", []);
      expect(
        service.getModelMarkers({ resource: modelA.uri, owner: "eslint" }),
      ).toEqual([]);
      expect(modelA.getAllDecorations()).toHaveLength(1);

      // Clearing an already-absent owner on a tracked model is a no-op.
      const beforeEvents = events.length;
      service.setModelMarkers(modelA, "nonexistent", []);
      expect(events.length).toBe(beforeEvents);

      // Clearing the last owner on modelA removes the resource entry and detaches onWillDispose.
      service.setModelMarkers(modelA, "typescript", []);
      expect(service.getModelMarkers({ resource: modelA.uri })).toEqual([]);
      expect(modelA.getAllDecorations()).toHaveLength(0);

      // Clearing on an untracked model is a no-op.
      const beforeUntracked = events.length;
      service.setModelMarkers(modelA, "typescript", []);
      expect(events.length).toBe(beforeUntracked);

      // Disposing modelA now should not emit a spurious marker change.
      modelA.dispose();
      expect(events.length).toBe(beforeUntracked);

      service.dispose();
    });

    it("ignores setModelMarkers on a disposed model or disposed service", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///disposed.ts"));
      const listener = vi.fn();
      service.onDidChangeMarkers(listener);

      model.dispose();
      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Should be ignored",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      expect(service.getModelMarkers()).toEqual([]);
      expect(listener).not.toHaveBeenCalled();

      const liveModel = trackModel(createSampleModel("file:///live.ts"));
      service.dispose();
      service.setModelMarkers(liveModel, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Service disposed",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      expect(service.getModelMarkers()).toEqual([]);
      expect(liveModel.getAllDecorations()).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
    });

    it("replaces tracking cleanly when a new model instance shares the same URI", () => {
      const service = new MarkerService();
      const uri = Uri.parse("file:///shared.ts");
      const firstModel = trackModel(
        new TextModel("const x = 1;", "typescript", uri),
      );
      const secondModel = trackModel(
        new TextModel("const y = 2;", "typescript", uri),
      );

      service.setModelMarkers(firstModel, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Old model error",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 6,
        },
      ]);
      expect(firstModel.getAllDecorations()).toHaveLength(1);

      service.setModelMarkers(secondModel, "ts", [
        {
          severity: MarkerSeverity.Warning,
          message: "New model warning",
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 8,
        },
      ]);

      // Old model decorations cleared; new model holds the active decoration.
      expect(firstModel.getAllDecorations()).toHaveLength(0);
      expect(secondModel.getAllDecorations()).toHaveLength(1);
      expect(service.getModelMarkers({ resource: uri })[0].message).toBe(
        "New model warning",
      );

      // Disposing the old model does not affect the new model's markers.
      firstModel.dispose();
      expect(service.getModelMarkers({ resource: uri })).toHaveLength(1);

      service.dispose();
    });

    it("attaches to model.onWillDispose only once per model across owners and updates", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///once.ts"));
      const onWillDisposeSpy = vi.spyOn(model, "onWillDispose");

      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "First",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Second",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      service.setModelMarkers(model, "eslint", [
        {
          severity: MarkerSeverity.Warning,
          message: "Lint warning",
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 5,
        },
      ]);

      expect(onWillDisposeSpy).toHaveBeenCalledTimes(1);
      service.dispose();
    });
  });

  describe("squiggle, overview ruler, minimap, and hover decoration projection", () => {
    it("projects correct classes, tags, colors, overview ruler, and minimap for all severities", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///decorations.ts"));

      service.setModelMarkers(model, "lint", [
        {
          severity: MarkerSeverity.Error,
          message: "Syntax error",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 6,
          tags: [MarkerTag.Deprecated],
        },
        {
          severity: MarkerSeverity.Warning,
          message: "Unused binding",
          startLineNumber: 2,
          startColumn: 7,
          endLineNumber: 2,
          endColumn: 11,
          tags: [MarkerTag.Unnecessary, MarkerTag.Unnecessary],
        },
        {
          severity: MarkerSeverity.Info,
          message: "Both tags info",
          startLineNumber: 3,
          startColumn: 1,
          endLineNumber: 3,
          endColumn: 9,
          tags: [MarkerTag.Unnecessary, MarkerTag.Deprecated],
        },
        {
          severity: MarkerSeverity.Hint,
          message: "Subtle hint",
          startLineNumber: 4,
          startColumn: 3,
          endLineNumber: 4,
          endColumn: 9,
          tags: [],
        },
      ]);

      const decs = model.getAllDecorations();
      expect(decs).toHaveLength(4);

      // Deterministic positive ownerId shared by all decorations of this owner.
      expect(decs[0].ownerId).toBeGreaterThan(0);
      expect(new Set(decs.map((d) => d.ownerId)).size).toBe(1);

      // Error
      expect(decs[0].options.inlineClassName).toBe(
        "four-editor-squiggle-error four-editor-tag-deprecated",
      );
      expect(decs[0].options.overviewRuler).toEqual({
        color: "#e51400",
        position: OverviewRulerLane.Right,
      });
      expect(decs[0].options.minimap).toEqual({
        color: "#e51400",
        position: 1,
      });
      expect(decs[0].options.stickiness).toBe(
        TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      );
      expect(decs[0].options.showIfCollapsed).toBe(true);

      // Warning
      expect(decs[1].options.inlineClassName).toBe(
        "four-editor-squiggle-warning four-editor-tag-unnecessary",
      );
      expect(decs[1].options.overviewRuler).toEqual({
        color: "#e9a700",
        position: OverviewRulerLane.Right,
      });
      expect(decs[1].options.minimap).toEqual({
        color: "#e9a700",
        position: 1,
      });

      // Info (no minimap)
      expect(decs[2].options.inlineClassName).toBe(
        "four-editor-squiggle-info four-editor-tag-unnecessary four-editor-tag-deprecated",
      );
      expect(decs[2].options.overviewRuler).toEqual({
        color: "#3794ff",
        position: OverviewRulerLane.Right,
      });
      expect(decs[2].options.minimap).toBeUndefined();

      // Hint (no minimap, empty tags)
      expect(decs[3].options.inlineClassName).toBe("four-editor-squiggle-hint");
      expect(decs[3].options.overviewRuler).toEqual({
        color: "#75beff",
        position: OverviewRulerLane.Right,
      });
      expect(decs[3].options.minimap).toBeUndefined();

      // Same owner string produces the exact same ownerId on another model/service.
      const otherService = new MarkerService();
      const otherModel = trackModel(createSampleModel("file:///other.ts"));
      otherService.setModelMarkers(otherModel, "lint", [
        {
          severity: MarkerSeverity.Error,
          message: "Err",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 2,
        },
      ]);
      expect(otherModel.getAllDecorations()[0].ownerId).toBe(decs[0].ownerId);

      // Different owner produces a different ownerId.
      service.setModelMarkers(model, "typechecker", [
        {
          severity: MarkerSeverity.Error,
          message: "Type err",
          startLineNumber: 5,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 2,
        },
      ]);
      const typecheckerDec = model.getLineDecorations(5)[0];
      expect(typecheckerDec.ownerId).not.toBe(decs[0].ownerId);

      otherService.dispose();
      service.dispose();
    });

    it("formats hoverMessage markdown with/without source and string/object code", () => {
      const service = new MarkerService();
      const model = trackModel(
        createSampleModel(
          "file:///hover.ts",
          ["line1", "line2", "line3", "line4", "line5", "line6", "line7"].join(
            "\n",
          ),
        ),
      );

      service.setModelMarkers(model, "diag", [
        {
          severity: MarkerSeverity.Error,
          message: "Plain message",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Error,
          source: "ts",
          message: "With source only",
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Warning,
          message: "With string code only",
          code: "W001",
          startLineNumber: 3,
          startColumn: 1,
          endLineNumber: 3,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Error,
          source: "ts",
          message: "Type mismatch",
          code: "TS2322",
          startLineNumber: 4,
          startColumn: 1,
          endLineNumber: 4,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Warning,
          source: "eslint",
          message: "Unused variable",
          code: {
            value: "no-unused-vars",
            target: Uri.parse("https://eslint.org/docs/rules/no-unused-vars"),
          },
          startLineNumber: 5,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Info,
          message: "Object code empty target",
          code: {
            value: "R100",
            target: new Uri("", "", "", "", ""),
          },
          startLineNumber: 6,
          startColumn: 1,
          endLineNumber: 6,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Hint,
          source: "",
          message: "Empty source and codes ignored",
          code: "",
          startLineNumber: 7,
          startColumn: 1,
          endLineNumber: 7,
          endColumn: 5,
        },
      ]);

      const decs = model.getAllDecorations();
      expect(decs.map((d) => d.options.hoverMessage)).toEqual([
        { value: "Plain message" },
        { value: "[ts] With source only" },
        { value: "With string code only (W001)" },
        { value: "[ts] Type mismatch (TS2322)" },
        {
          value:
            "[eslint] Unused variable ([no-unused-vars](https://eslint.org/docs/rules/no-unused-vars))",
        },
        { value: "Object code empty target (R100)" },
        { value: "Empty source and codes ignored" },
      ]);

      // Also verify empty object code value is omitted cleanly.
      service.setModelMarkers(model, "diag", [
        {
          severity: MarkerSeverity.Hint,
          message: "Empty object code value",
          code: {
            value: "",
            target: Uri.parse("https://example.com/empty"),
          },
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      expect(model.getAllDecorations()[0].options.hoverMessage).toEqual({
        value: "Empty object code value",
      });

      service.dispose();
    });
  });

  describe("getModelMarkers filtering, deterministic sorting, and take", () => {
    it("filters by owner, resource (Uri and string), sorts canonically, and respects take", () => {
      const service = new MarkerService();
      const modelZ = trackModel(createSampleModel("file:///z.ts"));
      const modelA = trackModel(createSampleModel("file:///a.ts"));

      // Insert out of order across models, owners, lines, columns, severities, ends, messages.
      service.setModelMarkers(modelZ, "beta", [
        {
          severity: MarkerSeverity.Warning,
          message: "Z line 2",
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 5,
        },
      ]);

      service.setModelMarkers(modelA, "zeta", [
        {
          severity: MarkerSeverity.Hint,
          message: "Same pos hint",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 1,
          endColumn: 10,
        },
        {
          severity: MarkerSeverity.Error,
          message: "B message",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 1,
          endColumn: 10,
        },
        {
          severity: MarkerSeverity.Error,
          message: "A message",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 1,
          endColumn: 10,
        },
        {
          severity: MarkerSeverity.Error,
          message: "A message",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 1,
          endColumn: 10,
        },
        {
          severity: MarkerSeverity.Error,
          message: "Longer end col",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 1,
          endColumn: 12,
        },
        {
          severity: MarkerSeverity.Error,
          message: "Longer end line",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 2,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Info,
          message: "Later col on line 1",
          startLineNumber: 1,
          startColumn: 8,
          endLineNumber: 1,
          endColumn: 12,
        },
        {
          severity: MarkerSeverity.Info,
          message: "Line 3",
          startLineNumber: 3,
          startColumn: 1,
          endLineNumber: 3,
          endColumn: 5,
        },
      ]);

      service.setModelMarkers(modelA, "alpha", [
        {
          severity: MarkerSeverity.Error,
          message: "Same range earlier owner",
          startLineNumber: 1,
          startColumn: 5,
          endLineNumber: 1,
          endColumn: 10,
        },
      ]);

      const all = service.getModelMarkers();
      expect(
        all.map((m) => `${m.resource.toString()}|${m.owner}|${m.message}`),
      ).toEqual([
        "file:///a.ts|alpha|Same range earlier owner",
        "file:///a.ts|zeta|A message",
        "file:///a.ts|zeta|A message",
        "file:///a.ts|zeta|B message",
        "file:///a.ts|zeta|Longer end col",
        "file:///a.ts|zeta|Longer end line",
        "file:///a.ts|zeta|Same pos hint",
        "file:///a.ts|zeta|Later col on line 1",
        "file:///a.ts|zeta|Line 3",
        "file:///z.ts|beta|Z line 2",
      ]);

      // Filter by resource (Uri)
      expect(service.getModelMarkers({ resource: modelZ.uri })).toHaveLength(1);

      // Filter by resource (string)
      expect(
        service.getModelMarkers({ resource: "file:///z.ts" }),
      ).toHaveLength(1);

      // Filter by resource string normalized via Uri.parse
      expect(service.getModelMarkers({ resource: "file://z.ts" })).toEqual([]);
      expect(
        service.getModelMarkers({ resource: "file:///missing.ts" }),
      ).toEqual([]);

      // Filter by owner only
      expect(service.getModelMarkers({ owner: "alpha" })).toHaveLength(1);
      expect(service.getModelMarkers({ owner: "unknown" })).toEqual([]);

      // Filter by resource + owner
      expect(
        service.getModelMarkers({ resource: modelA.uri, owner: "alpha" }),
      ).toHaveLength(1);
      expect(
        service.getModelMarkers({ resource: modelA.uri, owner: "beta" }),
      ).toEqual([]);

      // Respects take
      const top2 = service.getModelMarkers({ take: 2 });
      expect(top2.map((m) => m.message)).toEqual([
        "Same range earlier owner",
        "A message",
      ]);
      expect(service.getModelMarkers({ take: 100 })).toHaveLength(10);
      expect(service.getModelMarkers({ take: 0 })).toEqual([]);
      expect(service.getModelMarkers({ take: -3 })).toEqual([]);

      service.dispose();
    });
  });

  describe("getMarkersAtPosition", () => {
    it("returns all markers containing position sorted deterministically", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///pos.ts"));

      expect(
        service.getMarkersAtPosition(model, { lineNumber: 1, column: 1 }),
      ).toEqual([]);

      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Exact span",
          startLineNumber: 2,
          startColumn: 7,
          endLineNumber: 2,
          endColumn: 11,
        },
        {
          severity: MarkerSeverity.Info,
          message: "Collapsed marker",
          startLineNumber: 1,
          startColumn: 16,
          endLineNumber: 1,
          endColumn: 16,
        },
      ]);
      service.setModelMarkers(model, "lint", [
        {
          severity: MarkerSeverity.Warning,
          message: "Multi-line span",
          startLineNumber: 1,
          startColumn: 10,
          endLineNumber: 3,
          endColumn: 5,
        },
      ]);

      // Inside both multi-line warning and line-2 error (at start edge of error).
      const atStart = service.getMarkersAtPosition(model, {
        lineNumber: 2,
        column: 7,
      });
      expect(atStart.map((m) => m.message)).toEqual([
        "Multi-line span",
        "Exact span",
      ]);

      // At end edge of line-2 error.
      const atEnd = service.getMarkersAtPosition(model, {
        lineNumber: 2,
        column: 11,
      });
      expect(atEnd.map((m) => m.message)).toEqual([
        "Multi-line span",
        "Exact span",
      ]);

      // Collapsed zero-width marker at (1, 16) plus enclosing multi-line warning.
      const atCollapsed = service.getMarkersAtPosition(model, {
        lineNumber: 1,
        column: 16,
      });
      expect(atCollapsed.map((m) => m.message)).toEqual([
        "Multi-line span",
        "Collapsed marker",
      ]);

      // Outside all markers.
      expect(
        service.getMarkersAtPosition(model, { lineNumber: 5, column: 1 }),
      ).toEqual([]);

      service.dispose();
    });
  });

  describe("getNextMarker and getPreviousMarker navigation", () => {
    it("navigates forward and backward with wrap-around, severity tie-breaking, and minSeverity filtering", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///nav.ts"));

      // Empty model returns null.
      expect(
        service.getNextMarker(model, { lineNumber: 1, column: 1 }),
      ).toBeNull();
      expect(
        service.getPreviousMarker(model, { lineNumber: 1, column: 1 }),
      ).toBeNull();

      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Hint,
          message: "Hint at 1:2",
          startLineNumber: 1,
          startColumn: 2,
          endLineNumber: 1,
          endColumn: 5,
        },
        {
          severity: MarkerSeverity.Warning,
          message: "Warning at 2:7",
          startLineNumber: 2,
          startColumn: 7,
          endLineNumber: 2,
          endColumn: 11,
        },
        {
          severity: MarkerSeverity.Error,
          message: "Error at 2:7",
          startLineNumber: 2,
          startColumn: 7,
          endLineNumber: 2,
          endColumn: 11,
        },
        {
          severity: MarkerSeverity.Info,
          message: "Info at 3:10",
          startLineNumber: 3,
          startColumn: 10,
          endLineNumber: 3,
          endColumn: 15,
        },
        {
          severity: MarkerSeverity.Error,
          message: "Error at 4:3",
          startLineNumber: 4,
          startColumn: 3,
          endLineNumber: 4,
          endColumn: 9,
        },
      ]);

      // Forward F8 stepping across all severities:
      expect(
        service.getNextMarker(model, { lineNumber: 1, column: 1 })?.message,
      ).toBe("Hint at 1:2");
      expect(
        service.getNextMarker(model, { lineNumber: 1, column: 2 })?.message,
      ).toBe("Error at 2:7"); // Highest severity wins at 2:7!
      expect(
        service.getNextMarker(model, { lineNumber: 2, column: 7 })?.message,
      ).toBe("Info at 3:10");
      expect(
        service.getNextMarker(model, { lineNumber: 3, column: 10 })?.message,
      ).toBe("Error at 4:3");
      // Wrap around to first marker in file:
      expect(
        service.getNextMarker(model, { lineNumber: 4, column: 3 })?.message,
      ).toBe("Hint at 1:2");
      expect(
        service.getNextMarker(model, { lineNumber: 5, column: 2 })?.message,
      ).toBe("Hint at 1:2");

      // Backward Shift+F8 stepping across all severities:
      expect(
        service.getPreviousMarker(model, { lineNumber: 5, column: 2 })?.message,
      ).toBe("Error at 4:3");
      expect(
        service.getPreviousMarker(model, { lineNumber: 4, column: 3 })?.message,
      ).toBe("Info at 3:10");
      // Stepping back from 3:10 selects Error (highest severity) at 2:7, not Warning!
      expect(
        service.getPreviousMarker(model, { lineNumber: 3, column: 10 })
          ?.message,
      ).toBe("Error at 2:7");
      expect(
        service.getPreviousMarker(model, { lineNumber: 2, column: 7 })?.message,
      ).toBe("Hint at 1:2");
      // Wrap around to last marker in file:
      expect(
        service.getPreviousMarker(model, { lineNumber: 1, column: 2 })?.message,
      ).toBe("Error at 4:3");
      expect(
        service.getPreviousMarker(model, { lineNumber: 1, column: 1 })?.message,
      ).toBe("Error at 4:3");

      // minSeverity filtering: Warning+ skips Hint and Info.
      expect(
        service.getNextMarker(
          model,
          { lineNumber: 1, column: 1 },
          MarkerSeverity.Warning,
        )?.message,
      ).toBe("Error at 2:7");
      expect(
        service.getNextMarker(
          model,
          { lineNumber: 2, column: 7 },
          MarkerSeverity.Warning,
        )?.message,
      ).toBe("Error at 4:3");
      expect(
        service.getPreviousMarker(
          model,
          { lineNumber: 4, column: 3 },
          MarkerSeverity.Error,
        )?.message,
      ).toBe("Error at 2:7");

      // When no markers meet minSeverity (using a model with only Hint).
      const hintOnlyModel = trackModel(createSampleModel("file:///hints.ts"));
      service.setModelMarkers(hintOnlyModel, "ts", [
        {
          severity: MarkerSeverity.Hint,
          message: "Only hint",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      expect(
        service.getNextMarker(
          hintOnlyModel,
          { lineNumber: 1, column: 1 },
          MarkerSeverity.Error,
        ),
      ).toBeNull();
      expect(
        service.getPreviousMarker(
          hintOnlyModel,
          { lineNumber: 1, column: 1 },
          MarkerSeverity.Error,
        ),
      ).toBeNull();

      service.dispose();
    });
  });

  describe("removeAllMarkers, clear, model.dispose() cleanup, and dispose()", () => {
    it("removeAllMarkers clears a single owner across all models and emits affected URIs", () => {
      const service = new MarkerService();
      const modelB = trackModel(createSampleModel("file:///b.ts"));
      const modelA = trackModel(createSampleModel("file:///a.ts"));
      const modelC = trackModel(createSampleModel("file:///c.ts"));

      const sample: IMarkerData = {
        severity: MarkerSeverity.Error,
        message: "Err",
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 5,
      };

      service.setModelMarkers(modelB, "eslint", [sample]);
      service.setModelMarkers(modelA, "eslint", [sample]);
      service.setModelMarkers(modelA, "ts", [sample]);
      service.setModelMarkers(modelC, "ts", [sample]);

      const events: (readonly Uri[])[] = [];
      service.onDidChangeMarkers((uris) => events.push(uris));

      // Removing nonexistent owner emits nothing.
      service.removeAllMarkers("unknown");
      expect(events).toEqual([]);

      // Removing "eslint" clears modelA's eslint + modelB's eslint, keeps modelA's ts & modelC's ts.
      service.removeAllMarkers("eslint");
      expect(events).toHaveLength(1);
      expect(events[0].map((u) => u.toString())).toEqual([
        "file:///a.ts",
        "file:///b.ts",
      ]);

      expect(service.getModelMarkers({ owner: "eslint" })).toEqual([]);
      expect(service.getModelMarkers({ resource: modelB.uri })).toEqual([]);
      expect(modelB.getAllDecorations()).toEqual([]);
      expect(service.getModelMarkers({ resource: modelA.uri })).toHaveLength(1);
      expect(modelA.getAllDecorations()).toHaveLength(1);
      expect(service.getModelMarkers({ resource: modelC.uri })).toHaveLength(1);

      // Disposing modelB now should not emit since it was already detached.
      modelB.dispose();
      expect(events).toHaveLength(1);

      service.dispose();
    });

    it("automatically cleans up markers and decorations when a model is disposed", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///auto-dispose.ts"));
      const events: (readonly Uri[])[] = [];
      service.onDidChangeMarkers((uris) => events.push(uris));

      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Will be cleaned up",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      service.setModelMarkers(model, "lint", [
        {
          severity: MarkerSeverity.Warning,
          message: "Also cleaned up",
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 5,
        },
      ]);
      events.length = 0;

      model.dispose();

      expect(service.getModelMarkers({ resource: model.uri })).toEqual([]);
      expect(service.getModelMarkers()).toEqual([]);
      expect(events).toHaveLength(1);
      expect(events[0].map((u) => u.toString())).toEqual([
        "file:///auto-dispose.ts",
      ]);

      service.dispose();
    });

    it("clear() removes all markers and decorations and is a no-op when already empty", () => {
      const service = new MarkerService();
      const model1 = trackModel(createSampleModel("file:///clear2.ts"));
      const model2 = trackModel(createSampleModel("file:///clear1.ts"));
      const events: (readonly Uri[])[] = [];
      service.onDidChangeMarkers((uris) => events.push(uris));

      // No-op when empty.
      service.clear();
      expect(events).toEqual([]);

      service.setModelMarkers(model1, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "E1",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 4,
        },
      ]);
      service.setModelMarkers(model2, "lint", [
        {
          severity: MarkerSeverity.Warning,
          message: "W1",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 4,
        },
      ]);
      events.length = 0;

      service.clear();
      expect(service.getModelMarkers()).toEqual([]);
      expect(model1.getAllDecorations()).toEqual([]);
      expect(model2.getAllDecorations()).toEqual([]);
      expect(events).toHaveLength(1);
      expect(events[0].map((u) => u.toString())).toEqual([
        "file:///clear1.ts",
        "file:///clear2.ts",
      ]);

      service.dispose();
    });

    it("dispose() clears decorations, detaches model listeners, and is idempotent", () => {
      const service = new MarkerService();
      const model = trackModel(createSampleModel("file:///svc-dispose.ts"));
      const events: (readonly Uri[])[] = [];
      service.onDidChangeMarkers((uris) => events.push(uris));

      service.setModelMarkers(model, "ts", [
        {
          severity: MarkerSeverity.Error,
          message: "Active error",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 5,
        },
      ]);
      expect(model.getAllDecorations()).toHaveLength(1);
      events.length = 0;

      service.dispose();
      // Second dispose is a safe no-op.
      service.dispose();

      expect(service.getModelMarkers()).toEqual([]);
      expect(model.getAllDecorations()).toEqual([]);
      expect(events).toEqual([]);

      // Disposing the model afterward does not trigger any stale callback.
      model.dispose();
      expect(events).toEqual([]);
    });
  });

  describe("lazy singleton helpers", () => {
    it("delegates setModelMarkers, getModelMarkers, removeAllMarkers, and onDidChangeMarkers to default singleton", () => {
      const defaultSvc = getDefaultMarkerService();
      expect(getDefaultMarkerService()).toBe(defaultSvc);

      const model = trackModel(createSampleModel("file:///singleton.ts"));
      const changed: (readonly Uri[])[] = [];
      const sub = onDidChangeMarkers((uris) => changed.push(uris));

      setModelMarkers(model, "singleton-owner", [
        {
          severity: MarkerSeverity.Error,
          message: "Singleton diagnostic",
          source: "ts",
          code: "TS1000",
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 6,
        },
      ]);

      const fetched: IMarker[] = getModelMarkers({
        owner: "singleton-owner",
      });
      expect(fetched).toHaveLength(1);
      expect(fetched[0].message).toBe("Singleton diagnostic");
      expect(changed).toHaveLength(1);
      expect(changed[0][0].equals(model.uri)).toBe(true);

      removeAllMarkers("singleton-owner");
      expect(getModelMarkers({ owner: "singleton-owner" })).toEqual([]);
      expect(changed).toHaveLength(2);

      sub.dispose();
    });
  });
});
