import {
  startWebXRPresentation,
  type WebXRPresentationOptions,
  type WebXRSession,
} from "fourJS";
import { Matrix4, Quaternion, Vector3 } from "fourJS/math";
import type { Camera } from "fourJS/scene";

/** Immersive WebXR modes offered by the editor on compatible devices. */
export type XRMode = "immersive-vr" | "immersive-ar";
interface XRSystem {
  isSessionSupported(mode: XRMode): Promise<boolean>;
  requestSession(mode: XRMode): Promise<WebXRSession>;
}
function system() {
  return (globalThis.navigator as (Navigator & { xr?: XRSystem }) | undefined)
    ?.xr;
}

/** A capability probe never initiates an immersive session. */
export async function xrSupported(mode: XRMode) {
  try {
    return (await system()?.isSessionSupported(mode)) ?? false;
  } catch {
    return false;
  }
}

async function offset(session: WebXRSession, camera: Camera) {
  const space = (await session.requestReferenceSpace("local")) as {
    getOffsetReferenceSpace?: (transform: object) => object;
  };
  const { XRRigidTransform } = globalThis as {
    XRRigidTransform?: new (
      position: Vector3,
      rotation: Quaternion,
    ) => { inverse: object };
  };
  if (!space.getOffsetReferenceSpace || !XRRigidTransform) return space;
  const position = new Vector3(),
    rotation = new Quaternion();
  camera
    .getViewWorldMatrix(new Matrix4())
    .decompose(position, rotation, new Vector3());
  // The inverse maps the headset's local origin to the selected scene camera.
  const pose = new XRRigidTransform(position, rotation);
  return space.getOffsetReferenceSpace(pose.inverse);
}

/** Acquire the device from a direct click and hand stereo rendering to fourJS. */
export async function presentXR(
  mode: XRMode,
  camera: Camera,
  options: Pick<WebXRPresentationOptions, "renderer" | "scene" | "onFrame">,
  restore: () => void,
) {
  const xr = system();
  if (!xr) throw Error("This browser does not provide WebXR.");
  const session = await xr.requestSession(mode);
  let ended = false;
  function finish() {
    if (ended) return;
    ended = true;
    session.removeEventListener("end", finish);
    restore();
  }
  session.addEventListener("end", finish);
  let delegated = false;
  try {
    const referenceSpace = await offset(session, camera);
    if (ended) throw Error("The XR session ended before it was ready.");
    delegated = true;
    return await startWebXRPresentation({
      ...options,
      session,
      referenceSpace,
    });
  } catch (error) {
    if (!delegated && !ended) await session.end().catch(() => undefined);
    finish();
    throw error;
  }
}
