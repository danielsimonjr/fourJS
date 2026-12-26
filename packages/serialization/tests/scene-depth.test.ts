import { FourError } from "@fourjs/core";
import { Group, MAXIMUM_SCENE_DEPTH, Scene, type Node } from "@fourjs/scene";
import { describe, expect, it } from "vitest";

import {
  SCENE_FORMAT_VERSION,
  createDefaultComponentSerializers,
  decodeFourBinaryPackage,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  encodeSceneDocument,
  instantiateScene,
  serializeScene,
  validateSceneDocument,
  type SceneDocument,
  type SceneNodeDocument,
} from "../src/index.js";

const registry = createDefaultComponentSerializers();

/** A document whose single chain is `levels` nodes long, built without validation. */
function chainDocument(levels: number): SceneDocument {
  let node: SceneNodeDocument = { type: "group" };
  for (let i = 1; i < levels; i += 1) {
    node = { type: "group", children: [node] };
  }
  return { formatVersion: SCENE_FORMAT_VERSION, nodes: [node] };
}

function chainText(levels: number): string {
  const open = '{"type":"group","children":[';
  return `{"formatVersion":${String(SCENE_FORMAT_VERSION)},"nodes":[${open.repeat(
    levels - 1,
  )}{"type":"group"}${"]}".repeat(levels - 1)}]}`;
}

function refusal(action: () => unknown): FourError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FourError);
    return error as FourError;
  }
  throw new Error("expected a refusal");
}

function levelsOf(root: Node): number {
  let levels = 0;
  for (let node: Node | undefined = root; node; node = node.children[0]) {
    levels += 1;
  }
  return levels;
}

describe("scene depth in documents (§85, §96)", () => {
  it("round-trips a scene at the limit through text and the binary package", () => {
    const root = new Scene();
    let leaf: Node = root;
    for (let i = 1; i < MAXIMUM_SCENE_DEPTH; i += 1) {
      const child = new Group();
      leaf.add(child);
      leaf = child;
    }
    // A nested payload on the deepest node, where it adds to the node depth.
    let nested: unknown = 0;
    for (let i = 0; i < 100; i += 1) nested = [nested];
    leaf.metadata = { nested };

    const document = serializeScene(root, registry);
    const text = encodeSceneDocument(document);

    expect(
      levelsOf(instantiateScene(decodeSceneDocument(text), registry)),
    ).toBe(MAXIMUM_SCENE_DEPTH);
    const decoded = decodeFourBinaryPackage(
      encodeFourBinaryPackage({ document }),
    );
    expect(encodeSceneDocument(decoded.document)).toBe(text);
  });

  it("refuses text one level deeper than a scene can be", () => {
    const error = refusal(() =>
      decodeSceneDocument(chainText(MAXIMUM_SCENE_DEPTH + 1)),
    );
    expect(error.code).toBe("INVALID_SCENE_GRAPH");
    expect(error.context).toMatchObject({ maximumDepth: MAXIMUM_SCENE_DEPTH });
  });

  // Keep the deep fixture and typed-error assertions on slower CI hosts.
  it("refuses a far deeper chain with a typed error at every entry point", () => {
    // Deep enough that an unbounded recursive walk would exhaust the stack.
    const levels = 200_000;
    expect(refusal(() => decodeSceneDocument(chainText(levels))).code).toBe(
      "UNTRUSTED_INPUT_REJECTED",
    );
    expect(
      refusal(() =>
        decodeSceneDocument(chainText(levels), {
          maximumDepth: Number.POSITIVE_INFINITY,
        }),
      ).code,
    ).toBe("INVALID_SCENE_GRAPH");

    const document = chainDocument(levels);
    expect(refusal(() => validateSceneDocument(document)).code).toBe(
      "INVALID_SCENE_GRAPH",
    );
    // A caller that skipped validation still gets the typed refusal.
    expect(refusal(() => instantiateScene(document, registry)).code).toBe(
      "INVALID_SCENE_GRAPH",
    );
  }, 180_000);
});
