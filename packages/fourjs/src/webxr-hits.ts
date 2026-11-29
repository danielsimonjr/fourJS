import { Matrix4 } from "@fourjs/math";
import type {
  WebXRFrame,
  WebXRSession,
  WebXRHitSource,
  WebXRHitResult,
  WebXRHitRayOptions,
  WebXRInputSource,
} from "./webxr-types.js";

/** Persistent casts default to viewer space. A profile requests transient input casts instead. */
export type WebXRHitTestOptions = WebXRHitRayOptions &
  (
    | { readonly space?: object; readonly profile?: never }
    | { readonly profile: string; readonly space?: never }
  );

/** Native reference-space transform of an environmental hit. Transient hits retain their input source. */
export interface WebXREnvironmentHit {
  readonly matrix: Matrix4;
  readonly inputSource: WebXRInputSource | null;
}

/** Results are refreshed each frame in runtime order. Clone a matrix to retain it.
 * Calling cancel releases the underlying native source and clears its results. */
export interface WebXRHitTest {
  readonly results: readonly WebXREnvironmentHit[];
  readonly active: boolean;
  cancel(): void;
}

/** Owns all native hit-test requests and frame-local results for one presentation. */
export function trackWebXRHits(session: WebXRSession, referenceSpace: object) {
  type Entry = { update(frame: WebXRFrame): void; cancel(): void };
  const entries = new Set<Entry>();
  const current = new WeakMap<WebXREnvironmentHit, WebXRHitResult>();
  let active = true;
  let viewer: Promise<object> | undefined;
  function requireActive(): void {
    if (!active) throw new Error("The XR presentation has ended.");
  }
  return {
    find: (hit: WebXREnvironmentHit) => current.get(hit),
    async request(options: WebXRHitTestOptions = {}): Promise<WebXRHitTest> {
      requireActive();
      const { space, profile, ...ray } = options;
      let source: WebXRHitSource;
      if (profile !== undefined) {
        if (!session.requestHitTestSourceForTransientInput)
          throw new Error(
            "This XR session does not provide transient hit testing.",
          );
        source = await session.requestHitTestSourceForTransientInput({
          ...ray,
          profile,
        });
      } else {
        if (!session.requestHitTestSource)
          throw new Error("This XR session does not provide hit testing.");
        const origin =
          space ??
          (await (viewer ??= session
            .requestReferenceSpace("viewer")
            .catch((error) => {
              viewer = undefined;
              throw error;
            })));
        requireActive();
        source = await session.requestHitTestSource({ ...ray, space: origin });
      }
      if (!active) {
        source.cancel();
        requireActive();
      }
      const pool: { matrix: Matrix4; inputSource: WebXRInputSource | null }[] =
        [];
      const results: WebXREnvironmentHit[] = [];
      function append(
        hits: readonly WebXRHitResult[],
        inputSource: WebXRInputSource | null,
      ): void {
        for (const hit of hits) {
          const pose = hit.getPose(referenceSpace);
          if (!pose) continue;
          const record = (pool[results.length] ??= {
            matrix: new Matrix4(),
            inputSource: null,
          });
          record.matrix.fromArray(pose.transform.matrix);
          record.inputSource = inputSource;
          current.set(record, hit);
          results.push(record);
        }
      }
      function clearResults(): void {
        for (const hit of results) current.delete(hit);
        results.length = 0;
      }
      const entry: Entry = {
        update(frame) {
          clearResults();
          if (profile !== undefined) {
            for (const group of frame.getHitTestResultsForTransientInput?.(
              source,
            ) ?? [])
              append(group.results, group.inputSource);
          } else append(frame.getHitTestResults?.(source) ?? [], null);
        },
        cancel() {
          if (!entries.delete(entry)) return;
          clearResults();
          pool.length = 0;
          source.cancel();
        },
      };
      entries.add(entry);
      return {
        results,
        get active() {
          return entries.has(entry);
        },
        cancel: () => entry.cancel(),
      };
    },
    update(frame: WebXRFrame): void {
      for (const entry of entries) entry.update(frame);
    },
    end(): void {
      active = false;
      const errors: unknown[] = [];
      for (const entry of entries) {
        try {
          entry.cancel();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(
          errors,
          "Could not cancel all XR hit-test sources.",
        );
    },
  };
}
