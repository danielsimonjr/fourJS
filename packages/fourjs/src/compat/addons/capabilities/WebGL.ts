interface MessageElement {
  id: string;
  style: Record<string, string>;
  textContent: string | null;
  href?: string;
  appendChild(child: MessageElement): MessageElement;
}

interface CapabilityDocument {
  createElement(tag: string): MessageElement & {
    getContext?(kind: string): { drawingBufferColorSpace?: string } | null;
  };
}

function capabilityDocument(): CapabilityDocument | undefined {
  return (globalThis as { document?: CapabilityDocument }).document;
}

function buildErrorElement(
  id: string,
  name: string,
  link: string,
  hasContext: boolean,
): MessageElement {
  const doc = capabilityDocument();
  if (!doc) {
    throw new Error(
      `${name} capability error elements require a browser document.`,
    );
  }
  const element = doc.createElement("div");
  element.id = id;
  element.style.fontFamily = "monospace";
  element.style.fontSize = "13px";
  element.style.fontWeight = "normal";
  element.style.textAlign = "center";
  element.style.background = "#fff";
  element.style.color = "#000";
  element.style.padding = "1.5em";
  element.style.width = "400px";
  element.style.margin = "5em auto 0";

  const lead = doc.createElement("span");
  lead.textContent = hasContext
    ? "Your graphics card does not seem to support "
    : "Your browser does not seem to support ";
  const anchor = doc.createElement("a");
  anchor.href = link;
  anchor.style.color = "#000";
  anchor.textContent = name;
  const tail = doc.createElement("span");
  tail.textContent = ".";
  element.appendChild(lead);
  element.appendChild(anchor);
  element.appendChild(tail);
  return element;
}

/** Browser WebGL 2 feature and drawing-buffer color-space checks. */
class WebGL {
  static isWebGL2Available(): boolean {
    try {
      const doc = capabilityDocument();
      if (!doc || !("WebGL2RenderingContext" in globalThis)) return false;
      const canvas = doc.createElement("canvas");
      return Boolean(canvas.getContext?.("webgl2"));
    } catch {
      return false;
    }
  }

  static isColorSpaceAvailable(colorSpace: string): boolean {
    try {
      const doc = capabilityDocument();
      if (!doc || !("WebGL2RenderingContext" in globalThis)) return false;
      const canvas = doc.createElement("canvas");
      const ctx = canvas.getContext?.("webgl2");
      if (!ctx) return false;
      ctx.drawingBufferColorSpace = colorSpace;
      return ctx.drawingBufferColorSpace === colorSpace;
    } catch {
      return false;
    }
  }

  static getWebGL2ErrorMessage(): MessageElement {
    return buildErrorElement(
      "webglmessage",
      "WebGL 2",
      "https://khronos.org/webgl/wiki/Getting_a_WebGL_Implementation",
      "WebGL2RenderingContext" in globalThis,
    );
  }
}

// oxlint-disable-next-line import/no-default-export
export default WebGL;
