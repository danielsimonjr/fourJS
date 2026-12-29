import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import { assertManifestTextHasNoDuplicateKeys } from "../src/four-binary-manifest-payload.js";

describe("assertManifestTextHasNoDuplicateKeys", () => {
  it("accepts canonical and non-canonical whitespace around one row", () => {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys('{"a":{"url":"/a"}}'),
    ).not.toThrow();
    expect(() =>
      assertManifestTextHasNoDuplicateKeys('{ "a" : { "url" : "/a" } }'),
    ).not.toThrow();
  });

  it("accepts two distinct top-level keys and escape sequences in keys", () => {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"apple":{"url":"/a"},"zebra":{"url":"/z"}}',
      ),
    ).not.toThrow();
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"tab\\there":{"url":"/t"},"u\\u0041":{"url":"/u"}}',
      ),
    ).not.toThrow();
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"line\\nbreak":{"url":"/a"},"quote\\"x":{"url":"/b"}}',
      ),
    ).not.toThrow();
  });

  it("treats JSON unicode escapes of the same key as a duplicate", () => {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"/1"},"\\u0061":{"url":"/2"}}',
      ),
    ).toThrow(FourError);
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"\\u0061":{"url":"/1"},"a":{"url":"/2"}}',
      ),
    ).toThrow(FourError);
    try {
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"/1"},"\\u0061":{"url":"/2"}}',
      );
    } catch (error) {
      expect((error as FourError).code).toBe("INVALID_SCENE_GRAPH");
      expect((error as FourError).message).toContain('"a"');
    }
  });

  it("does not treat nested object keys as top-level duplicates", () => {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"/1","inner":{"a":{"url":"/nested"}}},"b":{"url":"/2"}}',
      ),
    ).not.toThrow();
  });

  it("does not treat a key that only appears inside a string value as a duplicate", () => {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"{\\"a\\":{\\"url\\":\\"/1\\"}}"},"b":{"url":"/2"}}',
      ),
    ).not.toThrow();
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"{a}"},"brace":{"url":"}a{"}}',
      ),
    ).not.toThrow();
  });

  it("refuses duplicate top-level keys", () => {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"/1"},"a":{"url":"/2"}}',
      ),
    ).toThrow(FourError);
    try {
      assertManifestTextHasNoDuplicateKeys(
        '{"a":{"url":"/1"},"a":{"url":"/2"}}',
      );
    } catch (error) {
      expect(error).toBeInstanceOf(FourError);
      expect((error as FourError).code).toBe("INVALID_SCENE_GRAPH");
      expect((error as FourError).message).toContain("repeats manifest key");
    }
  });

  it("refuses payloads that are not a JSON object", () => {
    for (const text of ["[]", '"text"', "7", "not json"]) {
      expect(() => assertManifestTextHasNoDuplicateKeys(text)).toThrow(
        FourError,
      );
    }
  });

  it("refuses malformed JSON strings and object punctuation", () => {
    const controlKey = `{"a${String.fromCharCode(11)}e":{"url":"/a"}}`;
    for (const text of [
      '{"a"',
      '{"a":}',
      '{"a":{',
      '{"a":1}',
      '{"a":\\u12',
      '{"a":"\\u',
      '{"a":\\x}',
      '{"a"\n{"url":"/a"}}',
      '{"a":{"url":"/a"} "b"',
      '{"a\\q":{"url":"/a"}}',
      controlKey,
    ]) {
      expect(() => assertManifestTextHasNoDuplicateKeys(text)).toThrow(
        FourError,
      );
    }
  });
});

it("matches escaped keys by their decoded text and rejects malformed escapes", () => {
  for (const key of ["\b", "\r", "\f", "\n", "\t", "\\", '"']) {
    const encoded = JSON.stringify(`a${key}b`);
    const hex = key.charCodeAt(0).toString(16).padStart(4, "0");
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(`{${encoded}:{},"a\\u${hex}b":{}}`),
    ).toThrow(/duplicate/i);
  }
  for (const escape of ["\\", "\\u1", "\\u0z00", "\\v", "\r"]) {
    expect(() =>
      assertManifestTextHasNoDuplicateKeys(`{"a${escape}`),
    ).toThrow();
  }
});
