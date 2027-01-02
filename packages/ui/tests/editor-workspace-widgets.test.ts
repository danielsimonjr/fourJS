import { describe, expect, it, vi } from "vitest";
import { SceneKeyEvent } from "@fourjs/input";
import {
  AccordionSection,
  CommandPalette,
  Panel,
  TimelineWidget,
  type UIWidget,
  type CommandItem,
} from "../src/index.js";

function keyEvent(target: UIWidget, key: string, shift = false): SceneKeyEvent {
  return new SceneKeyEvent({
    type: "keydown",
    target,
    key,
    code: key,
    modifiers: { shift, ctrl: false, alt: false, meta: false },
  });
}

describe("TimelineWidget", () => {
  it("validates options and steps, ticks, loops, snaps, and scrubs time", () => {
    expect(() => new TimelineWidget({ duration: 0 })).toThrow(RangeError);
    expect(() => new TimelineWidget({ fps: 0 })).toThrow(RangeError);
    expect(() => new TimelineWidget({ snapInterval: -1 })).toThrow(RangeError);
    expect(() => new TimelineWidget({ zoom: 0 })).toThrow(RangeError);

    const tl = new TimelineWidget({
      duration: 4,
      fps: 20,
      snapInterval: 0.25,
      loop: true,
    });
    const changes: number[] = [];
    tl.on("uivaluechange", (e) => changes.push(e.current));

    tl.setTime(1.37);
    expect(tl.currentTime).toBeCloseTo(1.25, 6);
    expect(tl.currentFrame).toBe(25);
    expect(changes).toHaveLength(1);

    tl.setTime(1.25);
    expect(changes).toHaveLength(1); // unchanged

    tl.togglePlay();
    expect(tl.playing).toBe(true);
    tl.tick(0); // non-positive delta ignored
    tl.tick(3.0); // 1.25 + 3.0 = 4.25 -> wraps to 0.25
    expect(tl.currentTime).toBeCloseTo(0.25, 6);

    tl.loop = false;
    tl.tick(10); // clamps to 4 and pauses
    expect(tl.currentTime).toBe(4);
    expect(tl.playing).toBe(false);
    tl.tick(1); // paused -> no-op
    expect(tl.currentTime).toBe(4);

    // Zoom and scroll normalized coordinate conversions
    tl.setZoom(2);
    tl.setScrollOffset(0.5); // half of the 2 s that zoom 2 hides
    expect(tl.zoom).toBe(2);
    expect(tl.scrollOffset).toBe(0.5);
    expect(tl.timeToNormalized(2)).toBeCloseTo(0.5, 6);
    expect(tl.normalizedToTime(0.5)).toBeCloseTo(2, 6);
    tl.scrubNormalized(0.75);
    expect(tl.currentTime).toBeCloseTo(2.5, 6);
    expect(() => tl.setZoom(0)).toThrow(RangeError);
    expect(() => tl.setScrollOffset(-1)).toThrow(RangeError);
  });

  it("manages tracks, locked tracks, keyframes, selection, and keyboard controls", () => {
    const tl = new TimelineWidget({ duration: 5, fps: 10, snapInterval: 0.1 });
    tl.addTrack({
      id: "pos",
      label: "Position",
      keyframes: [
        { id: "k2", time: 2.0 },
        { id: "k1", time: 0.5, easing: "ease-in-out" },
      ],
    });
    tl.addTrack({ id: "rot", label: "Rotation", locked: true });
    expect(() => tl.addTrack({ id: "pos", label: "Dup" })).toThrow(RangeError);

    expect(tl.tracks[0]?.keyframes.map((k) => k.id)).toEqual(["k1", "k2"]);
    expect(tl.addKeyframe("pos", { id: "k3", time: 1.04 })).toBe(true);
    expect(tl.addKeyframe("missing", { id: "x", time: 1 })).toBe(false);
    expect(tl.addKeyframe("rot", { id: "x", time: 1 })).toBe(false);
    expect(tl.addKeyframe("pos", { id: "k3", time: 2 })).toBe(false); // duplicate

    expect(tl.moveKeyframe("pos", "k3", 3.04)).toBe(true);
    expect(tl.tracks[0]?.keyframes.map((k) => k.id)).toEqual([
      "k1",
      "k2",
      "k3",
    ]);
    expect(tl.moveKeyframe("rot", "x", 1)).toBe(false);
    expect(tl.moveKeyframe("pos", "nope", 1)).toBe(false);
    expect(tl.moveKeyframe("missing", "k1", 1)).toBe(false);

    expect(tl.selectKeyframe("pos", "k2")).toBe(true);
    expect(tl.selectedKeyframeId).toBe("k2");
    expect(tl.selectKeyframe("pos", "nope")).toBe(false);
    expect(tl.selectKeyframe("missing", "k1")).toBe(false);
    expect(tl.selectKeyframe(null, null)).toBe(true);
    expect(tl.selectedKeyframeId).toBeNull();

    // Keyboard controls
    tl.setTime(1.0);
    tl.emit("keydown", keyEvent(tl, "ArrowRight"));
    expect(tl.currentTime).toBeCloseTo(1.1, 6);
    tl.emit("keydown", keyEvent(tl, "ArrowLeft", true));
    expect(tl.currentTime).toBeCloseTo(0.1, 6);
    tl.emit("keydown", keyEvent(tl, "End"));
    expect(tl.currentTime).toBe(5);
    tl.emit("keydown", keyEvent(tl, "Home"));
    expect(tl.currentTime).toBe(0);
    tl.emit("keydown", keyEvent(tl, " "));
    expect(tl.playing).toBe(true);
    tl.emit("keydown", keyEvent(tl, " "));
    expect(tl.playing).toBe(false);

    // Delete selected keyframe via keyboard
    tl.selectKeyframe("pos", "k3");
    tl.emit("keydown", keyEvent(tl, "Delete"));
    expect(tl.selectedKeyframeId).toBeNull();
    expect(tl.tracks[0]?.keyframes.map((k) => k.id)).toEqual(["k1", "k2"]);
    tl.emit("keydown", keyEvent(tl, "Backspace")); // nothing selected -> no-op
    tl.emit("keydown", keyEvent(tl, "Tab")); // unhandled key

    // Disabled ignores keys
    tl.disabled = true;
    tl.emit("keydown", keyEvent(tl, "ArrowRight"));
    expect(tl.currentTime).toBe(0);
    tl.disabled = false;

    expect(tl.removeKeyframe("pos", "k1")).toBe(true);
    expect(tl.removeKeyframe("rot", "k1")).toBe(false);
    expect(tl.removeKeyframe("pos", "nope")).toBe(false);
    expect(tl.removeKeyframe("missing", "k1")).toBe(false);

    expect(tl.removeTrack("rot")).toBe(true);
    expect(tl.removeTrack("missing")).toBe(false);
    tl.selectKeyframe("pos", "k2");
    expect(tl.removeTrack("pos")).toBe(true);
    expect(tl.selectedKeyframeId).toBeNull();
    tl.dispose();
  });
});

