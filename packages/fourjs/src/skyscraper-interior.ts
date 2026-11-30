/*!
 * Palette and average room shading adapted from the Three.js r187 SkyscraperGenerator addon.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
/** Furnished room bounds and surface palettes adapted from the MIT-licensed Three.js r187 SkyscraperGenerator. */
import {
  NodeMaterialBuilder,
  type ShaderNode,
  type ShaderExpression,
} from "@fourjs/materials";
import { bindNodeEnvironment, encodeFloat16, Texture } from "@fourjs/render";
import { linearSwatchFromHex as linear, mix } from "./skyscraper-palette.js";

const recordTexels = 32;
const fabric = [
  [0xcabfa6, 0xd8cdb8],
  [0x8a7a64, 0x9b8c72],
  [0x706a64, 0x837d76],
  [0x5f7079, 0x6f818b],
  [0x6c7558, 0x79835f],
  [0x8c5a44, 0x9a6a52],
];
const goods = [0x9e3d33, 0xb2802f, 0x3d6b4f, 0x35578a, 0xd6d0c4, 0x2b2830];
/** Selects a seeded room property using the three reference salt coordinates. */
export type RoomRandom = (x: number, y: number, z: number) => number;
/** Packs the fixed per-pane choices once; the fragment graph intersects the same boxes from every view. */
export function furnishRoom(
  shop: boolean,
  width: number,
  height: number,
  random: RoomRandom,
): number[] {
  const seed = random(12.9898, 78.233, 37.719),
    seed2 = random(39.346, 11.135, 83.155);
  const lit = Number(random(63.21, 9.17, 51.43) >= (shop ? 0.18 : 0.8));
  const market = Number(random(71.7, 23.9, 8.3) >= 0.45);
  const cool = shop
    ? random(44.7, 19.3, 6.1) <= 0.65
    : random(44.7, 19.3, 6.1) > 0.88;
  const bulb = cool
    ? mix(
        linear(shop ? 0xeef2f6 : 0xdfe8ff),
        linear(shop ? 0xdfe8ff : 0x9fb6ff),
        random(8.3, 51.2, 17.6),
      )
    : mix(
        linear(shop ? 0xffd9a0 : 0xffb845),
        linear(shop ? 0xffeacb : 0xffe49c),
        random(27.1, 4.9, 61.7),
      );
  const record = [seed, seed2, lit, market, ...bulb, 0];
  const half = width / 2,
    floor = -height / 2,
    ceil = -floor,
    depth = height * (shop ? 2.4 : 1.55),
    back = 0.1 + depth,
    mid = 0.1 + depth / 2;
  function box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    color: readonly number[],
    kind = 1,
  ) {
    record.push(x0, y0, z0, kind, x1, y1, z1, 0, ...color, 0);
  }
  if (shop) {
    box(
      -half + 0.15,
      floor,
      0.16,
      half - 0.15,
      floor + 0.4,
      1.05,
      linear(0xd9d4c8),
      2,
    );
    for (let i = 0; i < 3; i++) {
      const g = random(9.1 + i, 17.3, 40.7),
        g2 = random(4.7, 29.1 + i, 13.9),
        cx = half * (i - 1) * 0.62,
        w = 0.16 + 0.14 * g2;
      box(
        cx - w,
        floor + 0.4,
        0.35,
        cx + w,
        floor + 0.9 + 0.7 * g,
        0.35 + w * 2,
        linear(goods[Math.floor(g * 6)]),
        g2 > 0.15 ? 3 : 0,
      );
    }
    const cx = seed >= 0.5 ? half - 0.7 : -half + 0.7;
    box(
      cx - 0.75,
      floor,
      mid,
      cx + 0.75,
      floor + 1,
      mid + 0.65,
      mix(linear(0x4a4036), linear(0x2c333a), seed2),
    );
    box(
      -0.45,
      floor,
      1.3,
      0.45,
      floor + 1.5,
      back - 1.2,
      linear(0x6b5a43),
      market ? 4 : 0,
    );
    box(
      -half,
      floor,
      0.1,
      half,
      ceil,
      0.15,
      linear(0x4c5158),
      !lit && random(15.9, 3.3, 27.5) >= 0.45 ? 5 : 0,
    );
  } else {
    const cx = -0.6 + 1.2 * seed,
      cz = mid - 0.4 + 0.9 * seed2;
    box(
      cx - 0.6,
      floor,
      cz - 0.35,
      cx + 0.6,
      floor + 0.42,
      cz + 0.35,
      mix(linear(0x4a3526), linear(0x6b4a30), seed2),
    );
    const sofa = half * (-0.3 + 0.6 * seed2);
    box(
      sofa - 1.1,
      floor,
      back - 0.95,
      sofa + 1.1,
      floor + 0.8 + 0.1 * seed,
      back - 0.1,
      mix(linear(0x5a4a3a), linear(0x42566a), seed),
    );
    const wood = mix(linear(0x3a2c22), linear(0x55473a), seed);
    box(
      -half * 0.82 - 0.5,
      floor,
      back - 0.7,
      -half * 0.82 + 0.5,
      floor + 1.7 + 0.6 * seed,
      back - 0.1,
      wood,
      random(7.3, 2.1, 9.9) > 0.4 ? 1 : 0,
    );
    box(
      half * 0.82 - 0.5,
      floor,
      back - 0.7,
      half * 0.82 + 0.5,
      floor + 1.7 + 0.6 * seed2,
      back - 0.1,
      wood,
      random(3.7, 8.4, 1.5) > 0.4 ? 1 : 0,
    );
    const swatch = fabric[Math.floor(random(22.4, 6.7, 91.2) * 6)],
      cloth = mix(linear(swatch[0]), linear(swatch[1]), seed2);
    function drawn(s: number) {
      const t = Math.max(0, (s - 0.3) / 0.7);
      return half * (t * t * (3 - 2 * t)) ** 2;
    }
    const left = drawn(seed),
      right = drawn(seed2);
    box(
      -half,
      floor,
      0.1,
      -half + left,
      ceil,
      0.22,
      cloth,
      left > 0.05 ? 6 : 0,
    );
    box(
      half - right,
      floor,
      0.1,
      half,
      ceil,
      0.22,
      cloth,
      right > 0.05 ? 6 : 0,
    );
  }
  while (record.length < recordTexels * 4) record.push(0);
  record[24 * 4] = random(5.1, 9.2, 3.3);
  record[24 * 4 + 1] = random(5.7, 33.1, 2.9);
  record[24 * 4 + 2] = random(3.1, 44.2, 7.7);
  return record;
}
/** Tile each record into 8 × 4 texels, keeping atlas dimensions proportional to the square root of the window count. */
export function createRoomAtlas(
  rooms: readonly number[][],
  side: number,
  stockSide: number,
): Texture {
  const width = side * 8,
    height = side * 4,
    words = new Uint16Array(width * height * 4);
  rooms.forEach((r, i) => {
    for (let t = 0; t < recordTexels; t++) {
      const at =
        ((Math.floor(i / side) * 4 + Math.floor(t / 8)) * width +
          (i % side) * 8 +
          (t % 8)) *
        4;
      for (let k = 0; k < 4; k++) words[at + k] = encodeFloat16(r[t * 4 + k]);
      if (t === 1) words[at + 3] = encodeFloat16(r[7] % stockSide);
      if (t === 24) words[at + 3] = encodeFloat16(Math.floor(r[7] / stockSide));
    }
  });
  return new Texture({
    width,
    height,
    data: new Uint8Array(words.buffer),
    format: "rgba16float",
    role: "data",
    filter: "nearest",
  });
}
/** Share common constants, coordinates and box tests in the unrolled, acyclic fragment graph. */
class RoomGraph extends NodeMaterialBuilder {
  private readonly expressions = new Map<string, ShaderExpression>();
  protected override push(node: ShaderNode): ShaderExpression {
    const key = JSON.stringify(node),
      existing = this.expressions.get(key);
    if (existing) return existing;
    const expression = super.push(node);
    this.expressions.set(key, expression);
    return expression;
  }
}
/** One seed table per retail pane. The three four-course patterns represent back, side and gondola shelves. */
export function createStockAtlas(
  shops: readonly { width: number; height: number; random: RoomRandom }[],
) {
  const span = shops.reduce(
      (max, s) =>
        Math.max(max, Math.ceil(Math.max(s.width, s.height * 2.4) * 2.5) + 1),
      9,
    ),
    side = Math.max(1, Math.ceil(Math.sqrt(shops.length)));
  const width = span * side,
    height = 15 * side,
    bytes = new Uint8Array(width * height * 4);
  shops.forEach(({ random }, index) => {
    for (let face = 0; face < 3; face++)
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < span; x++) {
          const cell = [31, 57, 91][face] + x * 197 + y * 4099,
            shade = random(cell / 100, 0, 0),
            shape = random((cell + 1) / 100, 0, 0);
          const at =
            ((Math.floor(index / side) * 15 + face * 5 + y) * width +
              (index % side) * span +
              x) *
            4;
          bytes[at] = Math.floor(shade * 6) * 40;
          bytes[at + 1] = Math.round(((shape * 5) % 1) * 255);
          bytes[at + 2] = Math.round(((shape * 13) % 1) * 255);
          bytes[at + 3] = shape >= 0.15 ? 255 : 0;
        }
  });
  return {
    texture: new Texture({
      width,
      height,
      data: bytes,
      role: "data",
      filter: "nearest",
    }),
    span,
    side,
  };
}
/** Builds a pane-local, nearest-hit room shader. The affine frame is inverted via its reciprocal basis, including parent scale and shear. */
export function createRoomMaterial(
  atlas: Texture,
  side: number,
  shop: boolean,
  stockAtlas: ReturnType<typeof createStockAtlas>,
  fallback: Texture,
  weather: Texture | null,
) {
  const b = new RoomGraph(),
    v = (n: number) => b.constant(n),
    color = (hex: number) => b.constant(linear(hex));
  const position = b.attribute("position"),
    normal = b.attribute("normal"),
    center = b.customAttribute("roomCenter", "vec3"),
    size = b.customAttribute("roomSize", "vec2");
  const right = b.constant([0, 1, 0]).cross(normal).normalize(),
    matrix = b.modelMatrix(),
    up = b.constant([0, 1, 0]);
  const worldAxis = (axis: ShaderExpression) =>
    matrix.multiply(b.vec4(axis, 0)).swizzle("xyz");
  const x = worldAxis(right),
    y = worldAxis(up),
    z = worldAxis(normal),
    delta = matrix
      .multiply(b.vec4(position, 1))
      .swizzle("xyz")
      .subtract(b.light("cameraPosition"));
  const ry = z.cross(x),
    rz = x.cross(y),
    rx = y.cross(z);
  const direction = b
    .vec3(delta.dot(rx), delta.dot(ry), delta.dot(rz).negate())
    .divide(x.dot(rx))
    .normalize();
  // Match slab intersections at axis-aligned views without dividing by zero.
  const safe = direction
    .abs()
    .max(0.000001)
    .multiply(b.constant([0, 0, 0]).step(direction).multiply(2).subtract(1));
  const local = position.subtract(center),
    origin = b.vec3(local.dot(right), local.swizzle("y"), 0);
  const tile = b.attribute("uv1").multiply(side).floor().multiply([8, 4]);
  const sample = (t: number) =>
    b.sampler(
      "rooms",
      tile
        .add([(t % 8) + 0.5, Math.floor(t / 8) + 0.5])
        .divide([atlas.width, atlas.height]),
    );
  const pick = sample(0),
    seed = pick.swizzle("x"),
    seed2 = pick.swizzle("y"),
    lit = pick.swizzle("z"),
    market = pick.swizzle("w"),
    bulb = sample(1).swizzle("xyz");
  const depth = size.swizzle("y").multiply(shop ? 2.4 : 1.55);
  const lo = b.vec3(size.multiply(-0.5), 0.1),
    hi = b.vec3(size.multiply(0.5), depth.add(0.1));
  const components = (e: ShaderExpression) => [
    e.swizzle("x"),
    e.swizzle("y"),
    e.swizzle("z"),
  ];
  const smallest = (e: ShaderExpression) =>
    components(e).reduce((a, c) => a.min(c));
  const largest = (e: ShaderExpression) =>
    components(e).reduce((a, c) => a.max(c));
  const far = lo
    .subtract(origin)
    .divide(safe)
    .max(hi.subtract(origin).divide(safe));
  let nearest = smallest(far);
  const hit = origin.add(direction.multiply(nearest));
  const q = hit.subtract(lo).divide(hi.subtract(lo)),
    [qx, qy, qz] = components(q);
  function rect(
    a: ShaderExpression,
    h: ShaderExpression,
    cx: ShaderExpression,
    cy: number,
    w: number,
    tall: number,
  ) {
    return a
      .subtract(cx)
      .abs()
      .smoothstep(w + 0.006, w - 0.006)
      .multiply(
        h
          .subtract(cy)
          .abs()
          .smoothstep(tall + 0.006, tall - 0.006),
      );
  }
  const falloff = (d: ShaderExpression) =>
    v(1).mix(
      shop ? v(0.25).mix(0.6, lit) : 0.42,
      d.subtract(0.1).divide(depth).saturate(),
    );
  const wall = shop
    ? color(0xd8d2c6).mix(color(0xbfb9ae), seed)
    : color(0x9a8b73)
        .mix(color(0x6f7a82), seed)
        .mix(color(0xb9ad97), seed2.multiply(0.6));
  const seam = v(shop ? 0.93 : 0.94).step(qx.multiply(shop ? 8 : 6).fract());
  let floor = shop
    ? color(0xb5afa2)
        .mix(color(0x958f83), seed2)
        .multiply(
          v(1).subtract(
            seam.max(v(0.93).step(qz.multiply(10).fract())).multiply(0.35),
          ),
        )
    : color(0x4a3320)
        .mix(color(0x6a4c30), seed)
        .multiply(v(1).subtract(seam.multiply(0.3)))
        .mix(
          color(0x7a3b32).mix(color(0x3a5760), seed2),
          rect(qx, qz, v(0.5), 0.62, 0.3, 0.26).multiply(0.9),
        );
  const decor = sample(24);
  if (shop) {
    const checker = qx.multiply(8).floor().add(qz.multiply(10).floor()).mod(2);
    floor = v(0.75)
      .step(decor.swizzle("y"))
      .choose(color(0x24262a).mix(color(0xcfccc2), checker), floor);
  }
  const lamp = shop
    ? qx
        .multiply(3)
        .fract()
        .subtract(0.5)
        .abs()
        .step(0.3)
        .multiply(qz.multiply(4).fract().subtract(0.5).abs().step(0.15))
    : b
        .vec2(qx.subtract(0.5), qz.subtract(0.5))
        .length()
        .smoothstep(0.16, 0.13);
  const ceiling = (shop ? color(0xe9e6df) : wall.mix(color(0xffffff), 0.5)).mix(
    bulb.multiply(v(shop ? 0.5 : 1).mix(shop ? 6 : 4.5, lit)),
    lamp,
  );
  const doorX = v(0.22).mix(0.78, seed);
  let back = wall.mix(
    color(0x5a4631).mix(color(0x39383c), v(0.5).step(seed2)),
    rect(qx, qy, doorX, 0.33, 0.085, 0.35),
  );
  const picX = doorX
    .step(0.5)
    .choose(v(0.68).mix(0.82, seed2), v(0.18).mix(0.32, seed2));
  back = back
    .mix(color(0x141210), rect(qx, qy, picX, 0.56, 0.075, 0.085))
    .mix(
      color(0x2c3a4a).mix(color(0x7a5a3a), decor.swizzle("x")),
      rect(qx, qy, picX, 0.56, 0.055, 0.065),
    );
  // Shelved walls have four courses of stock on boards. Hash the grid cell so the stock stays on the shelf as the viewer moves.
  function shelves(
    a: ShaderExpression,
    h: ShaderExpression,
    columns: ShaderExpression,
    face: ShaderExpression,
  ) {
    const gx = a.multiply(columns),
      gy = h.multiply(4);
    const tile = b
      .vec2(sample(1).swizzle("w"), decor.swizzle("w"))
      .multiply([stockAtlas.span, 15]);
    const cell = b.vec2(gx.floor(), gy.floor().add(face.multiply(5)));
    const data = b.sampler(
      "stock",
      tile
        .add(cell)
        .add([0.5, 0.5])
        .divide([stockAtlas.texture.width, stockAtlas.texture.height]),
    );
    const item = v(0.08)
      .step(gy.fract())
      .multiply(gy.fract().step(v(0.4).mix(0.85, data.swizzle("y"))))
      .multiply(
        gx
          .fract()
          .subtract(0.5)
          .abs()
          .step(v(0.26).mix(0.46, data.swizzle("z"))),
      )
      .multiply(data.swizzle("w"));
    let stock = color(goods[0]);
    for (let i = 1; i < goods.length; i++)
      stock = v(((i - 0.5) * 40) / 255)
        .step(data.swizzle("x"))
        .choose(color(goods[i]), stock);
    return color(0x211e1b)
      .mix(stock, item)
      .mix(
        color(0x6b5a43).mix(color(0xcfccc4), v(0.5).step(seed2)),
        gy.fract().step(0.08),
      );
  }
  if (shop) {
    const goodsColor = (pick: ShaderExpression) =>
      goods.slice(1).reduce(
        (c, hex, i) =>
          v((i + 1) / 6)
            .step(pick)
            .choose(color(hex), c),
        color(goods[0]),
      );
    const poster = v(0.3).mix(0.7, seed);
    back = goodsColor(seed2)
      .mix(wall, 0.45)
      .mix(color(0xe8e4da), rect(qx, qy, poster, 0.62, 0.1, 0.14))
      .mix(
        goodsColor(decor.swizzle("z")),
        rect(qx, qy, poster, 0.62, 0.075, 0.1).multiply(0.85),
      );
  }
  const sideWall = shop
    ? wall
    : wall.mix(wall.multiply(0.5), qy.smoothstep(0.05, 0.04));
  const onBack = v(0.998).step(qz),
    onFloor = qy.step(0.002),
    onCeil = v(0.998).step(qy);
  const edge = (a: ShaderExpression) =>
    a.smoothstep(0, 0.15).multiply(v(1).subtract(a).smoothstep(0, 0.15));
  const ao = onBack.choose(
    edge(qx).multiply(edge(qy)),
    onFloor
      .max(onCeil)
      .choose(edge(qx).multiply(edge(qz)), edge(qy).multiply(edge(qz))),
  );
  let shelf = market.multiply(onBack.max(v(1).subtract(onFloor.max(onCeil)))),
    face = v(1).subtract(onBack),
    shelfX = onBack.choose(qx, qz),
    shelfY = qy,
    columns = onBack.choose(size.swizzle("x"), depth).multiply(2.5);
  let shadeFactor = v(0.72)
    .mix(1, ao)
    .multiply(falloff(hit.swizzle("z")));
  let surface = onBack
    .choose(back, onCeil.choose(ceiling, onFloor.choose(floor, sideWall)))
    .multiply(shadeFactor);
  let emit = v(1);
  for (let i = 0; i < (shop ? 7 : 6); i++) {
    const lower = sample(2 + i * 3),
      upper = sample(3 + i * 3).swizzle("xyz"),
      shade = sample(4 + i * 3).swizzle("xyz"),
      kind = lower.swizzle("w"),
      min = lower.swizzle("xyz");
    const a = min.subtract(origin).divide(safe),
      c = upper.subtract(origin).divide(safe),
      entry = largest(a.min(c)),
      exit = smallest(a.max(c));
    const accepted = v(0.00001)
      .step(entry)
      .multiply(entry.add(0.00001).step(exit.min(nearest)))
      .multiply(v(0.5).step(kind));
    const p = origin.add(direction.multiply(entry)),
      height = p
        .swizzle("y")
        .subtract(min.swizzle("y"))
        .divide(upper.swizzle("y").subtract(min.swizzle("y")).max(0.00001));
    let shadeHit: ShaderExpression;
    if (shop && i === 0)
      shadeHit = v(0.93).step(height).choose(shade, color(0x35302a));
    else if (shop && i >= 1 && i <= 3)
      shadeHit = v(0.6).step(height).choose(shade, color(0xdad5cb));
    else if (shop && i === 6)
      shadeHit = shade
        .mix(color(0x191b1e), v(0.62).step(p.swizzle("y").multiply(7).fract()))
        .multiply(0.8);
    else if (!shop && i >= 4)
      shadeHit = shade.multiply(
        v(0.78).mix(1.12, p.swizzle("x").multiply(2.5).fract()),
      );
    else {
      const [edge, bottom, top] = shop
        ? [0.92, 0.85, 1.3]
        : i === 0
          ? [0.94, 0.8, 1.25]
          : i === 1
            ? [0.9, 0.85, 1.12]
            : [0.94, 0.82, 1.2];
      shadeHit = shade.multiply(v(bottom).mix(top, v(edge).step(height)));
    }
    if (shop) {
      if (i === 5) {
        shelf = accepted.choose(1, shelf);
        face = accepted.choose(2, face);
        columns = accepted.choose(8, columns);
        shelfX = accepted.choose(
          p.swizzle("z").subtract(1.3).divide(depth.subtract(2.4)),
          shelfX,
        );
        shelfY = accepted.choose(height, shelfY);
        shadeFactor = accepted.choose(falloff(p.swizzle("z")), shadeFactor);
      } else shelf = accepted.choose(0, shelf);
    }
    surface = accepted.choose(
      shadeHit.multiply(falloff(p.swizzle("z"))),
      surface,
    );
    emit = accepted.choose(
      shop && i === 6 ? 0 : !shop && i >= 4 ? 0.2 : 1,
      emit,
    );
    nearest = accepted.choose(entry, nearest);
  }
  if (shop)
    surface = shelf.choose(
      shelves(shelfX, shelfY, columns, face).multiply(shadeFactor),
      surface,
    );
  const illuminated = surface
    .multiply(b.constant([1, 1, 1]).mix(bulb, lit.multiply(shop ? 0.6 : 0.85)))
    .multiply(v(shop ? 0.45 : 1).mix(shop ? 1.5 : 1.3, lit));
  const uv = origin.swizzle("xy").divide(size).add([0.5, 0.5]).saturate();
  const tileSize = weather
    ? [weather.width / side, weather.height / side]
    : [1, 1];
  const filmUv = b
    .attribute("uv1")
    .multiply(side)
    .floor()
    .multiply(tileSize)
    .add(uv.multiply(tileSize.map((n) => n - 1)))
    .add([0.5, 0.5])
    .divide([weather?.width ?? 1, weather?.height ?? 1]);
  const noise = weather ? b.sampler("weather", filmUv) : null;
  const dust = noise
    ? noise.swizzle("x").multiply(0.45)
    : v(0.45 * (0.15 / 0.65) ** 2 * (3 - (2 * 0.15) / 0.65));
  const pooled = b.uv().swizzle("y").smoothstep(0.32, 0).multiply(0.4);
  const film = shop
    ? dust.multiply(0.22).add(0.14)
    : dust.add(0.64).add(pooled).min(0.95);
  const diffuse = illuminated
    .multiply(color(shop ? 0xccd4cf : 0xb6c6bf))
    .mix(
      shop
        ? color(0x161a1e)
        : color(0x13161a).mix(
            color(0x232b31),
            noise ? noise.swizzle("y") : 0.5,
          ),
      film,
    );
  const nWorld = rz
    .normalize()
    .multiply(v(0).step(x.dot(rx)).multiply(2).subtract(1));
  const light = b
    .light("ambient")
    .add(
      b
        .light("directionalColor")
        .multiply(nWorld.dot(b.light("directionalDirection").negate()).max(0)),
    );
  const settings = b.uniform("environmentSettings", "vec2"),
    rotation = b.uniform("environmentRotation", "vec4");
  const rotate = (d: ShaderExpression) => {
    const axis = rotation.swizzle("xyz"),
      twice = axis.cross(d).multiply(2);
    return d.add(twice.multiply(rotation.swizzle("w"))).add(axis.cross(twice));
  };
  const V = delta.negate().normalize(),
    R = V.negate().reflect(nWorld);
  const nv = V.dot(nWorld).saturate(),
    roughness = shop
      ? v(0.14)
      : dust.multiply(0.2).add(0.16).add(pooled.multiply(0.45));
  const mip = settings.swizzle("y");
  const radiance = b
    .sampler("sceneRadiance", rotate(R), "cube")
    .level(mip.multiply(roughness))
    .swizzle("xyz");
  const irradiance = b
    .sampler("sceneRadiance", rotate(nWorld), "cube")
    .level(mip)
    .swizzle("xyz");
  const fresnel = v(0.04).add(
    v(0.96).subtract(roughness).max(0).multiply(v(1).subtract(nv).pow(5)),
  );
  const environment = radiance
    .multiply(fresnel)
    .add(irradiance.multiply(diffuse).multiply(v(1).subtract(fresnel)))
    .multiply(settings.swizzle("x"));
  b.output.color = b.vec4(
    diffuse
      .multiply(light)
      .add(environment)
      .add(
        illuminated
          .multiply(lit)
          .multiply(emit)
          .multiply(shop ? 2 : v(1).subtract(film.multiply(0.6)).multiply(2.2)),
      ),
    1,
  );
  const material = b.build({
    textures: {
      rooms: atlas,
      sceneRadiance: fallback,
      ...(shop ? { stock: stockAtlas.texture } : {}),
      ...(weather ? { weather } : {}),
    },
  });
  bindNodeEnvironment(material, {
    sampler: "sceneRadiance",
    settings: "environmentSettings",
    rotation: "environmentRotation",
    fallback,
  });
  return material;
}
