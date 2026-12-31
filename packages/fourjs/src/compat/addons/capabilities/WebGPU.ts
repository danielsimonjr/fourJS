interface MessageElement {
  id: string;
  style: Record<string, string>;
  textContent: string | null;
  href?: string;
  appendChild(child: MessageElement): MessageElement;
}

interface CapabilityDocument {
  createElement(tag: string): MessageElement;
}

/** Browser WebGPU feature detection and fallback error element. */
class WebGPU {
  static isAvailable(): boolean {
    const nav = (globalThis as { navigator?: { gpu?: unknown } }).navigator;
    return Boolean(nav && "gpu" in nav && nav.gpu);
  }

  static getErrorMessage(): MessageElement {
    const doc = (globalThis as { document?: CapabilityDocument }).document;
    if (!doc) {
      throw new Error(
        "WebGPU capability error elements require a browser document.",
      );
    }
    const element = doc.createElement("div");
    element.id = "webgpumessage";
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
    lead.textContent = "Your browser does not seem to support ";
    const anchor = doc.createElement("a");
    anchor.href = "https://www.w3.org/TR/webgpu/";
    anchor.style.color = "#000";
    anchor.textContent = "WebGPU";
    const tail = doc.createElement("span");
    tail.textContent = ".";
    element.appendChild(lead);
    element.appendChild(anchor);
    element.appendChild(tail);
    return element;
  }
}

// oxlint-disable-next-line import/no-default-export
export default WebGPU;
