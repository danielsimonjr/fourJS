import {
  AnimationTrack,
  layoutFor,
  type AnimationTrackOptions,
} from "./track.js";

/** Selects the endpoint derivative used when constructing a smooth interpolating track. */
export type SmoothTrackEnding = "natural" | "flat" | "wrap";

/** Builds a Hermite curve from adjacent secants, with independently selected endpoint behavior. */
export function createSmoothTrack<T>(
  options: Pick<
    AnimationTrackOptions<T>,
    "path" | "adapter" | "times" | "values"
  >,
  endings: { start?: SmoothTrackEnding; end?: SmoothTrackEnding } = {},
): AnimationTrack<T> {
  const layout = layoutFor(options.adapter.kind);
  if (!layout)
    throw new TypeError(
      "Smooth keyframes require a scalar, vector or color adapter.",
    );
  const track = new AnimationTrack({ ...options, interpolation: "linear" });
  const { times, values } = track,
    n = times.length,
    size = layout.size;
  const samples = new Float64Array(n * size);
  for (let i = 0; i < n; i++) layout.read(values[i], samples, i * size);
  const scratch = new Float64Array(size),
    tangents: T[] = [];
  for (let i = 0; i < n; i++) {
    const first = i === 0,
      last = i === n - 1;
    const ending = first ? endings.start : last ? endings.end : undefined;
    for (let c = 0; c < size; c++) {
      if (n === 1 || ending === "flat") {
        scratch[c] = 0;
        continue;
      }
      const current = samples[i * size + c];
      const left = first ? n - 2 : i - 1,
        right = last ? 1 : i + 1;
      const prev =
        (current - samples[left * size + c]) /
        (first ? times[n - 1] - times[n - 2] : times[i] - times[i - 1]);
      const next =
        (samples[right * size + c] - current) /
        (last ? times[1] - times[0] : times[i + 1] - times[i]);
      if (first && ending !== "wrap") scratch[c] = next;
      else if (last && ending !== "wrap") scratch[c] = prev;
      else scratch[c] = (prev + next) * 0.5;
    }
    tangents.push(
      layout.write(scratch, 0, options.adapter.clone(values[i])) as T,
    );
  }
  return new AnimationTrack({
    ...options,
    interpolation: "hermite",
    inTangents: tangents,
    outTangents: tangents,
  });
}
