import { expect, it } from "vitest";
import { AudioBus, type AudioRouteNode } from "../src/scene-audio.js";

function graph() {
  const edges = new Map<AudioRouteNode, Set<AudioRouteNode>>();
  const context: { createGain(): AudioRouteNode } = { createGain: node };
  function node(reject = false): AudioRouteNode & { context: typeof context } {
    const outputs = new Set<AudioRouteNode>();
    const result = {
      context,
      connect(target: AudioRouteNode) {
        if (reject) throw new Error("Unusable output");
        outputs.add(target);
      },
      disconnect(target: AudioRouteNode) {
        expect(outputs.delete(target)).toBe(true);
      },
    } as AudioRouteNode & { context: typeof context };
    edges.set(result, outputs);
    return result;
  }
  return { node, edges };
}
it("replaces filter chains, restores routing after failure and disconnects only owned edges", () => {
  const { node, edges } = graph();
  const out = node(),
    a = node(),
    b = node(),
    tap = node();
  const bus = new AudioBus(out);
  a.connect(tap);
  bus.setFilters([a, b]);
  expect(bus.filters).toEqual([a, b]);
  expect(edges.get(a)).toEqual(new Set([tap, b]));
  expect(() => bus.setFilters([a, node(true)])).toThrow("Unusable output");
  expect(edges.get(bus.input)).toEqual(new Set([a]));
  expect(edges.get(a)).toEqual(new Set([tap, b]));
  for (const invalid of [
    [a, a],
    [bus.input],
    [bus.output],
    [out],
    [graph().node()],
  ]) {
    expect(() => bus.setFilters(invalid)).toThrow(RangeError);
  }
  bus.setFilters([]);
  expect(edges.get(a)).toEqual(new Set([tap]));
  expect(edges.get(bus.input)).toEqual(new Set([bus.output]));
  bus.dispose();
  bus.dispose();
  expect(edges.get(bus.output)?.size).toBe(0);
  expect(() => bus.setFilters([])).toThrow("disposed");
});

it("guards source lifetime, context and feedback across filter changes", () => {
  const { node, edges } = graph(),
    out = node(),
    filter = node(),
    source = node(),
    bus = new AudioBus(out);
  bus.setFilters([filter]);
  for (const bad of [graph().node(), out, bus.output, bus.input, filter])
    expect(() => bus.connectSource(bad)).toThrow(RangeError);
  const release = bus.connectSource(source);
  expect(bus.connectSource(source)).toBe(release);
  expect(() => bus.setFilters([source])).toThrow(RangeError);
  release();
  bus.connectSource(source);
  release();
  expect(edges.get(source)?.has(bus.input)).toBe(true);
  bus.dispose();
  expect(edges.get(source)?.size).toBe(0);
  expect(() => bus.connectSource(source)).toThrow("disposed");
});
