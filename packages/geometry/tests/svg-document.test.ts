/**
 * Unit tests for §50's SVG document tier (`R-26`).
 *
 * The tokenizer is the contract: a tiny document with `viewBox`, a `rect`,
 * a `path`, and a grouped transform must come back as paths; `<!DOCTYPE`
 * must be refused. Everything else is coverage of the elements and
 * presentation attributes the owner listed.
 */

import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_MAXIMUM_SVG_DOCUMENT_LENGTH,
  formatSvgPathData,
  svgGradientPaint,
  parseSvgDocument,
} from "../src/index.js";

describe("parseSvgDocument — the required document", () => {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">
      <rect x="10" y="10" width="20" height="10" fill="#abc" />
      <path d="M 0 0 L 8 0 L 8 8 Z" fill-rule="evenodd"/>
      <g transform="translate(50, 20)">
        <rect x="0" y="0" width="4" height="4" stroke="red"/>
      </g>
    </svg>
  `;

  it("reads viewBox, rect, path, and a group transform", () => {
    const doc = parseSvgDocument(svg);
    expect(doc.viewBox).toEqual({ minX: 0, minY: 0, width: 100, height: 50 });
    expect(doc.paths).toHaveLength(3);

    const [box, path, grouped] = doc.paths;
    expect(box.fill).toBe("#abc");
    expect(box.path.commands[0]).toEqual({ kind: "move", x: 10, y: 10 });
    expect(box.path.commands[1]).toEqual({ kind: "line", x: 30, y: 10 });
    expect(box.path.commands[2]).toEqual({ kind: "line", x: 30, y: 20 });
    expect(box.path.commands[3]).toEqual({ kind: "line", x: 10, y: 20 });
    expect(box.path.commands[4]).toEqual({ kind: "close" });

    expect(path.path.fillRule).toBe("even-odd");
    expect(formatSvgPathData(path.path)).toBe("M 0 0 L 8 0 L 8 8 Z");

    expect(grouped.stroke).toBe("red");
    expect(grouped.path.commands[0]).toEqual({ kind: "move", x: 50, y: 20 });
    expect(grouped.path.commands[1]).toEqual({ kind: "line", x: 54, y: 20 });
  });

  it("transcribes Y, leaving the viewBox flip to the caller", () => {
    const doc = parseSvgDocument(svg);
    expect(doc.paths[0].path.commands[0]).toMatchObject({ y: 10 });
    expect(doc.viewBox?.height).toBe(50);
  });
});

describe("parseSvgDocument — §96 refusals", () => {
  it("refuses <!DOCTYPE", () => {
    expect(() =>
      parseSvgDocument(
        `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://x"><svg/>`,
      ),
    ).toThrow(FourError);
    try {
      parseSvgDocument("<!doctype html><svg></svg>");
    } catch (error) {
      expect(error).toBeInstanceOf(FourError);
      expect((error as FourError).code).toBe("UNTRUSTED_INPUT_REJECTED");
    }
  });

  it("refuses <!ENTITY and other markup declarations", () => {
    expect(() =>
      parseSvgDocument(`<!ENTITY x SYSTEM "file:///etc/passwd"><svg/>`),
    ).toThrow(/entity/i);
    expect(() => parseSvgDocument(`<![CDATA[x]]><svg/>`)).toThrow(
      /markup declarations/,
    );
  });

  it("refuses unknown entity references in attributes", () => {
    expect(() =>
      parseSvgDocument(`<svg><rect width="&ext;" height="1"/></svg>`),
    ).toThrow(/entity/i);
  });

  it("refuses a document over the size limit", () => {
    expect(() =>
      parseSvgDocument("<svg></svg>", { maximumTextLength: 4 }),
    ).toThrow(FourError);
    expect(Number.isFinite(DEFAULT_MAXIMUM_SVG_DOCUMENT_LENGTH)).toBe(true);
  });

  it("refuses a non-string and a non-positive limit", () => {
    expect(() => parseSvgDocument(null as unknown as string)).toThrow(
      /must be a string/,
    );
    expect(() => parseSvgDocument("<svg/>", { maximumTextLength: 0 })).toThrow(
      RangeError,
    );
  });
});

