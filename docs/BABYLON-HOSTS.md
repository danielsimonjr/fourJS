# Host integration evidence for [#1767](https://github.com/danielsimonjr/fourJS/issues/1767)

**All three physical checks are unverified.** On 2026-12-19, the maintainer explicitly deferred these checks under [#1756](https://github.com/danielsimonjr/fourJS/issues/1756). The sprint records no hardware passes.

- **WebXR headset.** No headset was available. Session entry, controller events and both exit routes remain unverified.
- **Multitouch.** The test browser reported zero touch points. Physical scale, rotation, release and cancellation remain unverified.
- **Live audio.** No listening trial took place. Direction, distance gain, suspension and teardown on headphones remain unverified.

Two local runs of the [capture page](#capture-page) on [82d4dbb](https://github.com/danielsimonjr/fourJS/commit/82d4dbba44bd3db1330de73b28aad46a2f4e8977) used Edge 159.0.4402.70 on Windows 11 build 26300.
Both runs reported no immersive VR support. Both requests for an immersive session with local-floor tracking returned `NotSupportedError` at `requestSession`.
These results document the unavailable runtime. The Node tests below use simulated inputs.

## Reproduce the automated checks

After installing the locked dependencies and building the workspace, run the following from the repository root.

```sh
node --test tools/reference/babylon/hosts.test.mjs
bun run --filter fourJS test tests/scene-audio.test.ts tests/webxr.test.ts
bun run --filter @fourjs/input test tests/gesture-input.test.ts
```

The [comparison fixture](../tools/reference/babylon/hosts.test.mjs) checks fourJS against values recorded from Babylon.js 9.40.0 internals. No Babylon package is installed. To record them again, review the private audio functions, navigator injection and session manager first.

| Boundary        | Observed behavior and scope                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Listener        | Twelve axis-angle poses compare fourJS world position, forward and up parameters to recorded values from Babylon AudioV2's fallback listener at absolute tolerance 0.000001. Both use right-handed Web Audio with forward −Z and up +Y. Native [pose tests](../packages/fourjs/tests/scene-audio.test.ts) cover inherited scale, degenerate axes and audio clock deadlines.                                                                                                  |
| Distance        | `SpatialAudioPlugin.distanceGain(distance, panner)` estimates gain before directional effects. The fixture checks 504 combinations across linear, inverse and exponential models against recorded results of Babylon's non-panning attenuation function. Babylon's minimum distance corresponds to Web Audio `refDistance`. Maximum distance bounds linear falloff. Avoid applying this gain twice when using a native panner. The test bypasses actual Web Audio rendering. |
| Context         | Babylon WebAudioEngine has interaction and resume retry policies. fourJS leaves resume, suspend and close to the application. Pass the context as the third plugin argument to skip automatic ramps while suspended, interrupted or closed. Offline scheduling remains available before rendering. Explicit `update()` still writes. A failed initial pose write disconnects the plugin-created route.                                                                       |
| Entry and space | Babylon's manager requests an immersive session. fourJS accepts the host's session. Both runs requested `local-floor` explicitly. Babylon additionally requested viewer space and has a viewer-height fallback. fourJS defaults to `local` and rejects a denied explicit space, ending the session.                                                                                                                                                                          |
| Input and exit  | A tracked pointer connects, disconnects and reconnects via input-source events. Both engines cleared controllers on exit. The live test covers fourJS. The [native XR tests](../packages/fourjs/tests/webxr.test.ts) also cover lost tracking, hand joints, failed event registration, a session ending during context setup, cancellation failure and partial layer allocation. No hardware profile downloads occur.                                                        |
| Touch           | The [gesture fixture](../packages/input/tests/gesture-input.test.ts) dispatches synthetic contacts and validates scale, angle, cancellation and teardown. Physical browser event routing remains unverified.                                                                                                                                                                                                                                                                 |

## Capture page

Run these commands from a clean checkout with locked dependencies.

```sh
bun run build
bun tools/host-capture/build.mjs
node tools/host-capture/smoke.mjs
```

The smoke test requires Playwright Chromium. The test uses synthetic contacts and muted browser audio.
The test checks JSON export, gesture values, channel levels and route disposal. The test earns no hardware credit.

Serve only `dist/host-capture/index.html` on a trusted HTTPS origin. The [page source](../tools/host-capture/page.js) uses native browser APIs.
The page stores events in memory. Select **Save JSON** before each reload. Review the notes and trace before sharing.
Record the pass number, hardware and software versions, route and observations in the notes field.
Use one page load per trial. Set the screen orientation before loading the page.

- Select **Enter VR**. Look for a green plane. Exercise the controllers. Use the system exit or **End VR**.
  Wait for the exit record before saving. A second operator can select **End VR** on the host display.
- Use the blue canvas for the touch sequence below. Check the cumulative scale, rotation and update count.
  Select **Detach gestures** and repeat. Pointer records must continue with an unchanged update count.
- Set headphones to low volume. Select **Play audio test**. Wait for the closed state.
  The meters sample the graph before hardware output. Record the audible result separately.
  After disposal, expect position X to remain at −1 and both RMS values to reach zero.

## Owner-run capture protocol

Use the same trusted HTTPS origin and test scene across runs. Build the checked-out revision. Record the full git commit, lockfile revision, fourJS version, UTC timestamp, OS build, device model, firmware or runtime version, browser name and complete build number. Include the host page source and launch instructions with the trace. Use a fresh session per pass and repeat twice. Record unsupported APIs or permission refusals as separate outcomes.

1. **Headset.** Start with the scene and renderer in the [XR browser fixture](../tests/browser/fixtures/webxr-page.ts). Remove the simulated device, GL overrides and synthetic framebuffers. In a user gesture request `navigator.xr.requestSession("immersive-vr", { requiredFeatures: ["local-floor"] })`. Pass the real session, renderer, scene and `referenceSpaceType: "local-floor"` to `startWebXRPresentation`. Log requested and granted features, first tracked view count, controller handedness and profiles, select and squeeze ordering, disconnect and reconnect. Exit once through the headset and once via `end()`. Record final active state, controller count and frame count after one second. Expect inactive state, no retained controllers and no further frame callbacks. Repeat with permission denied and record the rejection stage.
2. **Multitouch.** On a touch screen use a canvas with `touch-action: none`. Route actual pointer events with distinct IDs and normalized canvas coordinates into the gesture fixture's dispatch path. Pass canvas width divided by height to `bindGestures`. Begin two horizontal contacts, double separation and turn counterclockwise a quarter turn. Record pointer IDs, event order, product of incremental scales and sum of rotation radians. Expect approximately 2 and +π/2. Lift one contact, move the other and verify no additional gesture. Repeat with browser cancellation and after detaching. Include screen orientation and pixel ratio.
3. **Audio.** Use headphones at a low level. Adapt the [offline fixture](../tests/browser/fixtures/spatial-audio-page.ts) to a live AudioContext resumed from a click. Play a mono 440 Hz tone through equal-power panning with inverse distance, reference distance 1 and rolloff 1. Alternate left and right at equal range, then center at z = −1 and −4. Record sample rate, output route, channel RMS over equal steady windows and context state transitions. Expect the dominant side to switch and the far/near RMS ratio to approach 0.25. Suspend, move the source, resume and verify current orientation. Dispose the route and close the context, checking silence and no new scheduled writes.

Attach a sanitized trace, expected and observed values, failures, run count and device metadata to #1767. Exclude device serial numbers, raw room geometry and personal recordings. Keep hardware credit open for each missing device class.
