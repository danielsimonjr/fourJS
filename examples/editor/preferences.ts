import { SceneEditorSession } from "fourJS/ui/editor";
import { load, sample, save, storageKey, type Project } from "./project.ts";
import {
  initialSettings,
  type Session,
  type Item,
  type EditorSettings,
} from "./types.ts";
import { byId, icon, notify } from "./controls.ts";

const preferences = storageKey + ".";
const historyKey = preferences + "history";
function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
/** Read a local preference with a safe default in storage-disabled browsers. */
export function preference(name: string, fallback = "") {
  return read(preferences + name) ?? fallback;
}
/** Write a UI preference separately from portable scene files. */
export function remember(name: string, value: string) {
  try {
    localStorage.setItem(preferences + name, value);
  } catch {
    notify("Could not save this preference.");
  }
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(storageKey, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("project");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? Error("Could not open storage."));
  });
}
async function largeFile(write?: string): Promise<string> {
  const db = await database();
  try {
    return await new Promise<string>((resolve, reject) => {
      const transaction = db.transaction(
        "project",
        write ? "readwrite" : "readonly",
      );
      const store = transaction.objectStore("project");
      const request = write ? store.put(write, "latest") : store.get("latest");
      transaction.oncomplete = () => resolve(String(request.result));
      transaction.onabort = () =>
        reject(transaction.error ?? Error("Storage transaction failed."));
    });
  } finally {
    db.close();
  }
}

/** Load the last project with an optional bounded undo history, skipping malformed storage. */
export async function openSession() {
  const embedded = location.pathname.endsWith("/edit.html");
  let autosave = !embedded && preference("autosave", "on") !== "off";
  let persistent = !embedded && preference("persistent") === "on";
  let project: Project = sample();
  const saved = autosave ? read(storageKey) : null;
  try {
    if (embedded) {
      const response = await fetch("./scene.json");
      if (!response.ok) throw Error();
      project = load(await response.text());
    } else if (saved)
      project = load(saved === "indexedDB" ? await largeFile() : saved);
  } catch {
    autosave = false;
    notify(
      "Local project unavailable. Open a saved JSON file or start a new scene.",
    );
  }
  const session: Session = new SceneEditorSession<Item, EditorSettings>({
    ...project,
    settings: project.settings ?? initialSettings,
  });
  if (saved && autosave && persistent) {
    try {
      const raw = read(historyKey);
      if (raw) {
        const { states, index } = JSON.parse(raw) as {
          states: { data: string; selected: string | null; label: string }[];
          index: number;
        };
        if (
          !Array.isArray(states) ||
          states.length > 101 ||
          !Number.isInteger(index) ||
          states[index]?.data !== saved
        )
          throw Error("Stale history");
        session.restoreHistory(
          states.map(({ data, selected, label }) => {
            const doc = load(data);
            if (typeof label !== "string" || label.length > 128)
              throw Error("Invalid label");
            return {
              ...doc,
              selected: doc.items.find((it) => it.id === selected) ?? null,
              label,
            };
          }),
          index,
        );
      }
    } catch {
      notify("The scene loaded without its previous undo history.");
    }
  }
  const status = byId("status");
  function forgetHistory() {
    if (embedded) return;
    try {
      localStorage.removeItem(historyKey);
    } catch {
      notify("Could not clear the saved history in this browser.");
    }
  }
  let generation = 0;
  async function persist() {
    const id = ++generation;
    if (!autosave) {
      status.textContent = embedded ? "File only" : "Unsaved";
      status.title = embedded
        ? "Use Save project to keep your changes."
        : "Local autosave is off";
      return;
    }
    status.textContent = "Saving";
    try {
      const text = save(session);
      localStorage.removeItem(historyKey);
      if (text.length > 1_500_000) {
        await largeFile(text);
        if (id !== generation) return;
        localStorage.setItem(storageKey, "indexedDB");
      } else localStorage.setItem(storageKey, text);
      let historySaved = false;
      if (persistent && text.length <= 1_500_000) {
        let total = 0;
        const states = [];
        for (const state of session.history) {
          const data = save(state);
          total += data.length;
          if (total > 1_500_000) break;
          states.push({
            data,
            label: state.label,
            selected: state.selected?.id ?? null,
          });
        }
        if (states.length === session.history.length) {
          try {
            localStorage.setItem(
              historyKey,
              JSON.stringify({ states, index: session.historyIndex }),
            );
            historySaved = true;
          } catch {
            historySaved = false;
          }
        }
      }
      status.replaceChildren(icon("saved", 22), "Saved");
      status.title =
        persistent && !historySaved
          ? "Project saved. History exceeds local storage limits."
          : "Saved in this browser";
    } catch (error) {
      if (id !== generation) return;
      if (error instanceof RangeError) {
        status.textContent = "Unsaved";
        status.title = error.message;
        notify(error.message);
        return;
      }
      status.textContent = "Unsaved";
      status.title = "Browser storage unavailable. Save a project file.";
    }
  }
  return {
    session,
    persist,
    embedded,
    clearHistory() {
      // A saved history can remain even after turning autosave off.
      forgetHistory();
      session.clearHistory();
    },
    get autosave() {
      return autosave;
    },
    get persistent() {
      return persistent;
    },
    setAuto: (enabled: boolean) => {
      if (embedded) return;
      autosave = enabled;
      remember("autosave", enabled ? "on" : "off");
      void persist();
    },
    setPersistent: (enabled: boolean) => {
      if (embedded) return;
      if (!enabled) forgetHistory();
      persistent = enabled;
      remember("persistent", enabled ? "on" : "off");
      void persist();
    },
  };
}