describe("parseSvgDocument — elements and presentation", () => {
  it("reads circle, ellipse, line, polyline, and polygon", () => {
    const doc = parseSvgDocument(`
      <svg>
        <circle cx="2" cy="3" r="4"/>
        <ellipse cx="0" cy="0" rx="5" ry="2"/>
        <line x1="0" y1="0" x2="1" y2="1"/>
        <polyline points="0,0 1,0 1,1"/>
        <polygon points="0 0 2 0 1 1"/>
      </svg>
    `);
    expect(doc.paths).toHaveLength(5);
    expect(doc.paths[0].path.commands.some((c) => c.kind === "arc")).toBe(true);
    expect(doc.paths[2].path.commands).toEqual([
      { kind: "move", x: 0, y: 0 },
      { kind: "line", x: 1, y: 1 },
    ]);
    expect(doc.paths[3].path.commands.map((c) => c.kind)).toEqual([
      "move",
      "line",
      "line",
    ]);
    expect(doc.paths[4].path.commands.at(-1)?.kind).toBe("close");
  });

  it("applies translate, rotate, scale, and matrix", () => {
    const translated = parseSvgDocument(
      `<svg><rect x="0" y="0" width="1" height="1" transform="translate(10 5)"/></svg>`,
    );
    expect(translated.paths[0].path.commands[0]).toEqual({
      kind: "move",
      x: 10,
      y: 5,
    });

    const scaled = parseSvgDocument(
      `<svg><rect x="1" y="1" width="1" height="1" transform="scale(2)"/></svg>`,
    );
    expect(scaled.paths[0].path.commands[0]).toEqual({
      kind: "move",
      x: 2,
      y: 2,
    });

    const matrix = parseSvgDocument(
      `<svg><rect x="0" y="0" width="1" height="1" transform="matrix(1 0 0 1 3 4)"/></svg>`,
    );
    expect(matrix.paths[0].path.commands[0]).toEqual({
      kind: "move",
      x: 3,
      y: 4,
    });

    const rotated = parseSvgDocument(
      `<svg><g transform="rotate(90)"><line x1="1" y1="0" x2="1" y2="0"/></g></svg>`,
    );
    const move = rotated.paths[0].path.commands[0];
    expect(move.kind).toBe("move");
    if (move.kind === "move") {
      expect(move.x).toBeCloseTo(0, 9);
      expect(move.y).toBeCloseTo(1, 9);
    }
  });

  it("rotates about a centre and inherits fill / stroke / fill-rule", () => {
    const doc = parseSvgDocument(`
      <svg fill="black" stroke="none" fill-rule="evenodd">
        <g fill="blue" transform="rotate(0 2 2)">
          <rect x="2" y="2" width="1" height="1" stroke="green"/>
        </g>
      </svg>
    `);
    expect(doc.paths[0].fill).toBe("blue");
    expect(doc.paths[0].stroke).toBe("green");
    expect(doc.paths[0].path.fillRule).toBe("even-odd");
  });

  it("skips defs, comments, xml declarations, and display:none", () => {
    const doc = parseSvgDocument(`
      <?xml version="1.0"?>
      <svg>
        <!-- a comment -->
        <defs><rect x="0" y="0" width="9" height="9"/></defs>
        <title>ignored</title>
        <rect x="1" y="1" width="1" height="1" display="none"/>
        <rect x="2" y="2" width="1" height="1"/>
      </svg>
    `);
    expect(doc.paths).toHaveLength(1);
    expect(doc.paths[0].path.commands[0]).toMatchObject({ x: 2, y: 2 });
  });

  it("walks unknown wrappers and namespaced names", () => {
    const doc = parseSvgDocument(
      `<svg><foo><svg:rect x="1" y="2" width="3" height="4"/></foo></svg>`,
    );
    expect(doc.paths).toHaveLength(1);
    expect(doc.paths[0].path.commands[0]).toEqual({
      kind: "move",
      x: 1,
      y: 2,
    });
  });

  it("decodes predefined and numeric entities in attributes", () => {
    const doc = parseSvgDocument(
      `<svg><rect x="0" y="0" width="1" height="1" fill="&quot;pink&quot;"/></svg>`,
    );
    expect(doc.paths[0].fill).toBe('"pink"');
    const numbered = parseSvgDocument(
      `<svg><rect x="0" y="0" width="1" height="1" fill="&#35;fff"/></svg>`,
    );
    expect(numbered.paths[0].fill).toBe("#fff");
  });

  it("skips zero-size shapes and empty path data", () => {
    const doc = parseSvgDocument(`
      <svg>
        <rect x="0" y="0" width="0" height="1"/>
        <circle r="0"/>
        <ellipse rx="1" ry="0"/>
        <path d=""/>
        <polygon points=""/>
        <rect x="0" y="0" width="1" height="1"/>
      </svg>
    `);
    expect(doc.paths).toHaveLength(1);
  });

  it("parses viewBox with commas and a missing viewBox as undefined", () => {
    expect(
      parseSvgDocument(`<svg viewBox="1,2,3,4"><line/></svg>`).viewBox,
    ).toEqual({ minX: 1, minY: 2, width: 3, height: 4 });
    expect(parseSvgDocument(`<svg></svg>`).viewBox).toBeUndefined();
  });

  it("flattens a circle under a non-similarity scale rather than refusing", () => {
    const doc = parseSvgDocument(
      `<svg><circle cx="0" cy="0" r="1" transform="scale(2 1)"/></svg>`,
    );
    expect(doc.paths).toHaveLength(1);
    expect(doc.paths[0].path.commands.some((c) => c.kind === "line")).toBe(
      true,
    );
  });
});

