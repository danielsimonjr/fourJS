/** SVG markup is untrusted input (§96): damage must be refused or read quickly. */
import { describe, expect, it } from "vitest";
import { Path } from "../src/path.js";
import { triangulatePolygon } from "../src/tessellation.js";
import { GeometryWorkLimitError } from "../src/work-limit.js";
import { parseSvgDocument } from "../src/svg-document.js";
import { parseSvgPathData } from "../src/svg-path.js";

/** Far above the linear cost, far below the quadratic cost on a loaded machine. */
const BUDGET_MILLISECONDS = 3000;

function expectFast<T>(run: () => T): T {
  const start = performance.now();
  const result = run();
  expect(performance.now() - start).toBeLessThan(BUDGET_MILLISECONDS);
  return result;
}

describe("flattening huge shapes", () => {
  it("ends for an arc whose radius is too large for the tolerance", () => {
    const circle = new Path().ellipse(0, 0, 1e30, 1e30, 0, 0, Math.PI * 2);
    const [ring] = expectFast(() => circle.polylines());
    expect(ring.points.length).toBeLessThanOrEqual(65_537);
    expect(ring.points.length).toBeGreaterThan(1000);
  });

  it("ends for a large arc under a small tolerance", () => {
    const circle = new Path().ellipse(0, 0, 1e9, 1e9, 0, 0, Math.PI * 2);
    const [ring] = expectFast(() => circle.polylines(1e-6));
    expect(ring.points.length).toBeLessThanOrEqual(65_537);
  });

  it("reads a stretched circle with a huge radius", () => {
    const document = expectFast(() =>
      parseSvgDocument(
        '<svg><circle r="1e30" transform="scale(2 1)"/><path d="M0 0A1e25 1e25 0 0 1 1e25 1e25" transform="scale(2 1)"/></svg>',
      ),
    );
    expect(document.paths).toHaveLength(2);
  });

  it("keeps the usual number of chords for an ordinary arc", () => {
    const [ring] = new Path()
      .ellipse(0, 0, 100, 100, 0, 0, Math.PI * 2)
      .polylines();
    expect(ring.points).toHaveLength(224);
  });

  it("refuses a path whose curves flatten into too many points", () => {
    const curve = "C1e9 0 1e9 1e9 0 1e9 -1e9 1e9 -1e9 0 0 0";
    const path = parseSvgPathData("M0 0" + curve.repeat(200));
    expectFast(() => expect(() => path.polylines()).toThrow(RangeError));
    expectFast(() => expect(() => path.fillRings()).toThrow(/points/));
  });

  it("still flattens a path with many straight segments", () => {
    const path = new Path().moveTo(0, 0);
    for (let index = 1; index <= 100_000; index += 1)
      path.lineTo(index, index % 2);
    expect(path.polylines()[0].points).toHaveLength(100_001);
  });
});

describe("SVG documents that ask for much work", () => {
  it("refuses a long number with a bad unit in linear time", () => {
    const svg = `<svg><rect x="${"1".repeat(200_000)}x" width="1" height="1"/></svg>`;
    expectFast(() => expect(() => parseSvgDocument(svg)).toThrow(SyntaxError));
  });

  it("reads lengths as before", () => {
    const { paths } = parseSvgDocument(
      '<svg><rect x="1." y=".5" width="1.5e1px" height="+2E0"/><line x1="-3" x2="1in" y2="5.0mm" stroke-width="2.pt"/></svg>',
    );
    expect(paths[0].path.commands[0]).toMatchObject({ x: 1, y: 0.5 });
    expect(paths[0].path.commands[2]).toMatchObject({ x: 16, y: 2.5 });
    expect(paths[1].path.commands[1]).toMatchObject({ x: 90 });
    expect(paths[1].strokeStyle.width).toBeCloseTo(2.5);
    expect(() =>
      parseSvgDocument('<svg><rect x="1..2" width="1" height="1"/></svg>'),
    ).toThrow(SyntaxError);
    expect(() =>
      parseSvgDocument('<svg><rect x="." width="1" height="1"/></svg>'),
    ).toThrow(SyntaxError);
  });

  it("reads a selector with many unclosed comment openers in linear time", () => {
    const svg = `<svg><style>${'"/*"'.repeat(100_000)} .a{fill:red}</style><rect class="a" width="1" height="1"/></svg>`;
    const { paths } = expectFast(() => parseSvgDocument(svg));
    expect(paths).toHaveLength(1);
  });

  it("drops comments from selectors as before", () => {
    const svg =
      "<svg><style>/* one */.a/* two */,/**/#b/* three{} */{fill:red} .c /* open {stroke:blue}</style>" +
      '<rect class="a" width="1" height="1"/><rect id="b" width="1" height="1"/><rect class="c" width="1" height="1"/></svg>';
    const { paths } = parseSvgDocument(svg);
    expect(paths.map(({ fill }) => fill)).toEqual(["red", "red", undefined]);
    expect(paths[2].stroke).toBeUndefined();
  });

  it("keeps the presentation stack whole when a used element closes too many tags", () => {
    const svg =
      '<svg><g id="t"><title><a><b></title></x></y></z><g fill="red"><use href="#t"/><rect width="1" height="1"/></g></svg>';
    const { paths } = parseSvgDocument(svg);
    expect(paths).toHaveLength(1);
    expect(paths[0].fill).toBe("red");
  });

  it("reads deeply nested groups", () => {
    const depth = 200_000;
    const svg = `<svg>${"<g>".repeat(depth)}<rect width="1" height="1"/>${"</g>".repeat(depth)}</svg>`;
    expectFast(() => expect(parseSvgDocument(svg).paths).toHaveLength(1));
  });
});

describe("fills that ask for much work", () => {
  const ring = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      const angle = (index * Math.PI * 2) / count;
      return { x: Math.cos(angle), y: Math.sin(angle) };
    });
  const polygon = (points: readonly { x: number; y: number }[]) => {
    const path = new Path().moveTo(points[0].x, points[0].y);
    for (const { x, y } of points.slice(1)) path.lineTo(x, y);
    return path.close();
  };
  /** Teeth of height 10 with a closing edge through all of them. */
  const zigzag = (count: number) =>
    polygon([
      { x: 0, y: 0 },
      ...Array.from({ length: count }, (_, index) => ({
        x: index,
        y: index % 2 ? 10 : -10,
      })),
    ]);

  it("fills a contour that crosses itself a thousand times without cubic work", () => {
    const start = performance.now();
    expect(zigzag(1000).fillRings()).toHaveLength(999);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it("refuses a contour with too many crossings", () => {
    const start = performance.now();
    expect(() => zigzag(20_000).fillRings()).toThrow(GeometryWorkLimitError);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it("refuses to fill or triangulate a ring of 100,000 points", () => {
    const points = ring(100_000);
    const start = performance.now();
    expect(() => polygon(points).fillRings()).toThrow(GeometryWorkLimitError);
    expect(() => triangulatePolygon(points)).toThrow(GeometryWorkLimitError);
    expect(() => triangulatePolygon(points)).toThrow(RangeError);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it("still fills and triangulates a ring of 10,000 points", () => {
    const [region] = polygon(ring(10_000)).fillRings();
    expect(triangulatePolygon(region.outline)).toHaveLength(3 * 9998);
  }, 60_000);
});
