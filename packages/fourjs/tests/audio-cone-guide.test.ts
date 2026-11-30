import { expect, it } from "vitest";
import { DebugDrawBuffer, debugDrawStreams } from "@fourjs/diagnostics";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { collectAudioConeGuide } from "../src/audio-cone-guide.js";

it("tracks live full cone angles, orientation, and world radius", () => {
  const emitter = new Group(),
    parent = new Group(),
    buffer = new DebugDrawBuffer();
  const panner = { coneInnerAngle: 60, coneOuterAngle: 120 };
  parent.add(emitter);
  parent.position.set(1, 2, 3);
  parent.scale.set(2, 3, 4);
  parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  expect(
    collectAudioConeGuide(buffer, emitter, panner, {
      range: 2,
      innerSegments: 2,
      outerSegments: 1,
    }),
  ).toBe(11);
  const { positions, colors } = debugDrawStreams(buffer);
  expect([...colors.slice(0, 4)]).toEqual([1, 1, 0, 1]);
  expect(positions[3]).toBeCloseTo(0);
  expect(positions[4]).toBeCloseTo(2);
  expect(positions[5]).toBeCloseTo(3 + Math.sqrt(3));
  buffer.clear();
  panner.coneOuterAngle = 60;
  expect(
    collectAudioConeGuide(buffer, emitter, panner, { innerSegments: 2 }),
  ).toBe(5);
  expect([...debugDrawStreams(buffer).colors.slice(0, 4)]).toEqual([
    0, 1, 0, 1,
  ]);
});
it("handles collapsed poses and rejects invalid angular or subdivision inputs", () => {
  const b = new DebugDrawBuffer(),
    e = new Group(),
    p = { coneInnerAngle: 0, coneOuterAngle: 0 };
  e.scale.set(0, 0, 0);
  expect(collectAudioConeGuide(b, e, p)).toBe(1);
  expect([...debugDrawStreams(b).positions.slice(0, 6)]).toEqual([
    0, 0, 0, 0, 0, -1,
  ]);
  for (const options of [
    { range: 0 },
    { outerSegments: 1.5 },
    { innerSegments: 0 },
  ])
    expect(() => collectAudioConeGuide(b, e, p, options)).toThrow();
  expect(() =>
    collectAudioConeGuide(b, e, { ...p, coneInnerAngle: 361 }),
  ).toThrow();
});

it("retains custom sector colors and finite spokes for a vertical emitter with collapsed width", () => {
  const emitter = new Group();
  emitter.scale.set(0, 1, 1);
  emitter.rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const buffer = new DebugDrawBuffer();
  collectAudioConeGuide(
    buffer,
    emitter,
    { coneInnerAngle: 0, coneOuterAngle: 180 },
    {
      innerColor: [1, 0, 1, 1],
      outerColor: [0, 1, 1, 1],
      outerSegments: 1,
    },
  );
  const { positions, colors } = debugDrawStreams(buffer);
  expect([...positions.slice(0, 6)].every(Number.isFinite)).toBe(true);
  expect(Math.abs(positions[5])).toBeCloseTo(1);
  expect([...colors.slice(0, 4)]).toEqual([0, 1, 1, 1]);
  expect([
    ...colors.slice(buffer.lineCount * 8 - 4, buffer.lineCount * 8),
  ]).toEqual([1, 0, 1, 1]);
});

it("draws the selected +Z acoustic axis in the emitter frame", () => {
  const b = new DebugDrawBuffer(),
    e = new Group();
  collectAudioConeGuide(
    b,
    e,
    { coneInnerAngle: 0, coneOuterAngle: 0 },
    { forwardAxis: "positive-z" },
  );
  expect([...debugDrawStreams(b).positions.slice(0, 6)]).toEqual([
    0, 0, 0, 0, 0, 1,
  ]);
});
