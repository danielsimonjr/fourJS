import type { XRButtonElement, XRRendererLike } from "./VRButton.js";

interface HostDocument {
  createElement(tag: string): XRButtonElement;
}

interface HostNavigator {
  readonly xr?: {
    isSessionSupported(mode: string): Promise<boolean>;
    requestSession(
      mode: string,
      init?: Record<string, unknown>,
    ): Promise<{
      addEventListener?(type: string, cb: () => void): void;
      end?(): Promise<void>;
    }>;
  };
}

function makeElement(tag: string): XRButtonElement {
  const hostDoc = (globalThis as { document?: HostDocument }).document;
  if (hostDoc && typeof hostDoc.createElement === "function") {
    return hostDoc.createElement(tag);
  }
  return {
    tagName: tag.toUpperCase(),
    id: "",
    textContent: "",
    onclick: null,
    style: Object.create(null) as Record<string, string>,
  };
}

/** Unified WebXR session toggle button choosing `immersive-ar` or `immersive-vr`. */
export class XRButton {
  /** Creates a DOM button that starts/ends the best supported immersive WebXR session. */
  static createButton(
    renderer: XRRendererLike,
    sessionInit: Record<string, unknown> = {},
  ): XRButtonElement {
    const nav = (globalThis as { navigator?: HostNavigator }).navigator;
    const xr = nav?.xr;

    if (xr && typeof xr.isSessionSupported === "function") {
      const button = makeElement("button");
      button.id = "XRButton";
      button.textContent = "START XR";

      let currentSession: {
        addEventListener?(type: string, cb: () => void): void;
        end?(): Promise<void>;
      } | null = null;

      const onSessionEnded = () => {
        currentSession = null;
        button.textContent = "START XR";
      };

      const onSessionStarted = async (session: {
        addEventListener?(type: string, cb: () => void): void;
        end?(): Promise<void>;
      }) => {
        session.addEventListener?.("end", onSessionEnded);
        await renderer.xr?.setSession?.(session);
        button.textContent = "STOP XR";
        currentSession = session;
      };

      void Promise.all([
        xr.isSessionSupported("immersive-ar"),
        xr.isSessionSupported("immersive-vr"),
      ]).then(([ar, vr]) => {
        const mode = ar ? "immersive-ar" : vr ? "immersive-vr" : null;
        if (!mode) {
          button.textContent = "XR NOT SUPPORTED";
          button.onclick = null;
          return;
        }
        button.textContent = mode === "immersive-ar" ? "START AR" : "START VR";
        button.onclick = () => {
          if (currentSession === null) {
            void xr.requestSession(mode, sessionInit).then(onSessionStarted);
          } else {
            void currentSession.end?.();
          }
        };
      });
      return button;
    }

    const message = makeElement("a");
    message.id = "XRButton";
    message.textContent = "WEBXR NOT AVAILABLE";
    message.href = "https://immersiveweb.dev/";
    return message;
  }
}
