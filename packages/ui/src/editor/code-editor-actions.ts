/**
 * Default Monaco-compatible editor action and keybinding registrations for
 * {@link CodeEditor}.
 */

import type { ClipboardController } from "./interaction/clipboard-ime.js";
import type { ContextKeyService } from "./interaction/context-keys.js";
import type { CursorController } from "./interaction/cursor.js";
import { CursorChangeReason } from "./interaction/cursor-helpers.js";
import type { FindController } from "./interaction/find-replace.js";
import type {
  ActionRegistry,
  IActionDescriptor,
} from "./interaction/keybindings.js";
import { KeyCode, KeyMod } from "./interaction/keycodes.js";
import type { ComputedEditorOptions } from "./interaction/options-types.js";
import type {
  AutoClosingController,
  AutoIndentController,
} from "./language/auto-edit.js";
import type { FoldingController } from "./language/folding.js";
import type { LanguageRegistry } from "./language/language-registry.js";
import type { SnippetController } from "./language/snippets.js";
import type { MarkerService } from "./model/markers.js";
import { Position } from "./model/primitives.js";
import type { ITextModel } from "./model/text-model-types.js";
import type {
  CodeActionController,
  CodeLensController,
} from "./widgets/code-features-controllers.js";
import type { ContextMenuController } from "./widgets/context-menu.js";
import type {
  HoverController,
  SignatureHelpController,
  SuggestController,
} from "./widgets/intellisense-controllers.js";
import type {
  CommandPaletteController,
  PeekController,
  RenameController,
} from "./widgets/navigation-controllers.js";

/**
 * Internal host contract exposed by {@link CodeEditor} to register default
 * editing, navigation, clipboard, find, folding, and language actions.
 */
export interface CodeEditorActionHost {
  readonly actions: ActionRegistry;
  readonly clipboard: ClipboardController;
  readonly contextKeys: ContextKeyService;
  readonly languages: LanguageRegistry;
  readonly markers: MarkerService;
  readonly autoClosing: AutoClosingController;
  readonly autoIndent: AutoIndentController;
  readonly snippets: SnippetController;
  readonly commandPalette: CommandPaletteController;
  readonly contextMenu: ContextMenuController;
  isDisposed(): boolean;
  getModel(): ITextModel | null;
  getOptions(): ComputedEditorOptions;
  getCursor(): CursorController | null;
  getFolding(): FoldingController | null;
  getFind(): FindController | null;
  getSuggest(): SuggestController | null;
  getHover(): HoverController | null;
  getSignatureHelp(): SignatureHelpController | null;
  getCodeActions(): CodeActionController | null;
  getCodeLens(): CodeLensController | null;
  getPeek(): PeekController | null;
  getRename(): RenameController | null;
  getPageLineCount(): number;
  getFindSeedString(): string | undefined;
  acceptSelectedSuggestion(): Promise<void>;
  openContextMenuAtCursor(): void;
  navigateToPeekSelected(): void;
  revealPositionInCenter(position: Position): void;
}

/**
 * Registers all built-in navigation, editing, undo/redo, clipboard,
 * multi-cursor, find/replace, command palette, language feature, folding, and
 * escape/cancel actions on `host.actions`.
 */
