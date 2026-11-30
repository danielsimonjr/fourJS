// CCITT T.4 terminating and makeup codewords, in run-length order.
const termW =
  "00110101,000111,0111,1000,1011,1100,1110,1111,10011,10100,00111,01000,001000,000011,110100,110101,101010,101011,0100111,0001100,0001000,0010111,0000011,0000100,0101000,0101011,0010011,0100100,0011000,00000010,00000011,00011010,00011011,00010010,00010011,00010100,00010101,00010110,00010111,00101000,00101001,00101010,00101011,00101100,00101101,00000100,00000101,00001010,00001011,01010010,01010011,01010100,01010101,00100100,00100101,01011000,01011001,01011010,01011011,01001010,01001011,00110010,00110011,00110100".split(
    ",",
  );
const termB =
  "0000110111,010,11,10,011,0011,0010,00011,000101,000100,0000100,0000101,0000111,00000100,00000111,000011000,0000010111,0000011000,0000001000,00001100111,00001101000,00001101100,00000110111,00000101000,00000010111,00000011000,000011001010,000011001011,000011001100,000011001101,000001101000,000001101001,000001101010,000001101011,000011010010,000011010011,000011010100,000011010101,000011010110,000011010111,000001101100,000001101101,000011011010,000011011011,000001010100,000001010101,000001010110,000001010111,000001100100,000001100101,000001010010,000001010011,000000100100,000000110111,000000111000,000000100111,000000101000,000001011000,000001011001,000000101011,000000101100,000001011010,000001100110,000001100111".split(
    ",",
  );
const makeW =
  "11011,10010,010111,0110111,00110110,00110111,01100100,01100101,01101000,01100111,011001100,011001101,011010010,011010011,011010100,011010101,011010110,011010111,011011000,011011001,011011010,011011011,010011000,010011001,010011010,011000,010011011".split(
    ",",
  );
const makeB =
  "0000001111,000011001000,000011001001,000001011011,000000110011,000000110100,000000110101,0000001101100,0000001101101,0000001001010,0000001001011,0000001001100,0000001001101,0000001110010,0000001110011,0000001110100,0000001110101,0000001110110,0000001110111,0000001010010,0000001010011,0000001010100,0000001010101,0000001011010,0000001011011,0000001100100,0000001100101".split(
    ",",
  );
const makeA =
  "00000001000,00000001100,00000001101,000000010010,000000010011,000000010100,000000010101,000000010110,000000010111,000000011100,000000011101,000000011110,000000011111".split(
    ",",
  );

function faxTable(terminal: string[], makeup: string[]) {
  const codes = new Map<number, number>();
  for (const [i, word] of [...terminal, ...makeup, ...makeA].entries())
    codes.set(Number.parseInt("1" + word, 2), i < 64 ? i : (i - 63) * 64);
  return codes;
}
const tables = [faxTable(termW, makeW), faxTable(termB, makeB)];
const modes = new Map(
  [
    ["1", 0],
    ["011", 1],
    ["010", -1],
    ["000011", 2],
    ["000010", -2],
    ["0000011", 3],
    ["0000010", -3],
    ["001", 4],
    ["0001", 5],
  ].map(([key, value]) => [
    Number.parseInt("1" + String(key), 2),
    Number(value),
  ]),
);

/** Decode bounded CCITT RLE, Group 3 or Group 4 scanlines into MSB-first packed pixels. */
export function decodeTiffFax(
  input: Uint8Array,
  width: number,
  height: number,
  compression: number,
  fillOrder: number,
  options: number,
): Uint8Array {
  if (
    (compression === 3 && (options & ~5) !== 0) ||
    (compression === 4 && options !== 0)
  )
    throw new RangeError("Unsupported TIFF fax options.");
  let bit = 0;
  const stride = Math.ceil(width / 8),
    data = new Uint8Array(stride * height);
  let reference: number[] = [];
  function readBit() {
    if (bit >= input.length * 8)
      throw new RangeError("Truncated TIFF fax data.");
    const index = bit++;
    return (
      (input[Math.floor(index / 8)] >>>
        (fillOrder === 1 ? 7 - (index % 8) : index % 8)) &
      1
    );
  }
  function symbol(table: Map<number, number>, limit: number) {
    let code = 1;
    for (let i = 0; i < limit; i++) {
      code = 2 * code + readBit();
      const result = table.get(code);
      if (result !== undefined) return result;
    }
    throw new RangeError("Invalid TIFF fax codeword.");
  }
  function run(color: number) {
    let total = 0;
    for (;;) {
      const part = symbol(tables[color], 13);
      total += part;
      if (total > width) throw new RangeError("TIFF fax run exceeds width.");
      if (part < 64) return total;
    }
  }
  for (let y = 0; y < height; y++) {
    let twoDimensional = compression === 4;
    if (compression === 3) {
      let zeros = 0;
      while (readBit() === 0) zeros++;
      if (zeros < 11) throw new RangeError("Missing TIFF Group 3 end-of-line.");
      twoDimensional = Boolean(options & 1) && readBit() === 0;
    }
    const changes: number[] = [];
    let x = 0,
      color = 0,
      cursor = 0,
      started = false;
    function emit(end: number, toggle: boolean) {
      if (changes.length > width + 2)
        throw new RangeError("Too many TIFF fax transitions in one row.");
      if (end < x || end > width)
        throw new RangeError("Invalid TIFF fax transition.");
      if (color)
        for (let i = x; i < end; i++)
          data[y * stride + Math.floor(i / 8)] |= 128 >>> (i % 8);
      x = end;
      if (toggle) {
        changes.push(x);
        color ^= 1;
      }
    }
    while (x < width) {
      if (!twoDimensional) {
        emit(x + run(color), true);
        continue;
      }
      while (
        cursor < reference.length &&
        (started ? reference[cursor] <= x : reference[cursor] < x)
      )
        cursor++;
      // Reference transitions alternate white-to-black and black-to-white.
      // b1 is the next transition into the opposite color; b2 follows it.
      const i = cursor + ((cursor % 2) ^ color);
      const b1 = reference[i] ?? width,
        b2 = reference[i + 1] ?? width;
      const mode = symbol(modes, 7);
      if (mode === 5) emit(b2, false);
      else if (mode === 4) {
        emit(x + run(color), true);
        emit(x + run(color), true);
      } else emit(b1 + mode, true);
      started = true;
    }
    if (compression === 2) bit = Math.ceil(bit / 8) * 8;
    reference = changes;
  }
  return data;
}
