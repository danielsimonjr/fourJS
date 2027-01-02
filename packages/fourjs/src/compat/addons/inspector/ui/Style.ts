interface StyleDocumentLike {
  head?: {
    appendChild(child: unknown): unknown;
  };
  createElement(tag: string): {
    setAttribute(name: string, value: string): void;
    textContent: string | null;
  };
}

/** Manages one-time stylesheet injection for the Three.js r187 inspector UI. */
export class Style {
  private static initialized = false;

  /** Injects the inspector stylesheet into `document.head` once when running in a browser. */
  static init(): void {
    const doc = (globalThis as { document?: StyleDocumentLike }).document;
    if (!doc?.head || Style.initialized) return;
    Style.initialized = true;
    const style = doc.createElement("style");
    style.setAttribute("data-fourjs-inspector", "true");
    style.textContent = `
      .fourjs-inspector{font-family:monospace;font-size:12px;}
      .inspector-viewer-split:not([hidden]){
        display:grid;
        grid-template-columns:repeat(2,minmax(0,1fr));
        gap:8px;
      }
      .inspector-viewer-split > .inspector-viewer-list,
      .inspector-viewer-split > .inspector-value{grid-column:1 / -1;}
      .inspector-viewer-split > canvas{max-width:100%;}
    `;
    doc.head.appendChild(style);
  }
}