describe("CommandPalette", () => {
  it("fuzzy-filters commands, skips disabled items, navigates via keyboard, and executes", () => {
    const ran: string[] = [];
    const commands: CommandItem[] = [
      {
        id: "add-cube",
        label: "Add Box Mesh",
        category: "Create",
        shortcut: "Shift+A",
        keywords: ["cube", "primitive"],
        run: () => ran.push("add-cube"),
      },
      {
        id: "export-glb",
        label: "Export GLB Archive",
        category: "File",
        shortcut: "Ctrl+E",
        run: () => ran.push("export-glb"),
      },
      {
        id: "locked-action",
        label: "Export Disabled Action",
        category: "File",
        disabled: true,
        run: () => ran.push("locked-action"),
      },
    ];
    const palette = new CommandPalette({ commands, open: false });
    const activated = vi.fn();
    palette.on("uiactivate", activated);

    expect(palette.open).toBe(false);
    palette.toggle();
    expect(palette.open).toBe(true);
    palette.show(); // idempotent

    // Register & unregister dynamic command
    palette.registerCommand({
      id: "frame-sel",
      label: "Frame Selected",
      category: "View",
      run: () => ran.push("frame-sel"),
    });
    expect(() =>
      palette.registerCommand({ id: "frame-sel", label: "Dup" }),
    ).toThrow(RangeError);
    expect(palette.filteredCommands).toHaveLength(4);
    expect(palette.unregisterCommand("frame-sel")).toBe(true);
    expect(palette.unregisterCommand("missing")).toBe(false);

    // Fuzzy subsequence, substring & keyword search
    palette.setQuery("cube");
    expect(palette.query).toBe("cube");
    expect(palette.filteredCommands.map((c) => c.id)).toEqual(["add-cube"]);

    palette.setQuery("mesh"); // middle substring
    expect(palette.filteredCommands.map((c) => c.id)).toEqual(["add-cube"]);

    palette.setQuery("eglb"); // subsequence of Export GLB Archive
    expect(palette.filteredCommands.map((c) => c.id)).toEqual(["export-glb"]);
    palette.toggle();
    expect(palette.open).toBe(false);
    palette.toggle();
    expect(palette.open).toBe(true);

    palette.setQuery("export");
    expect(palette.filteredCommands.map((c) => c.id)).toEqual([
      "export-glb",
      "locked-action",
    ]);

    palette.setQuery("zzzz-no-match");
    expect(palette.filteredCommands).toHaveLength(0);
    expect(palette.activeIndex).toBe(-1);
    expect(palette.executeActive()).toBe(false);

    // Keyboard navigation skips disabled commands
    palette.setQuery("");
    expect(palette.activeIndex).toBe(0);
    palette.emit("keydown", keyEvent(palette, "ArrowDown"));
    expect(palette.activeIndex).toBe(1);
    palette.emit("keydown", keyEvent(palette, "ArrowDown")); // skips disabled index 2, wraps to 0
    expect(palette.activeIndex).toBe(0);
    palette.emit("keydown", keyEvent(palette, "ArrowUp")); // wraps backward skipping disabled to 1
    expect(palette.activeIndex).toBe(1);
    palette.emit("keydown", keyEvent(palette, "Home"));
    expect(palette.activeIndex).toBe(0);
    palette.emit("keydown", keyEvent(palette, "End"));
    expect(palette.activeIndex).toBe(1);
    palette.emit("keydown", keyEvent(palette, "Tab")); // unhandled

    // Enter executes active command and closes palette
    palette.emit("keydown", keyEvent(palette, "Enter"));
    expect(ran).toEqual(["export-glb"]);
    expect(activated).toHaveBeenCalledTimes(1);
    expect(palette.open).toBe(false);

    // Escape closes when open; keys ignored when closed or disabled
    palette.emit("keydown", keyEvent(palette, "Enter")); // closed -> no-op
    palette.show();
    palette.disabled = true;
    palette.emit("keydown", keyEvent(palette, "Escape"));
    expect(palette.open).toBe(true);
    palette.disabled = false;
    palette.emit("keydown", keyEvent(palette, "Escape"));
    expect(palette.open).toBe(false);
    palette.hide(); // idempotent

    expect(palette.executeById("locked-action")).toBe(false);
    expect(palette.executeById("missing")).toBe(false);
    expect(palette.executeById("add-cube")).toBe(true);
    expect(ran).toEqual(["export-glb", "add-cube"]);

    // All-disabled palette has activeIndex -1
    const disabledOnly = new CommandPalette({
      commands: [{ id: "only", label: "Only", disabled: true }],
    });
    expect(disabledOnly.activeIndex).toBe(-1);
    disabledOnly.emit("keydown", keyEvent(disabledOnly, "ArrowDown"));
    expect(disabledOnly.activeIndex).toBe(-1);
    disabledOnly.dispose();
    palette.dispose();
  });
});

