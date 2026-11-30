interface MessageElement {
  textContent: string | null;
  setAttribute(name: string, value: string): void;
  append(...children: (string | this)[]): void;
}

/** Creates a detached, accessible explanation for a failed graphics probe in the supplied document. */
export function createGraphicsAvailabilityMessage<E extends MessageElement>(
  document: { createElement(tag: string): E },
  backend: "webgl2" | "webgpu",
  cause: "browser" | "adapter" = "browser",
): E {
  const element = document.createElement("div");
  element.setAttribute("role", "status");
  const link = document.createElement("a");
  link.textContent = backend === "webgpu" ? "WebGPU" : "WebGL 2";
  link.setAttribute(
    "href",
    backend === "webgpu"
      ? "https://gpuweb.github.io/gpuweb/"
      : "https://www.khronos.org/webgl/wiki/Getting_a_WebGL_Implementation",
  );
  element.append(
    cause === "adapter"
      ? "The graphics adapter could not initialize "
      : "This browser could not initialize ",
    link,
    ".",
  );
  return element;
}
