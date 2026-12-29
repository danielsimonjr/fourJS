import { Vector3 } from "@fourjs/math";
import { LinearTrajectory, type Trajectory } from "./trajectories.js";

/**
 * Traverses a sequence of native 3D trajectories by distance. Each section
 * contributes its sampled chord length, independently of its authored duration.
 * Give adjacent sections a common endpoint for a continuous path. At a joint
 * the point and tangent belong to the preceding section.
 *
 * Construction samples each section at `divisions` equal time intervals.
 * Increase this resolution for tight bends. Subsequent queries use binary
 * search and evaluate the original trajectory at the estimated time.
 */
export class ArcLengthPath {
  readonly #sections: Trajectory[];
  readonly #divisions: number;
  readonly #velocity = new Vector3();
  #lengths: Float64Array = new Float64Array(0);

  constructor(sections: readonly Trajectory[], divisions = 200) {
    if (sections.length === 0)
      throw new RangeError("ArcLengthPath needs at least one trajectory.");
    if (!Number.isSafeInteger(divisions) || divisions < 1)
      throw new RangeError("divisions must be a positive integer.");
    this.#sections = sections.slice();
    this.#divisions = divisions;
    this.updateArcLengths();
  }

  /** Approximate total distance in world units. */
  get length(): number {
    return this.#lengths[this.#lengths.length - 1];
  }

  /** Appends a trajectory and refreshes the cumulative distances. */
  add(section: Trajectory): this {
    this.#sections.push(section);
    try {
      this.updateArcLengths();
    } catch (error) {
      this.#sections.pop();
      throw error;
    }
    return this;
  }

  /** Appends a straight return to the start if the authored endpoints differ. */
  closePath(): this {
    const first = this.#sections[0].samplePosition(0).clone();
    const last = this.#sections[this.#sections.length - 1];
    const end =
      last instanceof LinearTrajectory
        ? last.to
        : last.samplePosition(last.duration);
    if (!first.equals(end))
      this.add(new LinearTrajectory({ from: end, to: first, duration: 1 }));
    return this;
  }

  /** Cumulative distance through each complete section, in authored order. */
  getCurveLengths(): number[] {
    return this.#sections.map(
      (_, i) => this.#lengths[(i + 1) * this.#divisions],
    );
  }

  /** Maps world distance to the authored section and local time in seconds. */
  locateDistance(distance: number): { sectionIndex: number; time: number } {
    const position = this.#locate(distance);
    const sectionIndex = Math.max(0, Math.ceil(position) - 1);
    return {
      sectionIndex,
      time: (position - sectionIndex) * this.#sections[sectionIndex].duration,
    };
  }

  /** Rebuilds the distance table after editing a trajectory's control data. */
  updateArcLengths(): void {
    const divisions = this.#divisions;
    const lengths = new Float64Array(this.#sections.length * divisions + 1);
    const point = new Vector3();
    let total = 0;
    let index = 1;
    for (const section of this.#sections) {
      if (!Number.isFinite(section.duration) || section.duration <= 0) {
        throw new RangeError(
          "ArcLengthPath sections need positive finite durations.",
        );
      }
      let previous = section.samplePosition(0, point);
      for (let i = 1; i <= divisions; i++) {
        const { x, y, z } = previous;
        previous = section.samplePosition(
          (i / divisions) * section.duration,
          point,
        );
        total += Math.hypot(previous.x - x, previous.y - y, previous.z - z);
        if (!Number.isFinite(total))
          throw new RangeError(
            "ArcLengthPath needs finite positions and total length.",
          );
        lengths[index++] = total;
      }
    }
    this.#lengths = lengths;
  }

  /** Returns a position at a fraction of total length, clamped to the endpoints. */
  getPointAt(fraction: number, out?: Vector3): Vector3 {
    const clamped = fraction < 0 ? 0 : fraction > 1 ? 1 : fraction;
    return this.sampleDistance(this.length * clamped, out);
  }

  /** Returns the unit tangent at a fraction of total length, or zero at a stationary point. */
  getTangentAt(fraction: number, out?: Vector3): Vector3 {
    const clamped = fraction < 0 ? 0 : fraction > 1 ? 1 : fraction;
    const distance = this.length * clamped;
    const position = this.#locate(distance);
    const index = position <= 0 ? 0 : Math.ceil(position) - 1;
    const section = this.#sections[index];
    const v = section.sampleVelocity(
      (position - index) * section.duration,
      this.#velocity,
    );
    const length = Math.hypot(v.x, v.y, v.z) || 1;
    return (out ?? new Vector3()).set(v.x / length, v.y / length, v.z / length);
  }

  /** Returns a position at an absolute distance in world units; clamps outside the path. */
  sampleDistance(distance: number, out?: Vector3): Vector3 {
    const position = this.#locate(distance);
    const index = position <= 0 ? 0 : Math.ceil(position) - 1;
    const section = this.#sections[index];
    return section.samplePosition((position - index) * section.duration, out);
  }

  /** Finds the section and local time fraction, encoded as index + fraction. */
  #locate(distance: number): number {
    if (Number.isNaN(distance))
      throw new RangeError("ArcLengthPath distance must not be NaN.");
    const lengths = this.#lengths;
    const last = lengths.length - 1;
    const totalLength = lengths[last];
    if (distance <= 0 || totalLength === 0) return 0;
    if (distance >= totalLength) return this.#sections.length;
    let low = 1;
    let high = last;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (lengths[mid] < distance) low = mid + 1;
      else high = mid;
    }
    const start = lengths[low - 1];
    const fraction = (distance - start) / (lengths[low] - start);
    return (low - 1 + fraction) / this.#divisions;
  }
}