describe("AccordionSection", () => {
  it("toggles expansion, updates child visibility and height, and handles keyboard input", () => {
    expect(
      () => new AccordionSection({ title: "Bad", headerHeight: 0 }),
    ).toThrow(RangeError);
    expect(
      () => new AccordionSection({ title: "Bad", bodyHeight: -1 }),
    ).toThrow(RangeError);

    const section = new AccordionSection({
      title: "Transform",
      badge: "3 props",
      expanded: true,
      headerHeight: 28,
      bodyHeight: 120,
    });
    const child = new Panel({ width: 100, height: 24 });
    section.add(child);
    const changes: number[] = [];
    section.on("uivaluechange", (e) => changes.push(e.current));

    expect(section.title).toBe("Transform");
    expect(section.badge).toBe("3 props");
    expect(section.expanded).toBe(true);
    expect(section.effectiveHeight).toBe(148);
    expect(child.visible).toBe(true);

    section.collapse();
    expect(section.expanded).toBe(false);
    expect(section.effectiveHeight).toBe(28);
    expect(child.parent?.visible).toBe(false);
    expect(child.visible).toBe(true);
    expect(changes).toEqual([0]);

    section.collapse(); // idempotent
    expect(changes).toEqual([0]);

    section.expand();
    expect(section.expanded).toBe(true);
    expect(section.effectiveHeight).toBe(148);
    expect(child.visible).toBe(true);
    expect(changes).toEqual([0, 1]);

    section.setTitle("Material");
    section.setBadge("PBR");
    expect(section.title).toBe("Material");
    expect(section.badge).toBe("PBR");

    // Keyboard controls
    section.emit("keydown", keyEvent(section, "ArrowLeft"));
    expect(section.expanded).toBe(false);
    section.emit("keydown", keyEvent(section, "ArrowRight"));
    expect(section.expanded).toBe(true);
    section.emit("keydown", keyEvent(section, "Enter"));
    expect(section.expanded).toBe(false);
    section.emit("keydown", keyEvent(section, " "));
    expect(section.expanded).toBe(true);
    section.emit("keydown", keyEvent(section, "Tab"));

    section.disabled = true;
    section.toggle();
    section.emit("keydown", keyEvent(section, "Enter"));
    expect(section.expanded).toBe(true);

    section.dispose();
  });
});

