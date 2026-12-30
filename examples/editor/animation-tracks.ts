import {
  AnimationClip,
  AnimationTrack,
  vector3Adapter,
} from "fourJS/animation";
import { Vector3 } from "fourJS/math";
import { action, byId, ui } from "./controls.js";
import { clipEditor } from "./clip-editor.js";
import { playbackRange } from "./clip-playback.js";
import { held, outgoing, pose } from "./motion.js";
import {
  initialSettings,
  type Session,
  type Vec,
  type KeyModes,
} from "./types.js";

// This guide draws straight segments in parent space. A unit interval per
// segment puts samples on exact corners even for keys a millisecond apart.
function positionPath(points: Vec[]) {
  if (points.every((p) => p.every((v, i) => v === points[0][i]))) return;
  const track = new AnimationTrack({
    path: "position",
    times: points.map((_, i) => i),
    adapter: vector3Adapter,
    values: points.map((p) => new Vector3(...p)),
  });
  return new AnimationClip({ name: "Position", tracks: [track] });
}

// One SVG path per channel keeps dense imported tracks out of the DOM.
function plot(
  xs: number[],
  values: number[][],
  keys: number[],
  holds: (frame: number, axis: number) => boolean,
) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 1000 32");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const low = Math.min(...values.flat());
  const span = Math.max(...values.flat()) - low;
  function path(d: string, color: string) {
    const line = document.createElementNS(ns, "path");
    line.setAttribute("d", d);
    line.setAttribute("stroke", color);
    line.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(line);
  }
  for (const [axis, color] of ["#cd4050", "#168061", "#3761cf"].entries()) {
    if (axis >= values[0].length) break;
    const coords = values.map((v, i) => {
      const y = (span ? 27 - ((v[axis] - low) / span) * 22 : 16).toFixed(2);
      return i && holds(i - 1, axis)
        ? "H" + xs[i] + "V" + y
        : (i ? "L" : "M") + xs[i] + " " + y;
    });
    path(coords.join(""), values[0].length === 1 ? "var(--accent)" : color);
  }
  if (keys.length)
    path(keys.map((x) => "M" + x + " 13l4 3-4 3-4-3Z").join(""), "#514d64");
  return svg;
}

