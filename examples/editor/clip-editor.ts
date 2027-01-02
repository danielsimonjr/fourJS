import { action, notify, ui } from "./controls.js";
import {
  drawClip,
  markerTime,
  reorderClip,
  saveClip,
  splitClip,
} from "./clip-playback.js";
import {
  initialSettings,
  type ClipRange,
  type EditorSettings,
  type Session,
} from "./types.js";

type Edge = "start" | "end";

function times(clip: ClipRange) {
  return (
    [clip.start, clip.end]
      .map((n) => String(Number(n.toFixed(6))))
      .join(" – ") + " s"
  );
}

// Keep pointer handlers on the captured control. Escape, cancellation and
// superseded sessions leave the document and its undo history unchanged.
function drag(
  control: HTMLElement,
  start: (e: PointerEvent) => {
    move: (e: PointerEvent) => void;
    finish: (e?: PointerEvent) => void;
  },
) {
  let pointer: number | undefined;
  let gesture: ReturnType<typeof start> | undefined;
  function finish(e?: PointerEvent) {
    if (!gesture) return;
    const previous = gesture;
    gesture = undefined;
    pointer = undefined;
    previous.finish(e);
  }
  control.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || gesture) return;
    control.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    gesture = start(e);
  };
  control.onpointermove = (e) => {
    if (pointer === e.pointerId) gesture?.move(e);
  };
  control.onpointerup = (e) => {
    if (pointer === e.pointerId) finish(e);
  };
  control.onpointercancel = control.onlostpointercapture = (e) => {
    if (pointer === e.pointerId) finish();
  };
  control.addEventListener("keydown", (e) => {
    if (gesture && e.key === "Escape") {
      e.preventDefault();
      finish();
    }
  });
}