describe("workspace widget edge cases", () => {
  it("plays and steps frames between snap positions", () => {
    const tl = new TimelineWidget({ duration: 1, fps: 30, snapInterval: 0.25 });
    for (let i = 0; i < 3; i++) tl.stepFrame(1);
    expect(tl.currentTime).toBeCloseTo(0.1, 9);
    tl.togglePlay();
    for (let i = 0; i < 6; i++) tl.tick(1 / 60);
    expect(tl.currentTime).toBeCloseTo(0.2, 9);
    tl.stepFrame(-100);
    expect(tl.currentTime).toBe(0);
    tl.setTime(0.3);
    expect(tl.currentTime).toBe(0.25);
  });

  it("keeps the viewport inside the timeline", () => {
    expect(() => new TimelineWidget({ zoom: 0.5 })).toThrow(RangeError);
    const tl = new TimelineWidget({ duration: 8, scrollOffset: 1 });
    expect(() => tl.setZoom(0.99)).toThrow(RangeError);
    expect(tl.normalizedToTime(0)).toBe(0);
    expect(tl.normalizedToTime(1)).toBe(8);
    tl.setZoom(4);
    expect(tl.normalizedToTime(0)).toBe(6);
    expect(tl.normalizedToTime(1)).toBe(8);
    expect(tl.timeToNormalized(7)).toBe(0.5);
  });

  it("rejects duplicate initial IDs", () => {
    const tl = new TimelineWidget();
    const keyframes = [
      { id: "k", time: 0 },
      { id: "k", time: 1 },
    ];
    expect(() => tl.addTrack({ id: "t", label: "T", keyframes })).toThrow(
      /"k"/,
    );
    expect(tl.tracks).toHaveLength(0);
    const commands = [
      { id: "c", label: "One" },
      { id: "c", label: "Two" },
    ];
    expect(() => new CommandPalette({ commands })).toThrow(/"c"/);
  });

  it("hides children added to a collapsed section and keeps their own state", () => {
    const section = new AccordionSection({ title: "S", expanded: false });
    const late = new Panel({});
    const off = new Panel({});
    off.visible = false;
    section.add(late, off);
    expect(late.parent?.visible).toBe(false);
    expect(late.visible).toBe(true);
    section.expand();
    expect([late.visible, off.visible]).toEqual([true, false]);
    section.collapse();
    section.remove(late);
    expect(late.visible).toBe(true);
    section.expand();
    expect(off.visible).toBe(false);
  });

  it("ignores keys that bubble from a child control", () => {
    const ran: string[] = [];
    const section = new AccordionSection({ title: "S" });
    const tl = new TimelineWidget();
    const palette = new CommandPalette({
      commands: [{ id: "run", label: "Run", run: () => ran.push("run") }],
      open: true,
    });
    for (const parent of [section, tl]) {
      const child = new Panel({});
      parent.add(child);
      const event = keyEvent(child, " ");
      parent.emit("keydown", event);
      expect(event.defaultPrevented).toBe(false);
    }
    const paletteChild = new Panel({});
    palette.add(paletteChild);
    const enter = keyEvent(paletteChild, "Enter");
    palette.emit("keydown", enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(ran).toEqual([]);
    expect(palette.open).toBe(true);
    expect(section.expanded).toBe(true);
    expect(tl.playing).toBe(false);
  });

  it("handles exact duration boundary in tick() and defends track snapshots from mutation", () => {
    const tl = new TimelineWidget({ duration: 2, loop: false });
    tl.togglePlay();
    tl.tick(2);
    expect(tl.currentTime).toBe(2);
    expect(tl.playing).toBe(false);

    tl.loop = true;
    tl.setTime(1);
    tl.togglePlay();
    tl.tick(1);
    expect(tl.currentTime).toBe(0);
    expect(tl.playing).toBe(true);

    const returned = tl.addTrack({
      id: "locked",
      label: "Locked",
      locked: true,
      keyframes: [{ id: "k1", time: 0.5 }],
    });
    returned.locked = false;
    returned.keyframes.push({ id: "k2", time: 1.5 });
    returned.keyframes[0].time = 1.9;
    const exposed = tl.tracks[0];
    exposed.locked = false;
    exposed.keyframes.length = 0;

    expect(tl.tracks[0]?.locked).toBe(true);
    expect(tl.tracks[0]?.keyframes).toEqual([{ id: "k1", time: 0.5 }]);
    expect(tl.addKeyframe("locked", { id: "k3", time: 1 })).toBe(false);
  });
});

describe("workspace widget state boundaries", () => {
  it.each([NaN, Infinity, -Infinity])(
    "rejects invalid frame and keyframe times (%s) before changing state",
    (value) => {
      const timeline = new TimelineWidget({ duration: 2, currentTime: 1 });
      timeline.addTrack({
        id: "track",
        label: "Track",
        keyframes: [{ id: "key", time: 1 }],
      });

      expect(() => timeline.stepFrame(value)).toThrow(RangeError);
      expect(() => timeline.setTime(value)).toThrow(RangeError);
      expect(() =>
        timeline.addTrack({
          id: "invalid",
          label: "Invalid",
          keyframes: [{ id: "key", time: value }],
        }),
      ).toThrow(RangeError);
      expect(() =>
        timeline.addKeyframe("track", { id: "bad", time: value }),
      ).toThrow(RangeError);
      expect(() => timeline.moveKeyframe("track", "key", value)).toThrow(
        RangeError,
      );
      expect(timeline.currentTime).toBe(1);
      expect(timeline.tracks.map((track) => track.keyframes)).toEqual([
        [{ id: "key", time: 1 }],
      ]);
    },
  );

  it("goes to the exact duration when End does not align with the snap interval", () => {
    const timeline = new TimelineWidget({ duration: 1, snapInterval: 0.3 });
    timeline.emit("keydown", keyEvent(timeline, "End"));
    expect(timeline.currentTime).toBe(1);
  });

  it("notifies its projection when playback stops at an unchanged playhead", () => {
    const timeline = new TimelineWidget({ duration: 1, currentTime: 1 });
    timeline.togglePlay();
    const version = timeline.accessibilityVersion;
    const onTime = vi.fn();
    timeline.on("uivaluechange", onTime);
    timeline.tick(0.1);
    expect(timeline.playing).toBe(false);
    expect(timeline.currentTime).toBe(1);
    expect(timeline.accessibilityVersion).toBeGreaterThan(version);
    expect(onTime).not.toHaveBeenCalled();
  });

  it("blocks active execution while closed and all execution while disabled or disposed", () => {
    const run = vi.fn();
    const palette = new CommandPalette({
      open: false,
      commands: [{ id: "command", label: "Command", run }],
    });
    expect(palette.executeActive()).toBe(false);
    expect(palette.executeById("command")).toBe(true);
    palette.show();
    palette.disabled = true;
    expect(palette.executeActive()).toBe(false);
    expect(palette.executeById("command")).toBe(false);
    palette.disabled = false;
    palette.dispose();
    expect(palette.executeActive()).toBe(false);
    expect(palette.executeById("command")).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("preserves visibility edits while the accordion body is collapsed", () => {
    const section = new AccordionSection({ title: "Section" });
    const child = new Panel({});
    child.visible = false;
    section.add(child);
    section.collapse();
    child.visible = true;
    expect(child.parent?.visible).toBe(false);
    section.expand();
    expect(child.visible).toBe(true);
    expect(child.parent?.visible).toBe(true);
  });
});
