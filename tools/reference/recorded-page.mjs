// Reference values recorded from another engine, for pages that run in a
// browser. See tools/reference/README.md for the recording steps.
import { decode, encode } from "./codec.mjs";

const recorder = import.meta.env?.VITE_REFERENCE_RECORDER;

/** Send one value to record-pages.mjs. Synchronous, so any page code can record. */
function post(entry) {
  const request = new XMLHttpRequest();
  request.open("POST", recorder, false);
  request.send(JSON.stringify(entry));
  if (request.status !== 200) throw new Error(request.responseText);
}

/**
 * Open the recording that a page imported. record-pages.mjs passes its address
 * to page builds through Vite. Without it, pages only replay.
 */
export function recordedPage(
  { page, source, values },
  send = recorder ? post : undefined,
) {
  function record(live, entry) {
    const save = (value) => {
      const path = entry.label ? `${entry.name}: ${entry.label}` : entry.name;
      const data = encode(value, path);
      send({ page, ...entry, data });
      return decode(data);
    };
    const value = live();
    return value instanceof Promise ? value.then(save) : save(value);
  }
  function missing(what) {
    return new Error(`No recorded ${what} for ${page} (${source}).`);
  }

  function reference(name, live) {
    if (send && live) return record(live, { name });
    if (!Object.hasOwn(values, name)) throw missing(`reference "${name}"`);
    return decode(values[name]);
  }

  /** Open one group whose labels return their values in recorded order. */
  reference.inOrder = (name) => {
    const counts = new Map();
    let group;
    return (label, live) => {
      const index = counts.get(label) ?? 0;
      counts.set(label, index + 1);
      if (send && live) return record(live, { name, label, index });
      group ??= Object.hasOwn(values, name) ? decode(values[name]) : {};
      if (index >= (group[label]?.length ?? 0))
        throw missing(`"${label}" number ${index + 1} in "${name}"`);
      return group[label][index];
    };
  };
  return reference;
}
