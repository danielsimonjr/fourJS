import { clipSampler, updateLayers } from "./clip-layers.js";
import { editCurve, removeKey, type CurveEdit } from "./transform-curves.js";
import { action, byId, icon, notify, ui } from "./controls.ts";
import { firstTime, playbackFrame, playbackRange } from "./clip-playback.js";
import {
  editAppearance,
  keyed,
  keyTime,
  pose,
  type AppearanceEdit,
} from "./motion.ts";
import { startScripts, type ScriptPlayback } from "./script-runtime.ts";
import { checkCapacity } from "./project.ts";
import { initialSettings, type Item, type Session } from "./types.ts";

/** Keyframe editor with reversible preview and real-time playback. */
export function timeline(
  session: Session,
  show: (items: Item[], playing: boolean) => void,
  inspect: (item: Item | null) => void,
) {
  const bar = byId("timeline");
  const play = action(
    "Play",
    () => {
      if (running || starting) pause();
      else void start();
    },
    "play",
  );
  const stopButton = action("Stop", stop, "stop");
  const clock = ui("input");
  clock.type = "number";
  clock.step = ".001";
  clock.ariaLabel = "Time in seconds";
  clock.onchange = () => seek(clock.valueAsNumber || 0);
  const rail = ui("div", "rail");
  const scrub = ui("input");
  scrub.type = "range";
  scrub.ariaLabel = "Timeline";
  scrub.oninput = () => seek(scrub.valueAsNumber);
  const ticks = ui("div", "ticks");
  rail.append(scrub, ticks);
  const total = ui("span", "total");
  const key = action("Add keyframe", keyframe, "key");
  const erase = action(
    "Remove keyframe",
    () => {
      const item = session.selected;
      if (!item) return;
      try {
        session.update(removeKey(item, time), "Remove keyframe");
      } catch (error) {
        notify(String(error));
      }
    },
    "trash",
  );
  const prev = action("Previous keyframe", () => jump(-1));
  const next = action("Next keyframe", () => jump(1));
  prev.textContent = "‹";
  next.textContent = "›";
  bar.append(play, stopButton, clock, prev, rail, next, total, key, erase);
  const settings = () => session.settings ?? initialSettings;
  let range = playbackRange(settings());
  let sample = clipSampler(settings(), session.items);
  let first = firstTime(settings());
  let time = first,
    raf = 0;
  let running = false,
    starting = false,
    preview = !!range.name;
  let scripts: ScriptPlayback | undefined;
  let startup: AbortController | undefined;
  // Keep the inspected sample visible, but never bake it into an authored key.
  const mixed = () => preview && !!range.layers?.length && !range.layersMuted;
  const properties = byId<HTMLFieldSetElement>("properties");
  const layerBar = ui("div", "layer-bar");
  function mute(muted: boolean) {
    session.configure(
      { ...settings(), ...updateLayers(settings(), range.layers!, muted) },
      "Toggle clip layers",
    );
  }
  const editBase = action("Edit base clip", () => mute(true), "edit", true);
  const previewLayers = action(
    "Preview layers",
    () => {
      if (range.layersMuted) mute(false);
      else seek(time);
    },
    "layers",
    true,
  );
  layerBar.append(editBase, previewLayers);
  properties.before(layerBar);
  let previousMix: boolean | undefined;
  function clamp(t: number) {
    return Math.max(range.start, Math.min(t, range.end));
  }
  function percent(t: number) {
    return ((t - range.start) / (range.end - range.start)) * 100 + "%";
  }
  function update() {
    time = clamp(time);
    scrub.value = String(time);
    clock.value = time.toFixed(3);
    const frames = session.selected?.keyframes ?? [];
    const readOnly = mixed();
    if (previousMix !== readOnly) {
      properties.disabled = readOnly;
      editBase.hidden = !readOnly;
      previewLayers.hidden = readOnly;
      previousMix = readOnly;
    }
    key.disabled = starting || running || readOnly || !session.selected;
    erase.disabled =
      starting || running || readOnly || !frames.some((k) => k.time === time);
    prev.disabled = !frames.some((k) => k.time >= range.start && k.time < time);
    next.disabled = !frames.some((k) => k.time > time && k.time <= range.end);
    const progress = percent(time);
    scrub.style.setProperty("--percent", progress);
    bar.style.setProperty("--percent", progress);
    bar.style.setProperty(
      "--project-time",
      (time / settings().duration) * 100 + "%",
    );
  }
  function refresh() {
    layerBar.hidden = !range.layers?.length;
    scrub.min = clock.min = String(range.start);
    scrub.max = clock.max = String(range.end);
    // Preserve arbitrary imported boundaries on the slider.
    scrub.step = range.name ? "any" : "0.001";
    total.textContent = Number(range.end.toFixed(3)) + " s";
    total.title = range.name;
    total.translate = false;
    update();
    const frames = session.selected?.keyframes ?? [];
    ticks.replaceChildren(
      ...frames
        .filter((k) => k.time >= range.start && k.time <= range.end)
        .map((k) => {
          const dot = ui("span");
          dot.style.left = percent(k.time);
          return dot;
        }),
    );
  }
  function jump(dir: number) {
    const keys = (session.selected?.keyframes ?? []).filter(
      (k) =>
        k.time >= range.start &&
        k.time <= range.end &&
        (k.time - time) * dir > 0,
    );
    const frame = dir > 0 ? keys[0] : keys.at(-1);
    if (frame) seek(frame.time);
  }
  function poseAt(elapsed = time) {
    const data = session.items.map((it) => sample(it, time));
    const items = scripts?.step(time, data, elapsed) ?? data;
    show(items, running);
    if (!running)
      inspect(items.find((it) => it.id === session.selected?.id) ?? null);
  }
  function seek(t: number) {
    halt();
    // Navigation retains imported key times even when the clock displays milliseconds.
    time = clamp(t);
    preview = true;
    update();
    poseAt();
  }
  function pause() {
    halt();
    if (preview) poseAt();
  }
  function halt() {
    startup?.abort();
    startup = undefined;
    starting = false;
    running = false;
    cancelAnimationFrame(raf);
    scripts?.stop();
    scripts = undefined;
    document.body.classList.remove("playing");
    play.replaceChildren(icon("play"));
    play.ariaLabel = play.title = "Play";
    update();
  }
  function stop() {
    halt();
    time = first;
    preview = false;
    update();
    show([...session.items], false);
    inspect(session.selected);
  }
  let editingTrack = false;
  let previousItems = session.items;
  function changed() {
    halt();
    // Selection and settings edits retain the immutable item list. Keep the
    // playhead pose when inspecting another track at the same time.
    if (session.items !== previousItems) preview = editingTrack;
    previousItems = session.items;
    const next = playbackRange(settings());
    sample = clipSampler(settings(), session.items);
    if (range.layers !== next.layers || range.layersMuted !== next.layersMuted)
      preview = true;
    const entry = firstTime(settings());
    if (
      range.name !== next.name ||
      (next.name && (next.start !== range.start || next.end !== range.end))
    ) {
      time = entry;
      preview = true;
    } else if (first !== entry && (!preview || time === first)) {
      time = entry;
    }
    range = next;
    first = entry;
    refresh();
  }
  async function start() {
    if (running || starting) return;
    starting = true;
    update();
    startup = new AbortController();
    const { signal } = startup;
    try {
      const engine = await startScripts(
        session.items,
        notify,
        settings().cameraId,
        { signal },
      );
      if (signal.aborted) {
        engine.stop();
        return;
      }
      scripts = engine;
      running = true;
      preview = true;
      document.body.classList.add("playing");
      play.replaceChildren(icon("pause"));
      play.ariaLabel = play.title = "Pause";
      const startTime = time;
      const begin = performance.now();
      function tick(now: number) {
        if (!running) return;
        const frame = playbackFrame(
          settings(),
          (now - begin) / 1000,
          startTime,
        );
        if (frame.done) {
          seek(frame.time);
          return;
        }
        time = frame.time;
        update();
        poseAt(frame.elapsed);
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
    } catch (e) {
      if (!signal.aborted) {
        notify(String(e));
        stop();
      }
    } finally {
      if (!signal.aborted) {
        startup = undefined;
        starting = false;
      }
    }
  }
  function keyframe() {
    record();
  }
  function record(edit?: AppearanceEdit | CurveEdit) {
    const current = session.selected;
    if (!current) return;
    if (mixed()) return notify("Choose Edit base clip before changing keys.");
    if (edit && (running || starting)) halt();
    if (running || starting) return;
    const at =
      time === range.start || time === range.end
        ? time
        : clamp(keyTime(current, time));
    try {
      const item = !edit
        ? keyed(preview ? pose(current, at) : current, at, true)
        : "key" in edit
          ? editCurve(current, at, edit)
          : editAppearance(current, at, edit);
      if (item.keyframes!.length > 2000) throw Error("Track limit reached.");
      checkCapacity(session.items.map((it) => (it === current ? item : it)));
      // Keep Remove and Previous/Next aligned when recording a paused frame.
      time = at;
      editingTrack = !!edit;
      session.update(
        item,
        edit && "key" in edit ? "Edit transform curve" : "Set keyframe",
      );
    } catch (e) {
      notify(String(e));
      inspect(preview ? sample(current, time) : current);
    } finally {
      editingTrack = false;
    }
  }
  refresh();
  return {
    // Graph navigation must use the exact key time, independent of the rounded clock.
    playhead: () => time,
    time: () => (preview ? time : undefined),
    changed,
    pause,
    stop,
    play: () => void start(),
    toggle: () => {
      if (running || starting) pause();
      else void start();
    },
    keyframe,
    editTrack: record,
    seek,
    playing: () => running || starting,
    mixed,
    current: (item: Item) => (preview ? sample(item, time) : item),
  };
}
