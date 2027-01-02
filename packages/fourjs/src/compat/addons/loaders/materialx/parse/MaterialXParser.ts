import { visitModelXml } from "@fourjs/assets";
import { FourError } from "@fourjs/core";

/** Lightweight DOM-compatible MaterialX XML element tree node. */
export interface MaterialXXmlElement {
  readonly tagName: string;
  readonly nodeName: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly MaterialXXmlElement[];
  readonly textContent: string;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  getElementsByTagName(name: string): MaterialXXmlElement[];
}

/** Parsed MaterialX `<input>` or `<output>` port record. */
export interface MaterialXParsedPort {
  readonly name: string;
  readonly type: string;
  readonly value?: string;
  readonly nodename?: string;
  readonly nodegraph?: string;
  readonly output?: string;
  readonly interfacename?: string;
  readonly colorspace?: string;
  readonly channels?: string;
  readonly attributes: Readonly<Record<string, string>>;
}

/** Parsed MaterialX element node with ports and child nodes. */
export interface MaterialXParsedNode {
  readonly category: string;
  readonly name: string;
  readonly type: string;
  readonly nodedef?: string;
  readonly fileprefix?: string;
  readonly inputs: readonly MaterialXParsedPort[];
  readonly outputs: readonly MaterialXParsedPort[];
  readonly children: readonly MaterialXParsedNode[];
  readonly attributes: Readonly<Record<string, string>>;
}

/** Structured top-level MaterialX document node tree. */
export interface MaterialXNodeTree {
  readonly version: string;
  readonly colorspace: string;
  readonly fileprefix: string;
  readonly nodegraphs: readonly MaterialXParsedNode[];
  readonly materials: readonly MaterialXParsedNode[];
  readonly shaders: readonly MaterialXParsedNode[];
  readonly nodedefs: readonly MaterialXParsedNode[];
  readonly nodes: readonly MaterialXParsedNode[];
}

interface MutableElement {
  tagName: string;
  nodeName: string;
  attributes: Record<string, string>;
  children: MutableElement[];
  textContent: string;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  getElementsByTagName(name: string): MaterialXXmlElement[];
}

function makeElement(
  tagName: string,
  attributes: Record<string, string>,
): MutableElement {
  const el: MutableElement = {
    tagName,
    nodeName: tagName,
    attributes,
    children: [],
    textContent: "",
    getAttribute(name: string): string | null {
      return Object.hasOwn(this.attributes, name)
        ? this.attributes[name]
        : null;
    },
    hasAttribute(name: string): boolean {
      return Object.hasOwn(this.attributes, name);
    },
    getElementsByTagName(name: string): MaterialXXmlElement[] {
      const results: MaterialXXmlElement[] = [];
      const visit = (node: MaterialXXmlElement) => {
        for (const child of node.children) {
          if (child.tagName === name) results.push(child);
          visit(child);
        }
      };
      visit(this);
      return results;
    },
  };
  return el;
}

/** Parses MaterialX XML text using native `@fourjs/assets` bounded XML streaming. */
export function parseMaterialXText(text: string): MaterialXXmlElement {
  const reject = (message: string): never => {
    throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
      context: { loader: "materialx" },
    });
  };
  const stack: MutableElement[] = [];
  let root: MutableElement | undefined;
  visitModelXml(
    text,
    reject,
    (tag) => {
      const el = makeElement(tag.name, tag.attrs);
      if (stack.length === 0) {
        if (tag.name !== "materialx")
          reject("Expected a MaterialX <materialx> root document.");
        root = el;
      } else {
        stack[stack.length - 1].children.push(el);
      }
      stack.push(el);
    },
    () => {
      stack.pop();
    },
    (_tag, value) => {
      const current = stack[stack.length - 1];
      if (current) current.textContent += value;
    },
  );
  if (!root) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Empty MaterialX document.",
      {
        context: { loader: "materialx" },
      },
    );
  }
  return root;
}

function parsePort(el: MaterialXXmlElement): MaterialXParsedPort {
  const a = el.attributes;
  return {
    name: a.name ?? "",
    type: a.type ?? "float",
    ...(a.value !== undefined ? { value: a.value } : {}),
    ...(a.nodename !== undefined ? { nodename: a.nodename } : {}),
    ...(a.nodegraph !== undefined ? { nodegraph: a.nodegraph } : {}),
    ...(a.output !== undefined ? { output: a.output } : {}),
    ...(a.interfacename !== undefined
      ? { interfacename: a.interfacename }
      : {}),
    ...(a.colorspace !== undefined ? { colorspace: a.colorspace } : {}),
    ...(a.channels !== undefined ? { channels: a.channels } : {}),
    attributes: a,
  };
}

function parseElementNode(el: MaterialXXmlElement): MaterialXParsedNode {
  const inputs: MaterialXParsedPort[] = [];
  const outputs: MaterialXParsedPort[] = [];
  const children: MaterialXParsedNode[] = [];
  for (const child of el.children) {
    if (child.tagName === "input") inputs.push(parsePort(child));
    else if (child.tagName === "output") outputs.push(parsePort(child));
    else children.push(parseElementNode(child));
  }
  const a = el.attributes;
  return {
    category: el.tagName,
    name: a.name ?? "",
    type: a.type ?? "",
    ...(a.nodedef !== undefined ? { nodedef: a.nodedef } : {}),
    ...(a.fileprefix !== undefined ? { fileprefix: a.fileprefix } : {}),
    inputs,
    outputs,
    children,
    attributes: a,
  };
}

const SURFACE_SHADER_CATEGORIES = new Set([
  "standard_surface",
  "open_pbr_surface",
  "gltf_pbr",
  "surface_unlit",
  "displacement",
]);

/** Converts a parsed MaterialX XML root (or raw XML text) into a typed node tree. */
export function parseMaterialXNodeTree(
  input: string | MaterialXXmlElement,
): MaterialXNodeTree {
  const root = typeof input === "string" ? parseMaterialXText(input) : input;
  const nodegraphs: MaterialXParsedNode[] = [];
  const materials: MaterialXParsedNode[] = [];
  const shaders: MaterialXParsedNode[] = [];
  const nodedefs: MaterialXParsedNode[] = [];
  const nodes: MaterialXParsedNode[] = [];

  for (const child of root.children) {
    const parsed = parseElementNode(child);
    nodes.push(parsed);
    if (child.tagName === "nodegraph") nodegraphs.push(parsed);
    else if (child.tagName === "surfacematerial") materials.push(parsed);
    else if (child.tagName === "nodedef") nodedefs.push(parsed);
    else if (
      SURFACE_SHADER_CATEGORIES.has(child.tagName) ||
      parsed.type === "surfaceshader" ||
      parsed.type === "displacementshader"
    ) {
      shaders.push(parsed);
    }
  }

  return {
    version: root.getAttribute("version") ?? "1.38",
    colorspace: root.getAttribute("colorspace") ?? "lin_rec709",
    fileprefix: root.getAttribute("fileprefix") ?? "",
    nodegraphs,
    materials,
    shaders,
    nodedefs,
    nodes,
  };
}