/** Edit named intervals on the absolute timeline without retiming any object keys. */
export function clipEditor(
  session: Session,
  bar: HTMLElement,
  seek: (time: number) => void,
  pause: () => void,
  playhead: () => number,
  showProject: () => void,
  closeTracks: () => void,
) {
  const panel = ui("div");
  panel.id = "clip-editor";
  panel.hidden = true;
  const toggle = action(
    "Animation clips",
    () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) closeTracks();
      else refresh();
    },
    "clips",
  );
  toggle.setAttribute("aria-controls", panel.id);
  bar.append(toggle, panel);
  function refresh() {
    toggle.ariaExpanded = String(!panel.hidden);
    const previous = document.activeElement;
    const focus =
      previous instanceof HTMLElement && panel.contains(previous)
        ? previous.dataset.restore
        : undefined;
    const top = panel.scrollTop;
    panel.replaceChildren();
    if (panel.hidden) return;
    const settings = session.settings ?? initialSettings;
    const { duration, activeClip } = settings;
    const clips = settings.clips ?? [];
    const active = clips.findIndex((c) => c.name === activeClip);
    function commit(label: string, patch: () => Partial<EditorSettings>) {
      try {
        if ((session.settings ?? initialSettings) !== settings) return;
        const next = patch();
        session.configure({ ...settings, ...next }, label);
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
      }
    }
    function select(name?: string) {
      if (name !== activeClip) commit("Clip", () => ({ activeClip: name }));
    }
    function snap(at: number, width: number, alt: boolean) {
      return markerTime(
        settings,
        at,
        alt ? 0 : (duration * 5) / width,
        session.selected?.keyframes,
      );
    }
    const toolbar = ui("div", "clip-commands");
    const split = action(
      "Split at playhead",
      () => {
        pause();
        commit("Split at playhead", () => splitClip(settings, playhead()));
      },
      "split",
      true,
    );
    split.disabled = active < 0 || clips.length >= 64;
    split.dataset.restore = "split";
    const up = action(
      "Move clip up",
      () => commit("Move clip up", () => reorderClip(settings, -1)),
      "up",
    );
    up.disabled = active <= 0;
    up.dataset.restore = "up";
    const down = action(
      "Move clip down",
      () => commit("Move clip down", () => reorderClip(settings, 1)),
      "down",
    );
    down.disabled = active < 0 || active === clips.length - 1;
    down.dataset.restore = "down";
    const edit = action("Edit clip ranges", showProject, "edit");
    toolbar.append(edit, split, up, down);
    panel.append(toolbar);

    function row(clip: ClipRange, index: number) {
      const row = ui("div", "clip-row");
      const label = action(clip.name || "Full timeline", () =>
        select(clip.name || undefined),
      );
      label.id = "clip-name-" + String(index);
      label.className = "clip-name";
      label.translate = !clip.name;
      label.ariaPressed = String(active === index);
      label.dataset.restore = "name" + String(index);
      row.setAttribute("role", "group");
      row.setAttribute("aria-labelledby", label.id);
      row.classList.toggle("current", active === index);
      const text = ui("small", "", times(clip));
      text.translate = false;
      const info = ui("div");
      info.append(label, text);
      const lane = ui("div", "clip-lane");
      row.append(info, lane);
      panel.append(row);
      function display(value: ClipRange) {
        text.textContent = times(value);
        text.title = String(value.start) + " – " + String(value.end) + " s";
        lane.style.setProperty(
          "--from",
          String((100 * value.start) / duration) + "%",
        );
        lane.style.setProperty(
          "--to",
          String((100 * value.end) / duration) + "%",
        );
      }
      display(clip);
      return { display, lane };
    }
    const full = { name: "", start: 0, end: duration };
    const ruler = row(full, -1);
    const draw = action("Drag to create a clip", () => {});
    draw.className = "clip-draw";
    // Keyboard users enter exact times or mark them in the Project fields.
    draw.onclick = (e) => {
      if (!e.detail) showProject();
    };
    const ticks = ui("div", "ticks");
    ticks.ariaHidden = "true";
    for (const key of session.selected?.keyframes ?? []) {
      if (key.time > duration) continue;
      const mark = ui("span");
      mark.style.left = String((100 * key.time) / duration) + "%";
      ticks.append(mark);
    }
    ruler.lane.append(draw, ticks);
    drag(draw, (event) => {
      pause();
      const rect = ruler.lane.getBoundingClientRect();
      const at = (e: PointerEvent) =>
        snap(
          ((e.clientX - rect.left) * duration) / rect.width,
          rect.width,
          e.altKey,
        );
      const start = at(event);
      function span(e: PointerEvent) {
        const end = at(e);
        return {
          ...full,
          start: Math.min(start, end),
          end: Math.max(start, end),
        };
      }
      return {
        move(e) {
          ruler.display(span(e));
        },
        finish(e) {
          ruler.display(full);
          if (!e) return;
          if (Math.abs(e.clientX - event.clientX) < 3) {
            select();
            seek(at(e));
          } else {
            const range = span(e);
            commit("Add clip", () =>
              drawClip(settings, range.start, range.end),
            );
          }
        },
      };
    });
    for (const [index, clip] of clips.entries()) {
      const { display, lane } = row(clip, index);
      const body = action("Seek in clip", () => {});
      body.className = "clip-band";
      body.textContent = "";
      body.onclick = (e) => {
        const rect = lane.getBoundingClientRect();
        const time = e.detail
          ? snap(
              ((e.clientX - rect.left) * duration) / rect.width,
              rect.width,
              e.altKey,
            )
          : (clip.start + clip.end) / 2;
        select(clip.name);
        seek(time);
      };
      lane.append(body);
      function handle(edge: Edge, label: string) {
        const start = edge === "start";
        const marker = ui("div", "clip-mark " + edge);
        marker.tabIndex = 0;
        marker.setAttribute("role", "slider");
        marker.ariaLabel = marker.title = label;
        marker.dataset.restore = edge + String(index);
        marker.ariaValueMin = String(start ? 0 : clip.start);
        marker.ariaValueMax = String(start ? clip.end : duration);
        marker.ariaValueNow = String(clip[edge]);
        function change(time: number) {
          if (time === clip[edge]) return;
          commit("Update clip", () =>
            saveClip(
              { ...settings, activeClip: clip.name },
              { ...clip, [edge]: time },
              true,
            ),
          );
        }
        // A crossed edge contracts to one millisecond. Existing shorter files
        // retain their exact bounds and can always be expanded again.
        function bounded(time: number) {
          if (start && time >= clip.end)
            return Math.max(clip.start, clip.end - 0.001);
          if (!start && time <= clip.start)
            return Math.min(clip.end, clip.start + 0.001);
          return Math.max(0, Math.min(duration, time));
        }
        marker.onkeydown = (e) => {
          const step = e.shiftKey ? 0.1 : 0.001;
          const direction = ["ArrowLeft", "ArrowDown"].includes(e.key)
            ? -1
            : ["ArrowRight", "ArrowUp"].includes(e.key)
              ? 1
              : 0;
          if (!direction && e.key !== "Home" && e.key !== "End") return;
          e.preventDefault();
          const time =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? duration
                : Number((clip[edge] + direction * step).toPrecision(14));
          change(bounded(time));
        };
        drag(marker, (event) => {
          pause();
          const width = lane.getBoundingClientRect().width;
          let time = clip[edge];
          function move(e: PointerEvent) {
            const raw =
              clip[edge] + ((e.clientX - event.clientX) * duration) / width;
            time = bounded(snap(raw, width, e.altKey));
            display({ ...clip, [edge]: time });
            marker.ariaValueNow = String(time);
          }
          return {
            move,
            finish(e) {
              if (e) move(e);
              display(clip);
              marker.ariaValueNow = String(clip[edge]);
              if (e) change(time);
            },
          };
        });
        lane.append(marker);
      }
      handle("start", "Clip start");
      handle("end", "Clip end");
    }
    panel.scrollTop = top;
    if (focus)
      panel
        .querySelector<HTMLElement>('[data-restore="' + focus + '"]')
        ?.focus({ preventScroll: true });
  }
  return {
    refresh,
    close() {
      panel.hidden = true;
      refresh();
    },
  };
}