describe("parseSvgDocument — syntax refusals", () => {
  it("refuses an unterminated comment and start tag", () => {
    expect(() => parseSvgDocument("<svg><!-- oops")).toThrow(
      /unterminated comment/,
    );
    expect(() => parseSvgDocument("<svg><rect")).toThrow(
      /unterminated start tag/,
    );
  });

  it("refuses unquoted attributes and unknown transforms", () => {
    expect(() => parseSvgDocument(`<svg><rect x=1 /></svg>`)).toThrow(/quoted/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="perspective(10)" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/unsupported transform/);
  });

  it("refuses a bad viewBox and negative rect size", () => {
    expect(() => parseSvgDocument(`<svg viewBox="1 2"><rect/></svg>`)).toThrow(
      /viewBox/,
    );
    expect(() =>
      parseSvgDocument(`<svg><rect width="-1" height="1"/></svg>`),
    ).toThrow(/non-negative/);
  });

  it("refuses transform arity errors, exponents without digits, and bad numbers", () => {
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="translate()" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/translate/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="scale()" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/scale/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="rotate(1 2)" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/rotate/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="matrix(1 2 3)" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/matrix/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="translate(1e)" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/exponent/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect transform="translate(.)" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/transform number/);
  });

  it("refuses missing '=', '<' in values, and unterminated quotes / PI", () => {
    expect(() => parseSvgDocument(`<svg><rect x /></svg>`)).toThrow(
      /missing a value/,
    );
    expect(() => parseSvgDocument(`<svg><rect x="1<2"/></svg>`)).toThrow(
      /not allowed/,
    );
    expect(() => parseSvgDocument(`<svg><rect x="1`)).toThrow(
      /unterminated attribute/,
    );
    expect(() => parseSvgDocument(`<?xml version="1.0"`)).toThrow(
      /processing instruction/,
    );
    expect(() => parseSvgDocument(`<svg></svg extra>`)).toThrow(/expected '>'/);
  });

  it("refuses negative radii, odd point lists, and bad character references", () => {
    expect(() => parseSvgDocument(`<svg><circle r="-1"/></svg>`)).toThrow(
      /non-negative/,
    );
    expect(() =>
      parseSvgDocument(`<svg><ellipse rx="-1" ry="1"/></svg>`),
    ).toThrow(/non-negative/);
    expect(() =>
      parseSvgDocument(`<svg><polygon points="0 0 1"/></svg>`),
    ).toThrow(/pairs/);
    expect(() =>
      parseSvgDocument(`<svg><rect fill="&#;" width="1" height="1"/></svg>`),
    ).toThrow(/character reference/);
    expect(() =>
      parseSvgDocument(
        `<svg><rect fill="&#x110000;" width="1" height="1"/></svg>`,
      ),
    ).toThrow(/invalid numeric/);
  });
});

