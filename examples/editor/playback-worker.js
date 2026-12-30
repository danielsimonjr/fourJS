// Trusted prefix for a classic worker created by the opaque playback frame.
// The frame's inherited policy blocks network requests and script imports.
"use strict";
const send = globalThis.postMessage.bind(globalThis);
for (const api of [
  "Worker",
  "SharedWorker",
  "BroadcastChannel",
  "postMessage",
]) {
  Object.defineProperty(globalThis, api, { value: undefined });
}

function vector([x, y, z]) {
  return {
    x,
    y,
    z,
    set(x, y, z) {
      Object.assign(this, { x, y, z });
      return this;
    },
    setScalar(s) {
      return this.set(s, s, s);
    },
    multiplyScalar(s) {
      return this.set(this.x * s, this.y * s, this.z * s);
    },
  };
}

// Event targets and the scene hierarchy exist only in the worker. No renderer,
// user data, file contents or native DOM events cross the isolation boundary.
function objectNode(fields) {
  const listeners = new Map();
  return {
    ...fields,
    parent: null,
    children: [],
    getObjectByProperty(key, value) {
      if (this[key] === value) return this;
      for (const child of this.children) {
        const found = child.getObjectByProperty(key, value);
        if (found) return found;
      }
    },
    getObjectByName(name) {
      return this.getObjectByProperty("name", name);
    },
    getObjectById(id) {
      return this.getObjectByProperty("id", id);
    },
    traverse(visit) {
      visit(this);
      for (const child of this.children) child.traverse(visit);
    },
    addEventListener(type, listener) {
      if (typeof listener !== "function")
        throw TypeError("Expected an event listener.");
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    hasEventListener(type, listener) {
      return listeners.get(type)?.has(listener) ?? false;
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent(event) {
      const handlers = listeners.get(event.type);
      if (!handlers?.size) return;
      const packet = { ...event, target: this };
      for (const fn of [...handlers]) fn.call(this, packet);
    },
  };
}

const scene = objectNode({ name: "", type: "Scene" });
const targets = [];
function dispatch(event) {
  scene.dispatchEvent(event);
  for (const target of targets) target.dispatchEvent(event);
}

globalThis.onmessage = ({ data }) => {
  if (data.objects) {
    const ids = new Map();
    for (const item of data.objects) {
      const target = objectNode({
        name: item.name,
        id: item.id,
        uuid: item.id,
        type: item.kind,
        visible: item.visible,
        position: vector(item.position),
        rotation: vector(item.rotation.map((deg) => (deg * Math.PI) / 180)),
        scale: vector(item.scale),
      });
      targets.push(target);
      ids.set(item.id, target);
    }
    for (const [i, target] of targets.entries()) {
      target.parent = ids.get(data.objects[i].parentId) ?? scene;
      target.parent.children.push(target);
    }
    for (const [i, target] of targets.entries()) {
      for (const create of behaviors[i]) {
        for (const [event, handler] of Object.entries(create.call(target))) {
          if (typeof handler === "function")
            target.addEventListener(event, handler);
        }
      }
    }
    dispatch({ type: "init" });
    dispatch({ type: "start" });
  } else if (data.stop) {
    dispatch({ type: "stop" });
    send(new Float64Array());
    return;
  } else {
    for (const input of data.input) dispatch(input);
    dispatch({ type: "update", time: data.time, delta: data.delta });
  }

  const result = new Float64Array(targets.length * 10);
  let i = 0;
  for (const item of targets) {
    for (const v of [item.position, item.rotation, item.scale]) {
      result[i++] = v.x;
      result[i++] = v.y;
      result[i++] = v.z;
    }
    result[i++] = item.visible ? 1 : 0;
  }
  send(result);
};

// Object-local script factories are appended here by script-runtime.ts.
