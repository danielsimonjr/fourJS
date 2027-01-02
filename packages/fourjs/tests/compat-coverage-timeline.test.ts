import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timeline } from "../src/compat/addons/inspector/tabs/Timeline.js";

let now = 0;
beforeEach(() => {
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

const statistics = () => ({ drawCalls: 0, triangles: 0, instances: 0 });

function renderer() {
  const value = {
    statistics: statistics(),
    render() {
      value.statistics.drawCalls += 2;
    },
    compute() {
      throw new Error("lost");
    },
    clear() {
      value.render();
    },
  };
  return value;
}

function record(timeline: Timeline, target: { render(): void }, count = 1) {
  for (let index = 0; index < count; index++) {
    now += 20;
    target.render();
    timeline.update();
  }
}

describe("Timeline recording", () => {
  it("records nested calls, draw counts and the frame rate", () => {
    const timeline = new Timeline();
    const target = renderer();
    timeline.setRenderer(target);
    timeline.setRenderer(target);
    timeline.startRecording();
    timeline.startRecording();
    now = 20;
    target.clear();
    timeline.update();
    expect(timeline.frames[0]?.fps).toBe(50);
    expect(timeline.frames[0]?.calls).toMatchObject([
      { method: "clear", depth: 0, drawCalls: 2 },
      { method: "render", depth: 1, drawCalls: 2 },
    ]);
    expect(timeline.buildUI().textContent).toContain("clearx1");
  });

  it("uses a supplied frame delta once and drops empty frames", () => {
    const timeline = new Timeline();
    const target = renderer();
    timeline.setFrameDelta(100);
    timeline.setRenderer(target);
    expect(timeline.toggleRecording()).toBe(true);
    timeline.update();
    timeline.setFrameDelta(10);
    record(timeline, target);
    record(timeline, target);
    expect(timeline.frames.map((frame) => frame.fps)).toEqual([100, 50]);
    target.render();
    timeline.update();
    expect(timeline.frames.at(-1)?.fps).toBe(0);
    expect(timeline.toggleRecording()).toBe(false);
    record(timeline, target);
    expect(timeline.frames).toHaveLength(3);
  });

  it("leaves a failed call out of the frame", () => {
    const timeline = new Timeline();
    const target = renderer();
    timeline.setRenderer(target);
    timeline.startRecording();
    expect(() => target.compute()).toThrow("lost");
    record(timeline, target);
    expect(timeline.frames[0]?.calls.map((call) => call.method)).toEqual([
      "render",
    ]);
  });

  it("records a renderer without statistics as unknown counts", () => {
    const timeline = new Timeline();
    const target = { render() {} };
    timeline.startRecording();
    timeline.setRenderer(target);
    record(timeline, target);
    expect(timeline.frames[0]?.calls[0]?.drawCalls).toBeNull();
    timeline.setRenderer(null);
    record(timeline, target);
    expect(timeline.frames).toHaveLength(1);
  });

  it("does not split a frame while a call is still running", () => {
    const timeline = new Timeline();
    const target = { render: () => timeline.update(), copy() {} };
    timeline.setRenderer(target);
    timeline.startRecording();
    target.copy();
    target.render();
    expect(timeline.frames).toHaveLength(0);
  });

  it("keeps 500 frames and moves an older selection with them", () => {
    const timeline = new Timeline();
    const target = renderer();
    timeline.setRenderer(target);
    timeline.startRecording();
    record(timeline, target, 10);
    const chosen = timeline.selectFrame(5);
    record(timeline, target, 492);
    expect(timeline.frames).toHaveLength(500);
    expect(timeline.selectedFrameIndex).toBe(3);
    expect(timeline.frames[3]).toBe(chosen);
    record(timeline, target, 10);
    expect(timeline.selectedFrameIndex).toBe(0);
    timeline.renderSlider();
    expect(timeline.headerElement.textContent).toBe("Frame 1/500");
    timeline.dispose();
    expect(timeline.frames).toHaveLength(0);
    expect(timeline.renderer).toBeNull();
  });
});

describe("Timeline selection and labels", () => {
  it.each([-1, 1, 0.5, Number.NaN])("rejects frame index %s", (index) => {
    const timeline = new Timeline();
    const target = renderer();
    timeline.setRenderer(target);
    timeline.startRecording();
    record(timeline, target);
    expect(timeline.selectFrame(index)).toBeNull();
    expect(timeline.selectedFrameIndex).toBe(-1);
    timeline.renderTimelineTrack();
    expect(timeline.buildUI().textContent).not.toContain("renderx1");
  });

  it("describes blocks, textures and targets with fallbacks", () => {
    const timeline = new Timeline();
    const block = timeline.createBlock({
      method: "finishCompute",
      depth: 0,
      drawCalls: null,
      triangles: null,
      instances: null,
    });
    expect(block).toMatchObject({
      color: "#198342",
      detail: "finishCompute (draw count unavailable)",
    });
    expect(timeline.updateVisibleBlocks()).toBe(1);
    expect(timeline.getColorForMethod("other")).toBe("#607d8b");
    expect(timeline.getCallDetail({})).toBe("call (draw count unavailable)");
    expect(timeline.getCallDetail({ drawCalls: 0 })).toBe("call (0 draws)");
    expect(timeline.getRenderTargetDetails({})).toBe("0x0 (0x MSAA)");
    expect(
      timeline.getRenderTargetDetails({ width: 4, height: 2, samples: 4 }),
    ).toBe("4x2 (4x MSAA)");
    expect(timeline.getTextureFilterName(1006)).toBe("LinearFilter");
    expect(timeline.getTextureFilterName(1)).toBe("Filter(1)");
    expect(timeline.getTextureWrapName(1000)).toBe("RepeatWrapping");
    expect(timeline.getTextureWrapName(1)).toBe("Wrap(1)");
    expect(timeline.getTextureName(null)).toBe("none");
    expect(timeline.getTextureName({ name: "n", uuid: "u" })).toBe("n");
    expect(timeline.getTextureName({ uuid: "u" })).toBe("u");
    expect(timeline.getTextureName({})).toBe("Texture");
    expect(timeline.resolveIndirectTriangles({ triangles: 3 })).toBe(3);
    expect(timeline.resolveIndirectTriangles({ triangles: Infinity })).toBe(0);
    expect(timeline.resolveIndirectTriangles({})).toBe(0);
  });
});