describe("parseSvgDocument — more transform and entity coverage", () => {
  it("accepts translate(tx), scale(sx sy), rotate about a centre, and exponents", () => {
    const one = parseSvgDocument(
      `<svg><rect x="0" y="0" width="1" height="1" transform="translate(5)"/></svg>`,
    );
    expect(one.paths[0].path.commands[0]).toEqual({ kind: "move", x: 5, y: 0 });

    const two = parseSvgDocument(
      `<svg><rect x="1" y="1" width="1" height="1" transform="scale(2, 3)"/></svg>`,
    );
    expect(two.paths[0].path.commands[0]).toEqual({ kind: "move", x: 2, y: 3 });

    const about = parseSvgDocument(
      `<svg><rect x="2" y="1" width="0" height="0" transform="rotate(180 2 1)"/><rect x="3" y="1" width="1" height="1" transform="rotate(180 3 1)"/></svg>`,
    );
    expect(about.paths).toHaveLength(1);
    const move = about.paths[0].path.commands[0];
    expect(move.kind).toBe("move");
    if (move.kind === "move") {
      expect(move.x).toBeCloseTo(3, 9);
      expect(move.y).toBeCloseTo(1, 9);
    }

    const exp = parseSvgDocument(
      `<svg><rect x="0" y="0" width="1" height="1" transform="translate(1e1 -2E0)"/></svg>`,
    );
    expect(exp.paths[0].path.commands[0]).toEqual({
      kind: "move",
      x: 10,
      y: -2,
    });
  });

  it("decodes amp/lt/gt/apos and hex numeric entities", () => {
    const doc = parseSvgDocument(
      `<svg><rect width="1" height="1" fill="&amp;&lt;&gt;&apos;&#x23;"/></svg>`,
    );
    expect(doc.paths[0].fill).toBe("&<>'#");
  });

  it("honours fill-rule spellings and an empty transform list", () => {
    const even = parseSvgDocument(
      `<svg><path d="M0 0 L1 0 L0 1 Z" fill-rule="even-odd" transform="  "/></svg>`,
    );
    expect(even.paths[0].path.fillRule).toBe("even-odd");
    const non = parseSvgDocument(
      `<svg><path d="M0 0 L1 0 L0 1 Z" fill-rule="non-zero"/></svg>`,
    );
    expect(non.paths[0].path.fillRule).toBe("nonzero");
  });

  it("accepts a self-closing svg and an infinite size opt-out", () => {
    const doc = parseSvgDocument(`<svg viewBox="0 0 1 1"/>`, {
      maximumTextLength: Number.POSITIVE_INFINITY,
    });
    expect(doc.paths).toHaveLength(0);
    expect(doc.viewBox).toEqual({ minX: 0, minY: 0, width: 1, height: 1 });
  });
});

it("inherits and overrides geometric stroke presentation before scaling each element once", () => {
  const svg =
    '<svg stroke="red" stroke-width="2px" stroke-linecap="round" stroke-linejoin="miter-clip" stroke-miterlimit="2"><g transform="scale(4,1)"><line x2="8"/><g transform="scale(-2,2)" stroke-width=".2in"><line x2="4" stroke-linecap="square" stroke-linejoin="bevel" stroke-miterlimit="6"/></g></g><line x2="8" stroke-width="0"/><line x2="9" stroke-width="invalid" stroke-linejoin="inherit"/></svg>';
  const styles = parseSvgDocument(svg).paths.map((p) => p.strokeStyle);
  expect(styles).toEqual([
    { width: 4, lineCap: "round", lineJoin: "miter-clip", miterLimit: 2 },
    { width: 72, lineCap: "square", lineJoin: "bevel", miterLimit: 6 },
    { width: 0, lineCap: "round", lineJoin: "miter-clip", miterLimit: 2 },
    { width: 2, lineCap: "round", lineJoin: "miter-clip", miterLimit: 2 },
  ]);
});

it("cascades inline presentation declarations ahead of XML attributes, with local priorities and nested paint references", () => {
  const doc = parseSvgDocument(
    `<svg fill="red" stroke="black"><g style="fill:url('paint;stroke:red'); STROKE-WIDTH: 5px; fill-rule:evenodd"><path fill="green" stroke-width="1" d="M0 0L4 0L4 4Z" style="bad; fill:blue !important; fill:yellow; stroke-width:2; stroke-width:3px; stroke-linecap:/* gap */round; d: M9 9"/><path d="M1 1L2 2"/><g display="none" style="display:inline"><line x2="5"/></g><g style="display:none"><line x2="8"/></g></g></svg>`,
  );
  expect(doc.paths).toHaveLength(3);
  const [own, child] = doc.paths;
  expect(own.fill).toBe("blue");
  expect(own.path.fillRule).toBe("even-odd");
  expect(own.strokeStyle).toMatchObject({ width: 3, lineCap: "round" });
  expect(own.path.commands[0]).toMatchObject({ x: 0, y: 0 });
  expect(child.fill).toBe("url('paint;stroke:red')");
  expect(child.stroke).toBe("black");
  expect(child.strokeStyle.width).toBe(5);
});
it("keeps escaped delimiters and ignores incomplete function or string values", () => {
  const paths = parseSvgDocument(
    `<svg stroke="red"><path style="fill:url(a\\;b);stroke:;stroke:nope('broken" d="M0 0L1 1"/><path style="fill:blue;/* unterminated" d="M0 0L1 1"/></svg>`,
  ).paths;
  expect(paths[0].fill).toBe("url(a\\;b)");
  expect(paths[0].stroke).toBe("red");
  expect(paths[1].fill).toBe("blue");
});

