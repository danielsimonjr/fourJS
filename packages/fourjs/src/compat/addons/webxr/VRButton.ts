/** Structural DOM button/link element created by WebXR UI helpers. */
export interface XRButtonElement {
  readonly tagName: string;
  id: string;
  textContent: string;
  href?: string;
  onclick: (() => void) | null;
  readonly style: Record<string, string>;
}

/** Minimal renderer interface required by {@link VRButton}, {@link ARButton}, and {@link XRButton}. */
export interface XRRendererLike {
  readonly xr?: {
    enabled?: boolean;
    setReferenceSpaceType?(type: string): void;
    setSession?(session: unknown): Promise<void> | void;
  };
}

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
    addEventListener?(type: string, cb: () => void): void;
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

function styleBaseButton(el: XRButtonElement, widthPx: number): void {
  el.style.position = "absolute";
  el.style.bottom = "20px";
  el.style.padding = "12px 6px";
  el.style.border = "1px solid #fff";
  el.style.borderRadius = "4px";
  el.style.background = "rgba(0,0,0,0.1)";
  el.style.color = "#fff";
  el.style.font = "normal 13px sans-serif";
  el.style.textAlign = "center";
  el.style.opacity = "0.5";
  el.style.outline = "none";
  el.style.zIndex = "999";
  el.style.left = `calc(50% - ${Math.round(widthPx / 2)}px)`;
  el.style.width = `${widthPx}px`;
}

let sessionGranted = false;

/** WebXR immersive-vr session toggle button helper. */
export class VRButton {
  /** Creates a DOM button that starts/ends an `immersive-vr` WebXR session on {@link renderer}. */
  static createButton(
    renderer: XRRendererLike,
    sessionInit: Record<string, unknown> = {},
  ): XRButtonElement {
    const nav = (globalThis as { navigator?: HostNavigator }).navigator;
    const xr = nav?.xr;

    if (xr && typeof xr.isSessionSupported === "function") {
      const button = makeElement("button");
      button.id = "VRButton";
      styleBaseButton(button, 100);
      button.textContent = "ENTER VR";

      let currentSession: {
        addEventListener?(type: string, cb: () => void): void;
        end?(): Promise<void>;
      } | null = null;

      const onSessionEnded = () => {
        currentSession = null;
        button.textContent = "ENTER VR";
      };

      const onSessionStarted = async (session: {
        addEventListener?(type: string, cb: () => void): void;
        end?(): Promise<void>;
      }) => {
        session.addEventListener?.("end", onSessionEnded);
        await renderer.xr?.setSession?.(session);
        button.textContent = "EXIT VR";
        currentSession = session;
      };

      void xr.isSessionSupported("immersive-vr").then((supported) => {
        if (!supported) {
          button.textContent = "VR NOT SUPPORTED";
          button.onclick = null;
          return;
        }
        button.style.cursor = "pointer";
        button.textContent = "ENTER VR";
        button.onclick = () => {
          if (currentSession === null) {
            const init = {
              optionalFeatures: [
                "local-floor",
                "bounded-floor",
                "layers",
                ...((sessionInit.optionalFeatures as string[] | undefined) ??
                  []),
              ],
              ...sessionInit,
            };
            void xr.requestSession("immersive-vr", init).then(onSessionStarted);
          } else {
            void currentSession.end?.();
          }
        };
        if (sessionGranted) button.onclick();
      });

      return button;
    }

    const message = makeElement("a");
    message.id = "VRButton";
    styleBaseButton(message, 180);
    message.textContent = "WEBXR NOT AVAILABLE";
    message.href = "https://immersiveweb.dev/";
    return message;
  }

  /** Subscribes to `navigator.xr` `sessiongranted` events when WebXR is available. */
  static registerSessionGrantedListener(): void {
    const nav = (globalThis as { navigator?: HostNavigator }).navigator;
    nav?.xr?.addEventListener?.("sessiongranted", () => {
      sessionGranted = true;
    });
  }
}
