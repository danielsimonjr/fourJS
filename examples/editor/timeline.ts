import { action, byId, icon, notify, ui } from "./controls.ts";
import { keyed, keyTime, pose } from "./motion.ts";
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
  clock.min = "0";
  clock.step = ".001";
  clock.ariaLabel = "Time in seconds";
  clock.onchange = () => seek(clock.valueAsNumber || 0);
  const rail = ui("div", "rail");
  const scrub = ui("input");
  scrub.type = "range";
  scrub.min = "0";
  scrub.step = "0.001";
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
      if (item)
        session.update(
          {
            ...item,
            keyframes: item.keyframes?.filter((k) => k.time !== time),
          },
          "Remove keyframe",
        );
    },
    "trash",
  );
  const prev = action("Previous keyframe", () => jump(-1));
  const next = action("Next keyframe", () => jump(1));
  prev.textContent = "‹";
  next.textContent = "›";
  bar.append(play, stopButton, clock, prev, rail, next, total, key, erase);
  let time = 0,
    raf = 0;
  let running = false,
    starting = false,
    preview = false;
  let scripts: ScriptPlayback | undefined;
  let generation = 0;
  const settings = () => session.settings ?? initialSettings;
  function update() {
    const { duration } = settings();
    time = Math.min(time, duration);
    scrub.max = clock.max = String(duration);
    scrub.value = String(time);
    clock.value = time.toFixed(3);
    total.textContent = duration + " s";
    const frames = session.selected?.keyframes ?? [];
    key.disabled = starting || running || !session.selected;
    erase.disabled =
      starting || running || !frames.some((k) => k.time === time);
    prev.disabled = !frames.some((k) => k.time < time);
    next.disabled = !frames.some((k) => k.time > time && k.time <= duration);
    scrub.style.setProperty("--percent", (100 * time) / duration + "%");
  }
  function refresh() {
    update();
    const frames = session.selected?.keyframes ?? [];
    ticks.replaceChildren(
      ...frames
        .filter((k) => k.time <= settings().duration)
        .map((k) => {
          const dot = ui("span");
          dot.style.left = (100 * k.time) / settings().duration + "%";
          return dot;
        }),
    );
  }
  function jump(dir: number) {
    const keys = (session.selected?.keyframes ?? []).filter(
      (k) => k.time <= settings().duration && (k.time - time) * dir > 0,
    );
    const frame = dir > 0 ? keys[0] : keys.at(-1);
    if (frame) seek(frame.time);
  }
  function poseAt(elapsed = time) {
    const data = session.items.map((it) => pose(it, time));
    const items = scripts?.step(time, data, elapsed) ?? data;
    show(items, running);
    if (!running)
      inspect(items.find((it) => it.id === session.selected?.id) ?? null);
  }
  function seek(t: number) {
    halt();
    // Navigation retains imported key times even when the clock displays milliseconds.
    time = Math.max(0, Math.min(t, settings().duration));
    update();
    preview = true;
    poseAt();
  }
  function pause() {
    halt();
    if (preview) poseAt();
  }
  function halt() {
    generation++;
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
    time = 0;
    preview = false;
    update();
    show([...session.items], false);
    inspect(session.selected);
  }
  let previousItems = session.items;
  function changed() {
    halt();
    // Selection and settings edits retain the immutable item list. Keep the
    // playhead pose when inspecting another track at the same time.
    if (session.items !== previousItems) preview = false;
    previousItems = session.items;
    refresh();
  }
  async function start() {
    if (running || starting) return;
    starting = true;
    update();
    const id = ++generation;
    try {
      const engine = await startScripts(session.items, notify);
      if (id !== generation) {
        engine.stop();
        return;
      }
      scripts = engine;
      running = true;
      preview = true;
      document.body.classList.add("playing");
      play.replaceChildren(icon("pause"));
      play.ariaLabel = play.title = "Pause";
      if (time >= settings().duration) time = 0;
      const startTime = time;
      const begin = performance.now();
      function tick(now: number) {
        if (!running) return;
        const { timeScale, duration, loop } = settings();
        const elapsed =
          startTime + (Math.max(0, now - begin) / 1000) * timeScale;
        if (!loop && elapsed >= duration) {
          seek(duration);
          return;
        }
        time = elapsed % duration;
        update();
        poseAt(elapsed);
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
    } catch (e) {
      if (id === generation) {
        notify(String(e));
        stop();
      }
    } finally {
      if (id === generation) starting = false;
    }
  }
  function keyframe() {
    const current = session.selected;
    if (!current || running || starting) return;
    const duration = settings().duration;
    const candidate = keyTime(current, time);
    const at =
      candidate > duration ? Math.floor(duration * 1000) / 1000 : candidate;
    const item = keyed(preview ? pose(current, time) : current, at);
    try {
      if (item.keyframes!.length > 2000) throw Error("Track limit reached.");
      checkCapacity(session.items.map((it) => (it === current ? item : it)));
      // Keep Remove and Previous/Next aligned when recording a paused frame.
      time = at;
      session.update(item, "Set keyframe");
    } catch (e) {
      notify(String(e));
    }
  }
  refresh();
  return {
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
    seek,
    playing: () => running || starting,
    current: (item: Item) => (preview ? pose(item, time) : item),
  };
}
