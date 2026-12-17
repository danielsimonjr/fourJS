import { SeededRandom } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Renderable, Texture } from "fourJS/render";
import type { Group } from "fourJS/scene";

const stone = 8,
  door = 9,
  bronze = 10,
  fan = 11,
  solid = 12;
type Ink = [number, number, number];
const shade = ([r, g, b]: Ink, k: number): Ink => [r * k, g * k, b * k];

// Each bay samples a tile. Tint the tile per floor, per room and per face.
// Tile rows run from the sill to the ceiling in fourJS's Y-up texture space.
function facadeAtlas() {
  const w = 96,
    h = 144;
  const data = new Uint8ClampedArray(4 * w * h * 16);
  const random = new SeededRandom(1933);
  for (let tile = 0; tile <= solid; tile++) {
    const blind = [0.95, 0.81, 0.6, 0.4, 0.73, 0.95, 0.88, 0.25][tile];
    for (let j = 0; j < h; j++) {
      const y = j / h;
      for (let i = 0; i < w; i++) {
        const x = i / w;
        const edge = Math.min(x, 1 - x);
        let l = 1;
        if (tile < stone) {
          // The desk, blind and reflected ceiling bars break up each lit floor.
          l = 0.52 + 0.55 * y - 0.24 * Math.exp(-edge * 14);
          if (y > blind) l = 0.66 + 0.08 * Math.sin(j * 1.55);
          else if (y > 0.78 && j % 12 < 3 && edge > 0.11) l = 1.36;
          if (y < 0.13 + 0.055 * Math.cos(tile * 5 + Math.floor(x * 9)))
            l *= 0.38;
          if (x > 0.12 && x < 0.48 && y < 0.28 && tile % 3 === 1) l *= 0.32;
          if (tile % 3 === 2 && Math.abs(x - 0.5) > 0.26) l *= 0.55;
          if (
            edge < 0.045 ||
            j < 6 ||
            j > h - 6 ||
            Math.abs(x - 0.5) < 0.012 ||
            Math.abs(y - 0.67) < 0.014
          )
            l = 0.09;
        } else if (tile === stone) {
          l =
            0.98 + random.nextRange(-0.052, 0.052) + 0.024 * Math.floor(y * 3);
          if (j % 48 < 2 || i < 2) l *= 0.7;
          if (edge < 0.02) l *= 0.9;
        } else if (tile === door) {
          l = 0.32 + 0.48 * y + 0.28 * Math.cos(3 * (x - 0.5));
          if (y < 0.22 + 0.12 * Math.cos(Math.floor(x * 12) * 7)) l *= 0.43;
          if (edge < 0.28 && y > 0.4 && y < 0.58) l *= 0.56;
          if (j % 23 < 3 && edge > 0.14) l = 1;
          if (i % 24 < 3 || j % 36 < 3 || y < 0.06) l = 0.12;
          if (y > 0.68 && i % 6 < 1) l = 0.36;
        } else if (tile === bronze) {
          l = 0.34 + (0.4 * (i % 8)) / 8 + (i % 8 === 7 ? 0.46 : 0);
          if (j % 36 < 2) l = 0.16;
        } else if (tile === fan) {
          const angle = Math.atan2(x - 0.5, y);
          l = 0.65 + 0.34 * Math.cos(29 * angle);
          if (Math.hypot(x - 0.5, y) < 0.22 || j < 4 || edge < 0.04) l = 1;
        }
        const pixel =
          (Math.floor(tile / 4) * h + j) * 4 * w + (tile % 4) * w + i;
        data[4 * pixel] = data[4 * pixel + 1] = data[4 * pixel + 2] = l * 255;
        data[4 * pixel + 3] = 255;
      }
    }
  }
  return new Texture({
    width: 4 * w,
    height: 4 * h,
    data: new Uint8Array(data.buffer),
    mipmaps: true,
    filter: "linear",
  });
}

