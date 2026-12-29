import { describe, expect, it } from "vitest";

import * as editorEntry from "../src/editor/index.js";
import * as uiEntry from "../src/index.js";
import { PACKAGE_NAME } from "../src/index.js";

describe("@fourjs/ui", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@fourjs/ui");
  });

  it("keeps editor-specific names isolated in @fourjs/ui/editor", () => {
    expect("Position" in uiEntry).toBe(false);
    expect("Range" in uiEntry).toBe(false);
    expect("Selection" in uiEntry).toBe(false);
    expect("Uri" in uiEntry).toBe(false);
    expect("CodeEditor" in uiEntry).toBe(false);
    expect("DiffEditor" in uiEntry).toBe(false);
    expect("createEditor" in uiEntry).toBe(false);

    expect(typeof editorEntry.Position).toBe("function");
    expect(typeof editorEntry.Range).toBe("function");
    expect(typeof editorEntry.Selection).toBe("function");
    expect(typeof editorEntry.Uri).toBe("function");
    expect(typeof editorEntry.CodeEditor).toBe("function");
    expect(typeof editorEntry.DiffEditor).toBe("function");
    expect(typeof editorEntry.createEditor).toBe("function");
    expect(typeof editorEntry.createDiffEditor).toBe("function");
  });
});