export function registerDefaultEditorActions(host: CodeEditorActionHost): void {
  const add = (descriptor: IActionDescriptor): void => {
    host.actions.addAction(descriptor);
  };

  // --- Navigation ---
  add({
    id: "cursorLeft",
    label: "Cursor Left",
    keybindings: [KeyCode.LeftArrow],
    run: () => host.getCursor()?.moveLeft(false),
  });
  add({
    id: "cursorLeftSelect",
    label: "Select Left",
    keybindings: [KeyMod.Shift | KeyCode.LeftArrow],
    run: () => host.getCursor()?.moveLeft(true),
  });
  add({
    id: "cursorRight",
    label: "Cursor Right",
    keybindings: [KeyCode.RightArrow],
    run: () => host.getCursor()?.moveRight(false),
  });
  add({
    id: "cursorRightSelect",
    label: "Select Right",
    keybindings: [KeyMod.Shift | KeyCode.RightArrow],
    run: () => host.getCursor()?.moveRight(true),
  });
  add({
    id: "cursorUp",
    label: "Cursor Up",
    keybindings: [KeyCode.UpArrow],
    run: () => {
      if (host.contextMenu.getState().visible) {
        host.contextMenu.selectPrev();
        return;
      }
      const codeActions = host.getCodeActions();
      if (codeActions?.getState().visible) {
        codeActions.selectPrev();
        return;
      }
      const suggest = host.getSuggest();
      if (suggest?.getState().visible) {
        suggest.selectPrev();
        return;
      }
      const sig = host.getSignatureHelp();
      if (
        sig?.getState().visible &&
        (sig.getState().help?.signatures.length ?? 0) > 1
      ) {
        sig.prevSignature();
        return;
      }
      const peek = host.getPeek();
      if (peek?.getState().visible) {
        peek.selectPrev();
        return;
      }
      host.getCursor()?.moveUp(false);
    },
  });
  add({
    id: "cursorUpSelect",
    label: "Select Up",
    keybindings: [KeyMod.Shift | KeyCode.UpArrow],
    run: () => host.getCursor()?.moveUp(true),
  });
  add({
    id: "cursorDown",
    label: "Cursor Down",
    keybindings: [KeyCode.DownArrow],
    run: () => {
      if (host.contextMenu.getState().visible) {
        host.contextMenu.selectNext();
        return;
      }
      const codeActions = host.getCodeActions();
      if (codeActions?.getState().visible) {
        codeActions.selectNext();
        return;
      }
      const suggest = host.getSuggest();
      if (suggest?.getState().visible) {
        suggest.selectNext();
        return;
      }
      const sig = host.getSignatureHelp();
      if (
        sig?.getState().visible &&
        (sig.getState().help?.signatures.length ?? 0) > 1
      ) {
        sig.nextSignature();
        return;
      }
      const peek = host.getPeek();
      if (peek?.getState().visible) {
        peek.selectNext();
        return;
      }
      host.getCursor()?.moveDown(false);
    },
  });
  add({
    id: "cursorDownSelect",
    label: "Select Down",
    keybindings: [KeyMod.Shift | KeyCode.DownArrow],
    run: () => host.getCursor()?.moveDown(true),
  });
  add({
    id: "cursorWordLeft",
    label: "Cursor Word Left",
    keybindings: [KeyMod.CtrlCmd | KeyCode.LeftArrow],
    run: () => host.getCursor()?.moveWordLeft(false),
  });
  add({
    id: "cursorWordLeftSelect",
    label: "Select Word Left",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.LeftArrow],
    run: () => host.getCursor()?.moveWordLeft(true),
  });
  add({
    id: "cursorWordRight",
    label: "Cursor Word Right",
    keybindings: [KeyMod.CtrlCmd | KeyCode.RightArrow],
    run: () => host.getCursor()?.moveWordRight(false),
  });
  add({
    id: "cursorWordRightSelect",
    label: "Select Word Right",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.RightArrow],
    run: () => host.getCursor()?.moveWordRight(true),
  });
  add({
    id: "cursorHome",
    label: "Cursor Line Start",
    keybindings: [KeyCode.Home],
    run: () => host.getCursor()?.moveLineStart(false),
  });
  add({
    id: "cursorHomeSelect",
    label: "Select to Line Start",
    keybindings: [KeyMod.Shift | KeyCode.Home],
    run: () => host.getCursor()?.moveLineStart(true),
  });
  add({
    id: "cursorEnd",
    label: "Cursor Line End",
    keybindings: [KeyCode.End],
    run: () => host.getCursor()?.moveLineEnd(false),
  });
  add({
    id: "cursorEndSelect",
    label: "Select to Line End",
    keybindings: [KeyMod.Shift | KeyCode.End],
    run: () => host.getCursor()?.moveLineEnd(true),
  });
  add({
    id: "cursorTop",
    label: "Cursor Document Start",
    keybindings: [KeyMod.CtrlCmd | KeyCode.Home],
    run: () => host.getCursor()?.moveTop(false),
  });
  add({
    id: "cursorTopSelect",
    label: "Select to Document Start",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Home],
    run: () => host.getCursor()?.moveTop(true),
  });
  add({
    id: "cursorBottom",
    label: "Cursor Document End",
    keybindings: [KeyMod.CtrlCmd | KeyCode.End],
    run: () => host.getCursor()?.moveBottom(false),
  });
  add({
    id: "cursorBottomSelect",
    label: "Select to Document End",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.End],
    run: () => host.getCursor()?.moveBottom(true),
  });
  add({
    id: "cursorPageUp",
    label: "Cursor Page Up",
    keybindings: [KeyCode.PageUp],
    run: () => host.getCursor()?.moveUp(false, host.getPageLineCount()),
  });
  add({
    id: "cursorPageUpSelect",
    label: "Select Page Up",
    keybindings: [KeyMod.Shift | KeyCode.PageUp],
    run: () => host.getCursor()?.moveUp(true, host.getPageLineCount()),
  });
  add({
    id: "cursorPageDown",
    label: "Cursor Page Down",
    keybindings: [KeyCode.PageDown],
    run: () => host.getCursor()?.moveDown(false, host.getPageLineCount()),
  });
  add({
    id: "cursorPageDownSelect",
    label: "Select Page Down",
    keybindings: [KeyMod.Shift | KeyCode.PageDown],
    run: () => host.getCursor()?.moveDown(true, host.getPageLineCount()),
  });
  add({
    id: "editor.action.selectAll",
    label: "Select All",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyA],
    contextMenuGroupId: "9_cutcopypaste",
    contextMenuOrder: 4,
    run: () => host.getCursor()?.selectAll(),
  });

  // --- Editing ---
  add({
    id: "deleteLeft",
    label: "Delete Left",
    keybindings: [KeyCode.Backspace],
    run: () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      const options = host.getOptions();
      if (model === null || cursor === null || options.readOnly) {
        return;
      }
      const langConfig = host.languages.getLanguageConfiguration(
        model.getLanguageId(),
      );
      const plan = host.autoClosing.handleBackspace(
        model,
        cursor.getSelections(),
        langConfig,
        options,
      );
      if (plan.handled) {
        model.pushEditOperations(
          cursor.getSelections(),
          plan.edits,
          () => plan.nextSelections,
          "deleteLeft",
        );
        cursor.setSelections(plan.nextSelections, "deleteLeft");
        return;
      }
      cursor.deleteLeft();
    },
  });
  add({
    id: "deleteRight",
    label: "Delete Right",
    keybindings: [KeyCode.Delete],
    run: () => host.getCursor()?.deleteRight(),
  });
  add({
    id: "deleteWordLeft",
    label: "Delete Word Left",
    keybindings: [KeyMod.CtrlCmd | KeyCode.Backspace],
    run: () => host.getCursor()?.deleteWordLeft(),
  });
  add({
    id: "deleteWordRight",
    label: "Delete Word Right",
    keybindings: [KeyMod.CtrlCmd | KeyCode.Delete],
    run: () => host.getCursor()?.deleteWordRight(),
  });
  add({
    id: "enter",
    label: "Insert Line Break",
    keybindings: [KeyCode.Enter],
    run: async () => {
      if (host.contextMenu.getState().visible) {
        await host.contextMenu.acceptSelected();
        return;
      }
      if (host.commandPalette.getState().visible) {
        await host.commandPalette.acceptSelected();
        return;
      }
      const codeActions = host.getCodeActions();
      if (codeActions?.getState().visible) {
        await codeActions.applyAction();
        return;
      }
      const peek = host.getPeek();
      if (peek?.getState().visible) {
        host.navigateToPeekSelected();
        return;
      }
      const rename = host.getRename();
      if (rename?.getState().visible) {
        await rename.commit();
        return;
      }
      const suggest = host.getSuggest();
      const options = host.getOptions();
      if (
        suggest?.getState().visible &&
        options.acceptSuggestionOnEnter !== "off"
      ) {
        await host.acceptSelectedSuggestion();
        return;
      }
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null || options.readOnly) {
        return;
      }
      const selections = cursor.getSelections();
      if (selections.length === 1) {
        const langConfig = host.languages.getLanguageConfiguration(
          model.getLanguageId(),
        );
        const enterPlan = host.autoIndent.computeEnterEdit(
          model,
          selections[0],
          langConfig,
          options,
        );
        model.pushEditOperations(
          selections,
          enterPlan.edits,
          () => [enterPlan.nextSelection],
          "enter",
        );
        cursor.setSelections([enterPlan.nextSelection], "enter");
        return;
      }
      cursor.enter();
    },
  });
  add({
    id: "tab",
    label: "Indent or Next Tabstop",
    keybindings: [KeyCode.Tab],
    run: async () => {
      if (host.snippets.isActive()) {
        const next = host.snippets.nextTabstop();
        host.contextKeys.setContext("inSnippetMode", host.snippets.isActive());
        const cursor = host.getCursor();
        if (next !== null && next.length > 0 && cursor !== null) {
          cursor.setSelections(next, "snippet");
        }
        return;
      }
      if (host.getSuggest()?.getState().visible) {
        await host.acceptSelectedSuggestion();
        return;
      }
      host.getCursor()?.tab();
    },
  });
  add({
    id: "outdent",
    label: "Outdent or Previous Tabstop",
    keybindings: [KeyMod.Shift | KeyCode.Tab],
    run: () => {
      if (host.snippets.isActive()) {
        const prev = host.snippets.prevTabstop();
        const cursor = host.getCursor();
        if (prev !== null && prev.length > 0 && cursor !== null) {
          cursor.setSelections(prev, "snippet");
        }
        return;
      }
      host.getCursor()?.outdentLines();
    },
  });

  // --- Undo / Redo ---
  add({
    id: "undo",
    label: "Undo",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyZ],
    run: () => {
      host.getCursor()?.undo();
    },
  });
  add({
    id: "redo",
    label: "Redo",
    keybindings: [
      KeyMod.CtrlCmd | KeyCode.KeyY,
      KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyZ,
    ],
    run: () => {
      host.getCursor()?.redo();
    },
  });

  // --- Clipboard ---
  add({
    id: "editor.action.clipboardCopyAction",
    label: "Copy",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyC],
    contextMenuGroupId: "9_cutcopypaste",
    contextMenuOrder: 2,
    run: async () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null) return;
      await host.clipboard.copy(model, cursor.getSelections());
    },
  });
  add({
    id: "editor.action.clipboardCutAction",
    label: "Cut",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyX],
    contextMenuGroupId: "9_cutcopypaste",
    contextMenuOrder: 1,
    run: async () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null) return;
      const next = await host.clipboard.cutAndApply(
        model,
        cursor.getSelections(),
        host.getOptions().readOnly,
        () =>
          !host.isDisposed() &&
          host.getCursor() === cursor &&
          !host.getOptions().readOnly,
      );
      if (
        !host.isDisposed() &&
        host.getCursor() === cursor &&
        next.length > 0
      ) {
        cursor.setSelections(next, "cut");
      }
    },
  });
  add({
    id: "editor.action.clipboardPasteAction",
    label: "Paste",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyV],
    contextMenuGroupId: "9_cutcopypaste",
    contextMenuOrder: 3,
    run: async () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null) return;
      const next = await host.clipboard.paste(
        model,
        cursor.getSelections(),
        undefined,
        host.getOptions().readOnly,
        () =>
          !host.isDisposed() &&
          host.getCursor() === cursor &&
          !host.getOptions().readOnly,
      );
      if (
        !host.isDisposed() &&
        host.getCursor() === cursor &&
        next.length > 0
      ) {
        cursor.setSelections(next, "paste", CursorChangeReason.Paste);
      }
    },
  });

  // --- Multi-Cursor & Line Operations ---
  add({
    id: "editor.action.addSelectionToNextFindMatch",
    label: "Add Selection to Next Find Match",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyD],
    run: () => {
      host.getCursor()?.addSelectionToNextFindMatch();
    },
  });
  add({
    id: "editor.action.selectHighlights",
    label: "Select All Occurrences of Find Match",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyL],
    run: () => {
      host.getCursor()?.selectAllOccurrences();
    },
  });
  add({
    id: "editor.action.moveLinesUpAction",
    label: "Move Line Up",
    keybindings: [KeyMod.Alt | KeyCode.UpArrow],
    run: () => host.getCursor()?.moveLines("up"),
  });
  add({
    id: "editor.action.moveLinesDownAction",
    label: "Move Line Down",
    keybindings: [KeyMod.Alt | KeyCode.DownArrow],
    run: () => host.getCursor()?.moveLines("down"),
  });
  add({
    id: "editor.action.copyLinesUpAction",
    label: "Copy Line Up",
    keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.UpArrow],
    run: () => host.getCursor()?.duplicateLines("up"),
  });
  add({
    id: "editor.action.copyLinesDownAction",
    label: "Copy Line Down",
    keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.DownArrow],
    run: () => host.getCursor()?.duplicateLines("down"),
  });
  add({
    id: "editor.action.deleteLines",
    label: "Delete Line",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyK],
    run: () => host.getCursor()?.deleteLines(),
  });
  add({
    id: "editor.action.commentLine",
    label: "Toggle Line Comment",
    keybindings: [KeyMod.CtrlCmd | KeyCode.Slash],
    run: () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null) return;
      const langConfig = host.languages.getLanguageConfiguration(
        model.getLanguageId(),
      );
      const token = langConfig.comments?.lineComment ?? "//";
      cursor.toggleLineComment(token);
    },
  });

  // --- Find, Palette & Language Features ---
  add({
    id: "actions.find",
    label: "Find",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyF],
    contextMenuGroupId: "1_modification",
    contextMenuOrder: 2,
    run: () => {
      host.getFind()?.open(host.getFindSeedString(), false);
    },
  });
  add({
    id: "editor.action.startFindReplaceAction",
    label: "Replace",
    keybindings: [KeyMod.CtrlCmd | KeyCode.KeyH],
    contextMenuGroupId: "1_modification",
    contextMenuOrder: 3,
    run: () => {
      host.getFind()?.open(host.getFindSeedString(), true);
    },
  });
  add({
    id: "editor.action.quickCommand",
    label: "Command Palette",
    keybindings: [KeyCode.F1, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP],
    contextMenuGroupId: "z_commands",
    contextMenuOrder: 1,
    run: () => {
      host.commandPalette.open();
    },
  });
  add({
    id: "editor.action.triggerSuggest",
    label: "Trigger Suggest",
    keybindings: [KeyMod.CtrlCmd | KeyCode.Space],
    run: async () => {
      const suggest = host.getSuggest();
      const cursor = host.getCursor();
      if (suggest === null || cursor === null) return;
      await suggest.trigger(cursor.getPosition());
    },
  });
  add({
    id: "editor.action.showHover",
    label: "Show Hover",
    keybindings: [
      KeyMod.chord(
        KeyMod.CtrlCmd | KeyCode.KeyK,
        KeyMod.CtrlCmd | KeyCode.KeyI,
      ),
    ],
    run: async () => {
      const hover = host.getHover();
      const cursor = host.getCursor();
      if (hover === null || cursor === null) return;
      await hover.showAtPosition(cursor.getPosition());
    },
  });
  add({
    id: "editor.action.triggerParameterHints",
    label: "Trigger Parameter Hints",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Space],
    run: async () => {
      const sig = host.getSignatureHelp();
      const cursor = host.getCursor();
      if (sig === null || cursor === null) return;
      await sig.trigger(cursor.getPosition());
    },
  });
  add({
    id: "editor.action.quickFix",
    label: "Quick Fix...",
    keybindings: [KeyMod.CtrlCmd | KeyCode.Period],
    contextMenuGroupId: "1_modification",
    contextMenuOrder: 0.5,
    run: async () => {
      const codeActions = host.getCodeActions();
      const cursor = host.getCursor();
      if (codeActions === null || cursor === null) return;
      await codeActions.refresh(cursor.getSelection());
      codeActions.openMenu();
    },
  });
  add({
    id: "editor.action.showContextMenu",
    label: "Show Editor Context Menu",
    keybindings: [KeyMod.Shift | KeyCode.F10],
    run: () => {
      host.openContextMenuAtCursor();
    },
  });
  add({
    id: "editor.action.rename",
    label: "Rename Symbol",
    keybindings: [KeyCode.F2],
    contextMenuGroupId: "1_modification",
    contextMenuOrder: 1,
    run: async () => {
      const rename = host.getRename();
      const cursor = host.getCursor();
      if (rename === null || cursor === null) return;
      await rename.startRename(cursor.getPosition());
    },
  });
  add({
    id: "editor.action.marker.next",
    label: "Go to Next Problem",
    keybindings: [KeyCode.F8],
    run: () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null) return;
      const marker = host.markers.getNextMarker(model, cursor.getPosition());
      if (marker !== null) {
        const pos = new Position(marker.startLineNumber, marker.startColumn);
        cursor.setPosition(pos, "markerNav");
        host.revealPositionInCenter(pos);
      }
    },
  });
  add({
    id: "editor.action.marker.prev",
    label: "Go to Previous Problem",
    keybindings: [KeyMod.Shift | KeyCode.F8],
    run: () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      if (model === null || cursor === null) return;
      const marker = host.markers.getPreviousMarker(
        model,
        cursor.getPosition(),
      );
      if (marker !== null) {
        const pos = new Position(marker.startLineNumber, marker.startColumn);
        cursor.setPosition(pos, "markerNav");
        host.revealPositionInCenter(pos);
      }
    },
  });
  add({
    id: "editor.action.revealDefinition",
    label: "Go to Definition",
    keybindings: [KeyCode.F12],
    contextMenuGroupId: "navigation",
    contextMenuOrder: 1,
    run: async () => {
      const model = host.getModel();
      const cursor = host.getCursor();
      const peek = host.getPeek();
      if (model === null || cursor === null || peek === null) {
        return;
      }
      const target = await peek.revealDefinition(cursor.getPosition());
      const curModel = host.getModel();
      const curCursor = host.getCursor();
      if (
        !host.isDisposed() &&
        target !== null &&
        curModel !== null &&
        curCursor !== null &&
        target.uri.equals(curModel.uri)
      ) {
        const pos = target.range.getStartPosition();
        curCursor.setPosition(pos, "revealDefinition");
        host.revealPositionInCenter(pos);
      }
    },
  });
  add({
    id: "editor.action.peekDefinition",
    label: "Peek Definition",
    keybindings: [KeyMod.Alt | KeyCode.F12],
    contextMenuGroupId: "navigation",
    contextMenuOrder: 2,
    run: async () => {
      const peek = host.getPeek();
      const cursor = host.getCursor();
      if (peek === null || cursor === null) return;
      await peek.peekDefinition(cursor.getPosition());
    },
  });
  add({
    id: "editor.action.referenceSearch.trigger",
    label: "Peek References",
    keybindings: [KeyMod.Shift | KeyCode.F12],
    contextMenuGroupId: "navigation",
    contextMenuOrder: 3,
    run: async () => {
      const peek = host.getPeek();
      const cursor = host.getCursor();
      if (peek === null || cursor === null) return;
      await peek.peekReferences(cursor.getPosition());
    },
  });

  // --- Folding ---
  add({
    id: "editor.fold",
    label: "Fold",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft],
    run: () => {
      const folding = host.getFolding();
      const cursor = host.getCursor();
      if (folding === null || cursor === null) return;
      folding.fold(cursor.getPosition().lineNumber);
    },
  });
  add({
    id: "editor.unfold",
    label: "Unfold",
    keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
    run: () => {
      const folding = host.getFolding();
      const cursor = host.getCursor();
      if (folding === null || cursor === null) return;
      folding.unfold(cursor.getPosition().lineNumber);
    },
  });

  // --- Escape / Cancel ---
  add({
    id: "cancelSelection",
    label: "Cancel Selection or Active Widget",
    keybindings: [KeyCode.Escape],
    run: () => {
      if (host.contextMenu.getState().visible) {
        host.contextMenu.close();
        return;
      }
      if (host.commandPalette.getState().visible) {
        host.commandPalette.close();
        return;
      }
      const rename = host.getRename();
      if (rename?.getState().visible) {
        rename.cancel();
        return;
      }
      const suggest = host.getSuggest();
      if (suggest?.getState().visible) {
        suggest.cancel();
        return;
      }
      const signatureHelp = host.getSignatureHelp();
      if (signatureHelp?.getState().visible) {
        signatureHelp.hide();
        return;
      }
      const hover = host.getHover();
      if (hover?.getState().visible) {
        hover.hide();
        return;
      }
      const codeActions = host.getCodeActions();
      if (codeActions?.getState().visible) {
        codeActions.closeMenu();
        return;
      }
      const peek = host.getPeek();
      if (peek?.getState().visible) {
        peek.close();
        return;
      }
      const find = host.getFind();
      if (find?.getState().isRevealed) {
        find.close();
        return;
      }
      if (host.snippets.isActive()) {
        host.snippets.cancel();
        host.contextKeys.setContext("inSnippetMode", false);
        return;
      }
      const cursor = host.getCursor();
      if (cursor !== null) {
        const selections = cursor.getSelections();
        if (selections.length > 1) {
          cursor.resetToPrimaryCursor("escape");
        } else if (!selections[0].isEmpty()) {
          const pos = selections[0].getPosition();
          cursor.setPosition(pos, "escape");
        }
      }
    },
  });
}
