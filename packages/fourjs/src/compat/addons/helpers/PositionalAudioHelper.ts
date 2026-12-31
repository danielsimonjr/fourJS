import { DebugDrawBuffer } from "@fourjs/diagnostics";
import type { Node } from "@fourjs/scene";
import { collectAudioConeGuide } from "../../../audio-cone-guide.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { LineSegments } from "../../primitives.js";

/** Positional audio node shape consumed by {@link PositionalAudioHelper}. */
export interface PositionalAudioLike {
  readonly native: Node;
  readonly panner: {
    readonly coneInnerAngle: number;
    readonly coneOuterAngle: number;
  };
}

/** Visualizes the directional inner/outer cones of a PositionalAudio emitter via native {@link collectAudioConeGuide}. */
export class PositionalAudioHelper extends LineSegments<
  BufferGeometry,
  LineBasicMaterial
> {
  readonly audio: PositionalAudioLike;
  range: number;
  divisionsInnerAngle: number;
  divisionsOuterAngle: number;

  constructor(
    audio: PositionalAudioLike,
    range = 1,
    divisionsInnerAngle = 16,
    divisionsOuterAngle = 2,
  ) {
    const geometry = new BufferGeometry();
    const material = new LineBasicMaterial({ vertexColors: true });
    super(geometry, material);
    this.type = "PositionalAudioHelper";
    this.audio = audio;
    this.range = range;
    this.divisionsInnerAngle = divisionsInnerAngle;
    this.divisionsOuterAngle = divisionsOuterAngle;
    this.update();
  }

  update(): void {
    const buffer = new DebugDrawBuffer();
    collectAudioConeGuide(buffer, this.audio.native, this.audio.panner, {
      range: this.range,
      innerSegments: this.divisionsInnerAngle,
      outerSegments: this.divisionsOuterAngle,
    });
    const count = buffer.lineCount;
    const positions = new Float32Array(count * 6);
    const colors = new Float32Array(count * 8);
    buffer.writePositions(positions);
    buffer.writeColors(colors);
    this.geometry.setAttribute("position", new BufferAttribute(positions, 3));
    this.geometry.setAttribute("color", new BufferAttribute(colors, 4));
  }

  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