it("resolves class lists then IDs and inline styles using preceding style elements", () => {
  const svg = `<svg fill="black"><line class="a"/><defs><defs><style>
    /* doc */ .a,.other{fill:red;stroke:green}.b{fill:blue}
    @media screen{.a{fill:orange}} .a.b{stroke:black}
    #obj{fill:purple}.a{stroke-linecap:round}
  </style></defs><g><style>.a{fill:gray}</style></g></defs>
  <line class="b a"/><line class="a b"/><g class="other"><line/></g>
  <line id="obj" class="b"/><line id="obj" style="fill:pink"/>
  <style>.a{fill:yellow}</style><line class="a"/></svg>`;
  const paths = parseSvgDocument(svg).paths;
  expect(paths.map((p) => p.fill)).toEqual([
    "black",
    "red",
    "blue",
    "red",
    "purple",
    "pink",
    "yellow",
  ]);
  expect(paths[1].stroke).toBe("green");
  expect(paths[1].strokeStyle.lineCap).toBe("round");
});

it("isolates strings, comments, and unsupported at-rules in stylesheet text", () => {
  const svg = `<svg><defs/><style/><style>
    @charset "utf-8"; .a{fill:url("x}y");stroke:url('q\\;z')}
    /* unfinished </style><line class="a"/></svg>`;
  const [path] = parseSvgDocument(svg).paths;
  expect(path.fill).toBe('url("x}y")');
  expect(path.stroke).toBe("url('q\\;z')");
});

it("resolves forward gradient references and preserves independently authored stops", () => {
  const svg = `<svg><rect width="5" height="4" fill="url(#a)"/><defs>
 <radialGradient id="a" href="#b" cx="25%" spreadMethod="repeat"/>
 <linearGradient id="b" gradientTransform="translate(3 4)" gradientUnits="userSpaceOnUse" x1="-1in" x2="2cm">
 <stop offset="1" style="stop-color:red;stop-opacity:.4"/><stop offset="-.5" stop-color="green" style="stop-color:pink"/></linearGradient>
 <linearGradient id="c" href="#b"><stop/></linearGradient><radialGradient id="default"/>
 <linearGradient id="cycle" href="#other"/><linearGradient id="other" href="#cycle"/>
 <linearGradient href="external.svg#x"/><linearGradient id="missing" href="#nope"/>
 </defs></svg>`;
  const doc = parseSvgDocument(svg);
  const a = svgGradientPaint(doc.gradients, doc.paths[0].fill);
  expect(a).toMatchObject({
    type: "radialGradient",
    cx: 0.25,
    fx: 0.25,
    cy: 0,
    fy: 0,
    r: 0,
    spreadMethod: "repeat",
    gradientUnits: "userSpaceOnUse",
    stops: [
      { offset: 0, color: "green", opacity: 1 },
      { offset: 1, color: "red", opacity: 0.4 },
    ],
  });
  expect(a?.gradientTransform?.elements[6]).toBe(3);
  expect(doc.gradients.get("b")).toMatchObject({
    type: "linearGradient",
    x1: -90,
    x2: 180 / 2.54,
  });
  expect(doc.gradients.get("c")?.stops).toEqual([
    { offset: 0, color: "#000", opacity: 1 },
  ]);
  expect(doc.gradients.get("default")).toMatchObject({
    cx: 0.5,
    cy: 0.5,
    fx: 0.5,
    fy: 0.5,
    r: 0.5,
  });
  expect(doc.gradients.get("cycle")?.stops).toEqual([]);
  expect(svgGradientPaint(doc.gradients, "url( '#c' )")).toBe(
    doc.gradients.get("c"),
  );
  expect(svgGradientPaint(doc.gradients, "red")).toBeUndefined();
  expect(svgGradientPaint(doc.gradients, undefined)).toBeUndefined();
});

