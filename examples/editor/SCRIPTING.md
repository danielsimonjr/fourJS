# Scripting a fourJS object

Select an object, choose **New script**, then use **Save script**. Press **Play** and allow the project scripts when prompted. Saving and opening a scene never runs its code. Canceling the prompt still plays the keyframes.

Try this script to spin the object and toggle the direction each time you press the viewport.

```js
let direction = 1;

function pointerdown() {
  direction *= -1;
}

function update(event) {
  this.rotation.y += (direction * event.delta) / 1000;
}
```

## What a script receives

Each script receives its object’s preview copy as `this`. Its `position`, `rotation` and `scale` have `x`, `y` and `z` components and support `set(x, y, z)`, `setScalar(s)` and `multiplyScalar(s)`. Angles use radians in scripts and degrees in the inspector. Read `this.name` and set `this.visible` to show or hide the object. Scripts on the same object share this copy. Playback adds position and rotation changes to the animated pose and multiplies scale changes into it. Stopping leaves the original project unchanged.

Use `FOUR` for fourJS vectors, matrices, colors, quaternions, Euler angles, common geometric primitives and `MathUtils`. The worker also exposes `Object3D`, `Group`, `Scene`, `PerspectiveCamera` and `OrthographicCamera` through the same namespace. The legacy spelling `THREE` points to that same set of fourJS constructors. The editor does not download a second engine.

The global `camera` is the preview copy of the selected scene camera. It is `null` when using the editor view. The worker copies the scene hierarchy and lens at startup. The camera tracks the viewport aspect ratio unless you choose a custom frustum. Video export uses the output dimensions. Use `this.quaternion`, `this.translateZ()` or `this.lookAt()` to move an object. Creating extra objects, editing the lens or reparenting copies in the worker does not change the project or the rendered hierarchy.

For example, attach this script to a scene camera and choose that camera for playback. The camera turns toward the world origin and moves along its own viewing axis.

```js
const origin = new FOUR.Vector3();

function start() {
  if (this === camera) this.lookAt(origin);
}

function update(event) {
  if (this === camera) this.translateZ(-event.delta / 1000);
}
```

Declare any of these functions in the script.

| Function                                                                               | When it runs                                                                                                                                                                               |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `init()`                                                                               | Once after the preview objects have been created                                                                                                                                           |
| `start()`                                                                              | Once after initialization                                                                                                                                                                  |
| `update(event)`                                                                        | On each processed frame. `event.time` and `event.delta` are in milliseconds.                                                                                                               |
| `keydown(event)`, `keyup(event)`                                                       | For playback keys, with `key`, `code`, modifier flags and `repeat`                                                                                                                         |
| `pointerdown(event)`, `pointermove(event)`, `pointerup(event)`, `pointercancel(event)` | On the viewport, with canvas-relative `x` and `y`, normalized `nx` and `ny` from the top left, `width`, `height`, `clientX`, `clientY`, `button`, `buttons`, `pointerId` and `pointerType` |
| `stop()`                                                                               | When normal playback ends, before the worker is released                                                                                                                                   |

When a timeline loops, `event.time` wraps to the beginning and `event.delta` still includes the full elapsed simulation time since the previous update. The first update has zero delta.

The worker processes one frame at a time. The interactive viewport uses the most recent completed frame. Video export waits for each frame. Input queues hold up to 32 events per frame.

## Connecting objects

Use `scene.getObjectByName("Ball")` to find the first preview object named Ball. The worker creates every object before installing its scripts. Each copy has `parent`, `children`, `name`, `id`, `uuid` and `type`. Use `getObjectById(id)`, `getObjectByProperty(key, value)` or `traverse(callback)` on the scene or a subtree. Only transforms and visibility affect rendering.

Add a Box, then attach this script to a second object. Press Space in the viewport to jump the box up by half a unit. The handler runs with the box as `this`.

```js
const box = scene.getObjectByName("Box");

function jump(event) {
  this.position.y += event.distance;
}

function init() {
  box.addEventListener("jump", jump);
}

function keydown(event) {
  if (event.code === "Space" && !event.repeat) {
    box.dispatchEvent({ type: "jump", distance: 0.5 });
  }
}

function stop() {
  box.removeEventListener("jump", jump);
}
```

Check a registration with `box.hasEventListener("jump", jump)`. Custom events stay on their target. Built-in frame and input events reach the scene and every object. While playing, editor shortcuts are suspended except Escape. Keys entered in text fields stay private. Use `blur()` to release held controls when the window loses focus.

## Interactive examples

In **File**, choose **Load Orbit relay** or **Load Prism garden**. Press **Play** and approve the scripts. Steer with Left and Right, A and D, or a pointer. Tap the court or press Space to launch. Press R to reset the round.

- **Orbit relay** awards two points when the pulse crosses the moving gold gate before a goal. Reach five points before the coral glider.
- **Prism garden** gives you three lives to clear 24 gems. Each gold gem removes both neighbors in its row.

Edit the Glider script to change steering. The Pulse script controls collisions, scoring and restart behavior.

## Trust and limits

Review scripts before allowing playback. The project runs in a dedicated worker created by an isolated, opaque-origin frame. Its content security policy blocks external resources and network requests. Scripts receive copies of object properties and playback events. They have no access to the editor DOM, browser storage or live renderer. Only validated numeric transforms and visibility return to the editor. Script exceptions, invalid transforms and timeouts stop script playback. Abnormal termination may skip the stop callback.

Each object can store eight scripts of up to 65,536 characters each. One preview can run up to 64 scripts totaling 524,288 characters. Browsers must permit a sandboxed frame and a blob worker for script playback.

## Rendering an image or video

Choose **Render → Image…** for a PNG or JPEG, or **Render → Video…** for a silent WebM clip. Choose the editor view or a scene camera, set the shading mode and output size, then press **Render**. The download omits editor overlays. Cancel during rendering to discard the result and return to the editor.

Video uses the selected clip or the full timeline and respects playback speed, direction and looping. Choose a duration in seconds, frame rate from 1 to 60 fps and target bitrate from 2 to 12 Mbps. Frames are sampled at fixed intervals, so a slow render keeps its timing. The last frame rounds the clip up to a whole number of frames. Approve scripts at the prompt to include their animation in the video. Cancel the prompt for keyframes alone.

Video export requires VP8 encoding through WebCodecs over HTTPS or localhost. Dimensions must be even, from 16 to 4,096 pixels per side. The editor limits a single video to 600 seconds, 18,000 frames and 128 MiB of compressed video. Reduce duration or bitrate if the estimate exceeds the limit.
