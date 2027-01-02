import {
  createColladaSceneLoader,
  type ColladaScene,
  type ColladaSceneNode,
} from "@fourjs/assets";

/** Minimal XML-like node accepted by {@link getElementsByTagName}. */
export interface ColladaElementLike {
  /** Element tag name. */
  tagName?: string;
  /** Alternative node name property. */
  nodeName?: string;
  /** Child elements to traverse recursively. */
  children?: ArrayLike<ColladaElementLike>;
  /** Optional `childNodes` fallback. */
  childNodes?: ArrayLike<ColladaElementLike>;
}

/** Parsed COLLADA document wrapper returned by {@link ColladaParser.parse}. */
export interface ParsedColladaDocument {
  /** Native `@fourjs/assets` decoded {@link ColladaScene}. */
  scene: ColladaScene;
  /** Index of scene nodes by id. */
  nodes: Record<string, ColladaSceneNode>;
}

/** Strips a leading `#` fragment marker from a COLLADA URI reference. */
export function parseId(value: string): string {
  return value.startsWith("#") ? value.slice(1) : value;
}

/** Splits whitespace-delimited COLLADA text into trimmed non-empty tokens. */
export function parseStrings(text: string): string[] {
  const trimmed = text.trim();
  return trimmed.length === 0 ? [] : trimmed.split(/\s+/);
}

/** Parses whitespace-delimited floating-point numbers from COLLADA text. */
export function parseFloats(text: string): number[] {
  return parseStrings(text).map((token) => Number.parseFloat(token));
}

/** Parses whitespace-delimited base-10 integers from COLLADA text. */
export function parseInts(text: string): number[] {
  return parseStrings(text).map((token) => Number.parseInt(token, 10));
}

type BrowserXmlElement = typeof globalThis extends {
  Element: { prototype: infer XmlElement };
}
  ? XmlElement
  : never;

/** Collects descendant elements matching `name`. */
export function getElementsByTagName(
  xml: BrowserXmlElement,
  name: string,
): BrowserXmlElement[];
export function getElementsByTagName(
  xml: ColladaElementLike,
  name: string,
): ColladaElementLike[];
export function getElementsByTagName(
  xml: ColladaElementLike,
  name: string,
): ColladaElementLike[] {
  const matches: ColladaElementLike[] = [];
  const visit = (node: ColladaElementLike): void => {
    const kids = node.children ?? node.childNodes ?? [];
    for (let index = 0; index < kids.length; index++) {
      const child = kids[index];
      if ((child.tagName ?? child.nodeName) === name) matches.push(child);
      visit(child);
    }
  };
  visit(xml);
  return matches;
}

/** COLLADA XML document parser backed by native `@fourjs/assets` `createColladaSceneLoader`. */
export class ColladaParser {
  #idCounter = 0;
  readonly #nodes = new Map<string, ColladaSceneNode>();

  /** Generates a deterministic unique identifier with an optional prefix. */
  generateId(prefix = "collada"): string {
    return `${prefix}_${++this.#idCounter}`;
  }

  /** Returns whether `id` exists in the most recently parsed COLLADA scene. */
  hasNode(id: string): boolean {
    return this.#nodes.has(parseId(id));
  }

  /** Parses COLLADA `.dae` XML into a native {@link ColladaScene} wrapper. */
  parse(xml: string): ParsedColladaDocument {
    this.#nodes.clear();
    const scene = createColladaSceneLoader().parse(xml);
    const indexNodes = (list: readonly ColladaSceneNode[]): void => {
      for (const node of list) {
        if (node.id) this.#nodes.set(node.id, node);
        indexNodes(node.children);
      }
    };
    indexNodes(scene.nodes);
    return {
      scene,
      nodes: Object.fromEntries(this.#nodes.entries()),
    };
  }
}