it("expands forward use references with independent paint, nested uses and symbols", () => {
  const xml = `<?xml version="1.0"?><svg><!-- defs later --><use href="#s" x="5" transform="scale(2)" fill="red"/>
<defs><symbol id="s"><use href="#p" y="3"/></symbol><g id="p"><line x2="2"/></g></defs>
<use href="#p" fill="blue"><line x2="1"/></use><use href="#missing"/><use href="external.svg#p"/></svg>`;
  const paths = parseSvgDocument(xml).paths;
  expect(paths.map((p) => p.fill)).toEqual(["red", "blue", "blue"]);
  expect(paths[0].path.polylines()[0].points).toMatchObject([
    { x: 10, y: 6 },
    { x: 14, y: 6 },
  ]);
});
it("terminates cyclic fragment references and bounds repeated expansion", () => {
  const cycle =
    '<svg><defs><g id="a"><use href="#a"/><line x2="1"/></g></defs><use href="#a"/></svg>';
  expect(parseSvgDocument(cycle).paths).toHaveLength(1);
  const xml =
    '<svg><defs><g id="g"><line x2="1"/><line x2="2"/></g></defs>' +
    '<use href="#g"/>'.repeat(12) +
    "</svg>";
  expect(() =>
    parseSvgDocument(xml, { maximumTextLength: xml.length }),
  ).toThrow(/expansion/);
});

it("preserves SVG rectangle corner radii and physical shape lengths", () => {
  const doc = parseSvgDocument(
    '<svg><rect width="2cm" height="1in" ry="2mm"/><circle cx="1in" r="1pc"/></svg>',
  );
  const corners = doc.paths[0].path.commands.filter((c) => c.kind === "cubic");
  expect(corners).toHaveLength(4);
  expect(corners[0].x).toBeCloseTo((2 * 90) / 2.54);
  expect(corners[0].y).toBeCloseTo((2 * 90) / 25.4);
  expect(doc.paths[1].path.commands[0]).toMatchObject({ x: 105, y: 0 });
  expect(() =>
    parseSvgDocument('<rect width="4" height="5" rx="-1"/>'),
  ).toThrow(/radii/);
});

it("shears local geometry and gradient coordinates along either SVG axis", () => {
  const xml =
    '<svg><defs><linearGradient id="g" gradientTransform="skewY(-45)"/></defs><g transform="translate(3 7) skewX(45)"><line x1="1" y1="2" x2="3" y2="4" transform="skewY(-45)"/></g></svg>';
  const doc = parseSvgDocument(xml);
  expect(doc.paths[0].path.polylines()[0].points).toEqual([
    { x: 5, y: 8 },
    { x: 7, y: 8 },
  ]);
  expect(doc.gradients.get("g")!.gradientTransform!.elements[1]).toBeCloseTo(
    -1,
  );
  for (const transform of ["skewX()", "skewY(2 4)"])
    expect(() =>
      parseSvgDocument(`<rect transform="${transform}" width="1" height="1"/>`),
    ).toThrow(/one angle/);
});

it("converts primitive, stroke and gradient lengths with caller-selected units and DPI", () => {
  const xml =
    '<svg><defs><linearGradient id="a" x1="-1in" x2="75%"/></defs><line x1="1in" y1="25.4mm" x2="120" y2="12pt" stroke-width="6pc"/><polygon points="0 0 120 0 0 120"/><path d="M0 0L120 0"/></svg>';
  const doc = parseSvgDocument(xml, { defaultUnit: "mm", defaultDPI: 120 });
  expect(doc.paths[0].path.polylines()[0].points[0]).toEqual({
    x: 25.4,
    y: 25.4,
  });
  expect(doc.paths[0].strokeStyle.width).toBeCloseTo(25.4);
  expect(doc.paths[1].path.polylines()[0].points[1].x).toBeCloseTo(25.4);
  expect(doc.paths[2].path.polylines()[0].points[1].x).toBe(120);
  expect(doc.gradients.get("a")).toMatchObject({ x1: -25.4, x2: 0.75 });
  expect(() => parseSvgDocument(xml, { defaultDPI: 0 })).toThrow(RangeError);
  expect(() => parseSvgDocument(xml, { defaultDPI: Infinity })).toThrow(
    RangeError,
  );
});