/** Build the stepped limestone towers and recessed office bays in a single draw. */
export function buildArchitecture(parent: Group): void {
  const rng = new SeededRandom(1939);
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];

  function quad(
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    height: number,
    tile: number,
    lower: Ink,
    upper = lower,
    roofDepth = 0,
  ) {
    const n = positions.length / 3;
    positions.push(
      x,
      y,
      z,
      x + dx,
      y,
      z + dz,
      x + dx,
      y + height,
      z + dz - roofDepth,
      x,
      y + height,
      z - roofDepth,
    );
    const u = (tile % 4) / 4,
      v = Math.floor(tile / 4) / 4;
    // A thin reveal can choose a coarse mip level across the whole atlas.
    // Use the white tile center for all four corners of untextured surfaces.
    if (tile === solid)
      for (let i = 0; i < 4; i++) uvs.push(u + 0.125, v + 0.125);
    else
      uvs.push(
        u + 0.002,
        v + 0.001,
        u + 0.248,
        v + 0.001,
        u + 0.248,
        v + 0.249,
        u + 0.002,
        v + 0.249,
      );
    for (const c of [lower, lower, upper, upper])
      colors.push(c[0] / 255, c[1] / 255, c[2] / 255, 1);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  // Each floor belongs to one tenant. Adjacent offices share the lamp color
  // and the chance of staying lit after hours.
  function block(
    cx: number,
    front: number,
    width: number,
    depth: number,
    ground: number,
    floors: number,
    style: "tower" | "shops" | "distant",
  ) {
    const tower = style === "tower";
    const far = style === "distant";
    const floor = 3.6,
      roof = ground + floors * floor;
    const outset = far ? 0.04 : 0.32;
    const lobby = ground === 5 && !far;
    const occupancy = Array.from({ length: floors }, () => ({
      lit: rng.nextRange(0.035, 0.62),
      lamp:
        rng.nextFloat01() < 0.27
          ? ([203, 223, 255] as Ink)
          : ([255, rng.nextRange(196, 244), rng.nextRange(128, 194)] as Ink),
    }));

    for (let face = 0; face < 4; face++) {
      const rooms = new SeededRandom(rng.nextUint32());
      const tx = [1, 0, -1, 0][face],
        tz = [0, -1, 0, 1][face];
      const span = face % 2 ? depth : width;
      const half = (face % 2 ? width : depth) / 2;
      const centerX = cx - tz * half,
        centerZ = front - depth / 2 + tx * half;
      // The cameras, including the ice reflection, stay in the plaza.
      // Omit office bays that face away from every possible view.
      if ((tx === -1 && centerZ < -28) || -tz * centerX > 30) continue;
      const direction = face === 0 ? 1 : face === 1 ? 0.79 : 0.68;
      const count = Math.round(span / (tower ? 3.1 : far ? 2.8 : 3.55));
      const bay = span / count;
      const stoneLight = direction * (far ? 0.56 : 1);
      function panel(
        left: number,
        right: number,
        y: number,
        height: number,
        out: number,
        tile: number,
        low: Ink,
        high = low,
        end = out,
      ) {
        quad(
          centerX + tx * left - tz * out,
          y,
          centerZ + tz * left + tx * out,
          tx * (right - left) - tz * (end - out),
          tz * (right - left) + tx * (end - out),
          height,
          tile,
          low,
          high,
        );
      }
      const dark: Ink = [21, 30, 56],
        gold: Ink = [245, 172, 80];
      const bands = lobby ? 2 : 0;
      const start = ground + bands * floor;
      // A continuous interior wall seals subpixel seams where the long reveals
      // meet the floor panels at different levels of perspective.
      panel(-span / 2, span / 2, ground, roof - ground, -0.08, solid, dark);
      for (let column = 0; column < count; column++) {
        const center = (column + 0.5) * bay - span / 2;
        // Extend the end piers to meet the projecting stone on the next face.
        const left = column === 0 ? -span / 2 - outset : center - bay / 2;
        const right =
          column === count - 1 ? span / 2 + outset : center + bay / 2;
        const gap = bay * (tower ? 0.245 : far ? 0.32 : 0.235);
        const shift = tower && column % 2 ? 0.27 * Math.sign(center) : 0;
        const a = center - gap + shift,
          b = center + gap + shift;
        const fixture = (column + face) % 3 === 1 ? 1 : 0.32;
        if (lobby) {
          const entry = cx === 0 && Math.abs(center) < 6 && face === 0;
          const side = bay * (entry ? 0.42 : 0.36);
          const transom = entry ? 4.8 : 5.55;
          const brightness = entry ? 1 : 0.53 + 0.33 * Math.cos(column + face);
          panel(
            left,
            right,
            ground,
            start - ground,
            0,
            bronze,
            [104, 77, 51],
            [59, 53, 58],
          );
          panel(
            center - side,
            center + side,
            ground,
            transom,
            0.05,
            door,
            [100, 68, 54],
            shade([255, 205, 126], brightness),
          );
          panel(
            center - side,
            center + side,
            ground + transom,
            start - ground - transom,
            0.05,
            entry ? fan : bronze,
            entry ? gold : dark,
            entry ? [255, 222, 143] : [104, 90, 83],
          );
          for (const [edge, inside] of [
            [left, center - side],
            [right, center + side],
          ]) {
            const p = Math.min(edge, inside),
              q = Math.max(edge, inside);
            panel(
              p,
              q,
              ground,
              start - ground,
              outset,
              stone,
              [76, 65, 65],
              [152, 135, 121],
            );
            panel(
              inside,
              inside,
              ground,
              start - ground,
              edge === left ? outset : 0,
              solid,
              [47, 39, 44],
              gold,
              edge === left ? 0 : outset,
            );
          }
          panel(
            left,
            right,
            start - 0.22,
            0.22,
            outset + 0.01,
            solid,
            [49, 46, 50],
            [205, 173, 118],
          );
          if (column % 2) {
            panel(
              left - 0.1,
              left + 0.1,
              ground + 2.1,
              1.8,
              outset + 0.02,
              solid,
              gold,
              [255, 252, 214],
            );
          }
        }

        // Recess each ribbon of glazing between two reveals. Split each pier
        // at floor levels so the warm uplights decay continuously up the wall.
        panel(
          a,
          a,
          start,
          roof - start,
          outset,
          solid,
          [30, 34, 47],
          [22, 28, 43],
          0,
        );
        panel(
          b,
          b,
          start,
          roof - start,
          0,
          solid,
          [62, 60, 70],
          [38, 46, 62],
          outset,
        );
        function limestone(h: number): Ink {
          const light =
            fixture * Math.exp(-(h - start) / 11) * (far ? 0 : lobby ? 1 : 0.4);
          const blue = tower
            ? 41 * Math.exp(-Math.abs(h - 32) / 20) * Math.cos(center / 19)
            : 0;
          return shade(
            [
              56 + 94 * light + blue,
              68 + 57 * light + blue * 0.6,
              94 + 17 * light + blue,
            ],
            stoneLight,
          );
        }
        for (let row = bands; row < floors; row++) {
          const y = ground + row * floor;
          const low = limestone(y),
            high = limestone(y + floor);
          panel(left, a, y, floor, outset, stone, low, high);
          panel(b, right, y, floor, outset, stone, low, high);
          const office = occupancy[row],
            lit = rooms.nextFloat01() < office.lit;
          const glass = lit
            ? shade(office.lamp, rooms.nextRange(0.55, 1.15) * (far ? 0.71 : 1))
            : shade(dark, rooms.nextRange(0.8, 1.46));
          panel(a, b, y, 2.21, 0, Math.floor(rooms.nextRange(0, 8)), glass);
          panel(
            a,
            b,
            y + 2.21,
            floor - 2.21,
            0,
            tower ? bronze : stone,
            tower ? [45, 54, 74] : low,
            tower ? [28, 38, 57] : high,
          );
        }
      }
      panel(
        -span / 2,
        span / 2,
        roof - 0.31,
        0.31,
        0.38,
        solid,
        [40, 42, 59],
        [142, 150, 172],
      );
    }
    const slate: Ink = [32, 43, 62];
    quad(
      cx - width / 2 - outset,
      roof,
      front + outset,
      width + 2 * outset,
      0,
      0,
      solid,
      slate,
      slate,
      depth + 2 * outset,
    );
  }

  block(0, -18, 34, 55, 5, 53, "tower");
  block(0, -21, 30, 49, 195.8, 9, "tower");
  block(0, -24, 26, 43, 228.2, 2, "tower");
  for (const sign of [-1, 1]) {
    block(23 * sign, -22, 12, 43, 5, 11, "tower");
    block(41 * sign, 12, 16, 30, 5, 11, "shops");
    block(42 * sign, 48, 18, 32, 5, 8, "shops");
    block(45 * sign, 46, 14, 28, 33.8, 2, "shops");
    block(62 * sign, -40, 27, 32, 5, 21, "distant");
    block(80 * sign, -78, 37, 42, 5, 43, "distant");
  }
  const geometry = new BufferGeometry({
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  });
  parent.add(
    new Renderable(
      geometry,
      new UnlitMaterial({ vertexColors: true, map: facadeAtlas() }),
    ),
  );
}
