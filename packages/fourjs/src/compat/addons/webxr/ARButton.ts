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

/** WebXR immersive-ar session toggle button helper. */
export class ARButton {
  /** Creates a DOM button that starts/ends an `immersive-ar` WebXR session on {@link renderer}. */
  static createButton(
    renderer: XRRendererLike,
    sessionInit: Record<string, unknown> = {},
  ): XRButtonElement {
    const nav = (globalThis as { navigator?: HostNavigator }).navigator;
    const xr = nav?.xr;

    if (xr && typeof xr.isSessionSupported === "function") {
      const button = makeElement("button");
      button.id = "ARButton";
      button.textContent = "START AR";

      let currentSession: {
        addEventListener?(type: string, cb: () => void): void;
        end?(): Promise<void>;
      } | null = null;

      const onSessionEnded = () => {
        currentSession = null;
        button.textContent = "START AR";
      };

      const onSessionStarted = async (session: {
        addEventListener?(type: string, cb: () => void): void;
        end?(): Promise<void>;
      }) => {
        session.addEventListener?.("end", onSessionEnded);
        renderer.xr?.setReferenceSpaceType?.("local");
        await renderer.xr?.setSession?.(session);
        button.textContent = "STOP AR";
        currentSession = session;
      };

      void xr.isSessionSupported("immersive-ar").then((supported) => {
        if (!supported) {
          button.textContent = "AR NOT SUPPORTED";
          button.onclick = null;
          return;
        }
        button.onclick = () => {
          if (currentSession === null) {
            void xr
              .requestSession("immersive-ar", sessionInit)
              .then(onSessionStarted);
          } else {
            void currentSession.end?.();
          }
        };
      });
      return button;
    }

    const message = makeElement("a");
    message.id = "ARButton";
    message.textContent = "WEBXR NOT AVAILABLE";
    message.href = "https://immersiveweb.dev/";
    return message;
  }
}
