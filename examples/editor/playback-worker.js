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

// Both script spellings resolve to the same allowlisted fourJS constructors.
const THREE = FOUR;
const scene = new FOUR.Scene();
let camera = null;

let aspect;
const autoSized = [];
function preview(item) {
  const lens = item.camera;
  let target;
  if (item.kind === "Perspective Camera") {
    target = new FOUR.PerspectiveCamera(lens.fov, aspect, lens.near, lens.far);
    autoSized.push(target);
  } else if (item.kind === "Orthographic Camera") {
    target = new FOUR.OrthographicCamera(
      lens.left,
      lens.right,
      lens.top,
      lens.bottom,
      lens.near,
      lens.far,
    );
    if (!lens.customFrustum) autoSized.push(target);
  } else {
    target = item.kind === "Group" ? new FOUR.Group() : new FOUR.Object3D();
  }
  if (target.isCamera) {
    target.zoom = lens.zoom;
    target.updateProjectionMatrix();
  }
  target.id = target.uuid = item.id;
  target.name = item.name;
  target.type = item.kind;
  target.visible = item.visible;
  // Only eligible objects have a material. No renderer resources cross the boundary.
  if (item.paint) {
    target.material = {
      color: new FOUR.Color(...item.paint.rgb),
      opacity: item.paint.opacity,
    };
  }
  if (item.light) {
    target.color = new FOUR.Color(...item.light.rgb);
    target.intensity = item.light.intensity;
  }
  target.position.fromArray(item.position);
  target.scale.fromArray(item.scale);
  target.rotation.set(
    ...item.rotation.map((deg) => (deg * Math.PI) / 180),
    "XYZ",
  );
  // Existing editor scripts also use the two scalar helpers on rotation.
  target.rotation.setScalar = function (s) {
    return this.set(s, s, s);
  };
  target.rotation.multiplyScalar = function (s) {
    return this.set(this.x * s, this.y * s, this.z * s);
  };
  return target;
}

const targets = [];
const paints = [];
const lightFlags = [];
const cameraKinds = [];
function dispatch(event) {
  // Listeners can modify their own packet without changing later recipients.
  scene.dispatchEvent({ ...event });
  for (const target of targets) target.dispatchEvent({ ...event });
}

globalThis.onmessage = ({ data }) => {
  if (data.objects) {
    aspect = data.aspect;
    const ids = new Map();
    for (const item of data.objects) {
      const target = preview(item);
      if (target.isCamera && item.id === data.cameraId) camera = target;
      targets.push(target);
      paints.push(!!item.paint);
      lightFlags.push(!!item.light);
      cameraKinds.push(
        item.kind === "Perspective Camera"
          ? 1
          : item.kind === "Orthographic Camera"
            ? 2
            : 0,
      );
      ids.set(item.id, target);
    }
    for (const [i, target] of targets.entries()) {
      (ids.get(data.objects[i].parentId) ?? scene).add(target);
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
    if (aspect !== data.aspect) {
      aspect = data.aspect;
      for (const lens of autoSized) {
        if (lens.isPerspectiveCamera) lens.aspect = aspect;
        else {
          lens.right = lens.top * aspect;
          lens.left = -lens.right;
        }
        lens.updateProjectionMatrix();
      }
    }
    for (const input of data.input) dispatch(input);
    dispatch({ type: "update", time: data.time, delta: data.delta });
  }

  // One fixed row per object. The host validates every value before display.
  const result = new Float64Array(targets.length * 14);
  let i = 0;
  for (const [index, item] of targets.entries()) {
    const rotation =
      item.rotation.order === "XYZ"
        ? item.rotation
        : new FOUR.Euler().setFromQuaternion(item.quaternion, "XYZ");
    for (const v of [item.position, rotation, item.scale]) {
      result[i++] = v.x;
      result[i++] = v.y;
      result[i++] = v.z;
    }
    result[i++] = item.visible ? 1 : 0;
    if (paints[index]) {
      const { color, opacity } = item.material;
      for (const value of [color.r, color.g, color.b, opacity])
        result[i++] = typeof value === "number" ? value : NaN;
    } else if (lightFlags[index]) {
      const { color, intensity } = item;
      for (const value of [color?.r, color?.g, color?.b, intensity])
        result[i++] = typeof value === "number" ? value : NaN;
    } else if (cameraKinds[index]) {
      const fov = cameraKinds[index] === 1 ? item.fov : 0;
      const zoom = item.zoom;
      result[i++] = typeof fov === "number" ? fov : NaN;
      result[i++] = typeof zoom === "number" ? zoom : NaN;
      result[i++] = 0;
      result[i++] = 0;
    } else i += 4;
  }
  send(result);
};

// Object-local script factories are appended here by script-runtime.ts.