/** Show the selected object's channels, with one shared playhead for every row. */
export function animationTracks(
  session: Session,
  seek: (time: number) => void,
  playhead: () => number,
  sync: () => void,
  pause: () => void,
  showProject: () => void,
) {
  const bar = byId("timeline");
  const panel = ui("div");
  panel.id = "tracks";
  panel.hidden = true;
  const toggle = action(
    "Animation tracks",
    () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) clips.close();
      refresh();
      sync();
    },
    "tracks",
  );
  toggle.setAttribute("aria-controls", panel.id);
  bar.append(toggle, panel);
  const clips = clipEditor(
    session,
    bar,
    seek,
    pause,
    playhead,
    showProject,
    () => {
      panel.hidden = true;
      refresh();
      sync();
    },
  );
  let pinned = false;
  let hovered = false;
  let clip: AnimationClip | undefined;
  function refresh() {
    clips.refresh();
    toggle.ariaExpanded = String(!panel.hidden);
    panel.replaceChildren();
    clip = undefined;
    hovered = false;
    if (panel.hidden) return;
    const item = session.selected;
    if (!item?.keyframes?.length) {
      panel.append(ui("span", "", "Select an object with keyframes."));
      return;
    }
    const range = playbackRange(session.settings ?? initialSettings);
    const { start, end } = range;
    const keys = item.keyframes.filter((k) => k.time >= start && k.time <= end);
    const points = [
      start,
      ...keys.filter((k) => k.time > start && k.time < end).map((k) => k.time),
      end,
    ];
    // Subdivide spherical intervals for the Euler plot. Only actual keys
    // receive diamonds and participate in keyboard navigation.
    const display: number[] = [];
    for (const [i, t] of points.entries()) {
      display.push(t);
      const next = points[i + 1];
      if (
        next === undefined ||
        outgoing(item, t).interpolation?.rotation !== "spherical"
      )
        continue;
      const steps = Math.ceil((128 * (next - t)) / (end - start));
      for (let j = 1; j < steps; j++)
        display.push(t + ((next - t) * j) / steps);
    }
    const samples = display.map((time) => pose(item, time));
    const modes = display.map((time) => outgoing(item, time).interpolation);
    // A jump has no continuous trajectory. Do not draw a fictitious path.
    if (
      !modes.some(
        (mode, i) =>
          i < samples.length - 1 &&
          samples[i].position.some(
            (v, axis) =>
              held(mode?.position, axis) && v !== samples[i + 1].position[axis],
          ),
      )
    )
      clip = positionPath(points.map((time) => pose(item, time).position));
    const heading = ui("div", "track-heading");
    const title = ui(
      "strong",
      "",
      [item.name, range.name].filter(Boolean).join(" · "),
    );
    title.translate = false;
    title.title = title.textContent ?? "";
    const path = action("Motion path", () => {
      pinned = !pinned;
      path.ariaPressed = String(pinned);
      sync();
    });
    path.ariaPressed = String(pinned);
    path.disabled = !clip;
    heading.append(title, path);
    panel.append(heading);
    const x = (time: number) => 1000 * ((time - start) / (end - start));
    const xs = display.map(x);
    function channel(
      key: keyof KeyModes | "visible",
      label: string,
      values: number[][],
      times: number[],
      weightIndex?: number,
    ) {
      const row = ui("div", "track-row");
      const name = ui("span", "", label);
      name.translate = weightIndex === undefined;
      name.title = label;
      const graph = ui("button", "track-plot");
      graph.type = "button";
      graph.ariaLabel = label;
      graph.translate = weightIndex === undefined;
      graph.append(
        plot(
          xs,
          values,
          times.map(x),
          (frame, axis) =>
            key === "visible" || held(modes[frame]?.[key], weightIndex ?? axis),
        ),
      );
      const stops = [...new Set([start, ...times, end])];
      function jump(dir: number) {
        const current = playhead();
        seek(
          dir > 0
            ? (stops.find((t) => t > current) ?? start)
            : ([...stops].reverse().find((t) => t < current) ?? end),
        );
      }
      graph.onkeydown = (event) => {
        if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return;
        event.preventDefault();
        jump(event.key === "ArrowRight" ? 1 : -1);
      };
      graph.onclick = (event) => {
        if (!event.detail) return jump(1);
        const bounds = graph.getBoundingClientRect();
        const at =
          start +
          ((end - start) * (event.clientX - bounds.left)) / bounds.width;
        const nearest = stops.reduce((a, b) =>
          Math.abs(at - a) < Math.abs(at - b) ? a : b,
        );
        seek(
          Math.abs(nearest - at) * bounds.width <= 7 * (end - start)
            ? nearest
            : at,
        );
      };
      row.append(name, graph);
      panel.append(row);
      return row;
    }
    const times = keys.map((key) => key.time);
    const position = channel(
      "position",
      "Position",
      samples.map((p) => p.position),
      times,
    );
    position.onpointerenter = () => {
      hovered = true;
      sync();
    };
    position.onpointerleave = () => {
      hovered = false;
      sync();
    };
    channel(
      "rotation",
      "Rotation (°)",
      samples.map((p) => p.rotation),
      times,
    );
    channel(
      "scale",
      "Scale",
      samples.map((p) => p.scale),
      times,
    );
    const first = item.keyframes[0].appearance;
    if (first?.visible !== undefined)
      channel(
        "visible",
        "Visible",
        samples.map((p) => [Number(p.visible)]),
        times,
      );
    if (first?.color)
      channel(
        "color",
        "Color",
        samples.map((p) => p.sampledAppearance!.rgb!),
        times,
      );
    if (first?.opacity !== undefined)
      channel(
        "opacity",
        "Opacity",
        samples.map((p) => [p.opacity!]),
        times,
      );
    if (item.keyframes.some((k) => k.weights)) {
      const weights = keys.filter((key) => key.weights).map((key) => key.time);
      item.mesh?.morphs?.forEach((m, i) =>
        channel(
          "weights",
          m.name,
          samples.map((p) => [p.sampledWeights?.[i] ?? m.weight]),
          weights,
          i,
        ),
      );
    }
  }
  return { refresh, path: () => (pinned || hovered ? clip : undefined) };
}
