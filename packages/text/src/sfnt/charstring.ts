/*
 * Runs Type 2 charstrings, the glyph programs of CFF and CFF2.
 *
 * Portions are from opentype.js, Copyright (c) 2020 Frederik De Bleser. See
 * ../../OPENTYPE-LICENSE.
 */
import type { CffIndex } from "./cff-data.js";
import { Cursor } from "./cursor.js";
import type { OpenTypePathCommand } from "./outline.js";
import type { WorkBudget } from "./work-budget.js";

/** What a Type 2 charstring needs from its font. */
export interface CharstringContext {
  /** The CFF major version. Version 2 adds `blend` and has no `endchar`. */
  readonly version: number;
  readonly globalSubroutines: CffIndex;
  readonly localSubroutines: CffIndex | undefined;
  readonly budget: WorkBudget;
  /** The item variation data that `blend` uses until `vsindex` changes it. */
  readonly variationIndex: number;
  /** The number of variation regions in one item variation data. */
  regionCount(variationIndex: number): number;
  /** The outline of a Standard Encoding character, for accented characters. */
  standardCharacter(code: number): readonly OpenTypePathCommand[];
}

/** Type 2 allows ten nested subroutine calls. */
const MAXIMUM_CALL_DEPTH = 10;

/** The CFF2 stack limit. Version 1 allows 48. */
const MAXIMUM_STACK = 513;

function subroutineBias(count: number): number {
  return count < 1240 ? 107 : count < 33900 ? 1131 : 32768;
}

/** Runs one Type 2 charstring and records the outline it draws. */
class CharstringMachine {
  readonly commands: OpenTypePathCommand[] = [];
  readonly #context: CharstringContext;
  #stack: number[] = [];
  #x = 0;
  #y = 0;
  #open = false;
  #stemCount = 0;
  /** Whether an operator has already taken the optional glyph width. */
  #widthTaken: boolean;
  #variationIndex: number;

  constructor(context: CharstringContext) {
    this.#context = context;
    this.#widthTaken = context.version > 1;
    this.#variationIndex = context.variationIndex;
  }

  /**
   * Runs a charstring or subroutine.
   *
   * @returns `true` when the glyph has ended.
   */
  run(code: DataView, depth: number): boolean {
    this.#context.budget.spend(code.byteLength + 1);
    const cursor = new Cursor(code);
    while (!cursor.atEnd) {
      const byte = cursor.u8();
      if (byte >= 32 || byte === 28) {
        this.#push(this.#readNumber(cursor, byte));
        continue;
      }
      switch (byte) {
        case 1: // hstem
        case 3: // vstem
        case 18: // hstemhm
        case 23: // vstemhm
          this.#countStems();
          break;
        case 19: // hintmask
        case 20: // cntrmask
          this.#countStems();
          this.#skip(cursor, code, (this.#stemCount + 7) >> 3);
          break;
        case 10: // callsubr
          if (this.#call(this.#context.localSubroutines, depth)) return true;
          break;
        case 29: // callgsubr
          if (this.#call(this.#context.globalSubroutines, depth)) return true;
          break;
        case 11: // return
          this.#requireVersion(1, byte);
          return false;
        case 14: // endchar
          this.#requireVersion(1, byte);
          this.#endCharacter();
          return true;
        case 15: // vsindex
          this.#requireVersion(2, byte);
          this.#variationIndex = this.#pop();
          this.#stack = [];
          break;
        case 16: // blend
          this.#requireVersion(2, byte);
          this.#blend();
          break;
        case 12:
          this.#flex(cursor.u8());
          break;
        default:
          this.#draw(byte);
      }
    }
    return false;
  }

  close(): void {
    if (this.#open) this.commands.push({ type: "Z" });
    this.#open = false;
  }

  #readNumber(cursor: Cursor, first: number): number {
    if (first === 28) return cursor.i16();
    if (first <= 246) return first - 139;
    if (first <= 250) return (first - 247) * 256 + cursor.u8() + 108;
    if (first <= 254) return -(first - 251) * 256 - cursor.u8() - 108;
    return cursor.i32() / 65536;
  }

  #skip(cursor: Cursor, code: DataView, bytes: number): void {
    cursor.position += bytes;
    if (cursor.position > code.byteLength) {
      throw new Error("A charstring hint mask is cut short");
    }
  }

  #requireVersion(version: number, operator: number): void {
    if (Math.min(this.#context.version, 2) !== version) {
      throw new Error(
        `Charstring operator ${operator} is not allowed in CFF${this.#context.version}`,
      );
    }
  }

  #push(value: number): void {
    if (this.#stack.length === MAXIMUM_STACK) {
      throw new Error("A charstring has too many operands");
    }
    this.#stack.push(value);
  }

  #pop(): number {
    const value = this.#stack.pop();
    if (value === undefined) {
      throw new Error("A charstring operator lacks an operand");
    }
    return value;
  }

  /**
   * Takes the operands of an operator that clears the stack. The first such
   * operator may have the glyph width before its operands. The `hmtx` table
   * holds the width as well, so it is dropped here.
   */
  #take(hasWidth: (count: number) => boolean): number[] {
    const operands = this.#stack;
    this.#stack = [];
    if (!this.#widthTaken && hasWidth(operands.length)) operands.shift();
    this.#widthTaken = true;
    return operands;
  }

  #countStems(): void {
    this.#stemCount += this.#take((count) => count % 2 === 1).length >> 1;
  }

  #call(subroutines: CffIndex | undefined, depth: number): boolean {
    if (!subroutines) {
      throw new Error("A charstring calls a subroutine the font lacks");
    }
    if (depth === MAXIMUM_CALL_DEPTH) {
      throw new Error("Charstring subroutines are nested too deeply");
    }
    const number = this.#pop() + subroutineBias(subroutines.count);
    return this.run(subroutines.item(number), depth + 1);
  }

  /**
   * Keeps the default values of a blend and drops the change for each region.
   * All region weights are zero at the default instance.
   */
  #blend(): void {
    const count = this.#pop();
    const deltas = count * this.#context.regionCount(this.#variationIndex);
    if (
      !Number.isInteger(count) ||
      count < 0 ||
      count + deltas > this.#stack.length
    ) {
      throw new Error("A charstring blend has invalid operands");
    }
    this.#stack.length -= deltas;
  }

  #endCharacter(): void {
    const operands = this.#take((count) => count === 1 || count === 5);
    if (operands.length >= 4) {
      const [dx, dy, base, accent] = operands.slice(-4);
      for (const command of this.#context.standardCharacter(base)) {
        this.commands.push(command);
      }
      for (const command of this.#context.standardCharacter(accent)) {
        this.commands.push(moveCommand(command, dx, dy));
      }
    }
  }

  #moveTo(dx: number, dy: number): void {
    this.close();
    this.#x += dx;
    this.#y += dy;
    this.commands.push({ type: "M", x: this.#x, y: this.#y });
    this.#open = true;
  }

  /** Some fonts draw before their first move. Their contour starts at the current point. */
  #start(): void {
    if (!this.#open) this.#moveTo(0, 0);
  }

  #lineTo(dx: number, dy: number): void {
    this.#start();
    this.#x += dx;
    this.#y += dy;
    this.commands.push({ type: "L", x: this.#x, y: this.#y });
  }

  #curveTo(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x: number,
    y: number,
  ): void {
    this.commands.push({ type: "C", x1, y1, x2, y2, x, y });
    this.#x = x;
    this.#y = y;
  }

  /** Adds a curve whose points are each given relative to the one before. */
  #curveBy(
    dx1: number,
    dy1: number,
    dx2: number,
    dy2: number,
    dx3: number,
    dy3: number,
  ): void {
    this.#start();
    const x1 = this.#x + dx1;
    const y1 = this.#y + dy1;
    const x2 = x1 + dx2;
    const y2 = y1 + dy2;
    this.#curveTo(x1, y1, x2, y2, x2 + dx3, y2 + dy3);
  }

  /** Runs a move, line or curve operator. */
  #draw(operator: number): void {
    switch (operator) {
      case 21: {
        const [dx, dy] = this.#operands(operator, 2, (count) => count > 2);
        this.#moveTo(dx, dy);
        return;
      }
      case 22: {
        const [dx] = this.#operands(operator, 1, (count) => count > 1);
        this.#moveTo(dx, 0);
        return;
      }
      case 4: {
        const [dy] = this.#operands(operator, 1, (count) => count > 1);
        this.#moveTo(0, dy);
        return;
      }
    }
    const d = this.#take(() => false);
    const count = d.length;
    const check = (allowed: boolean): void => {
      if (!allowed) {
        throw new Error(
          `Charstring operator ${operator} cannot take ${count} operands`,
        );
      }
    };
    let at = 0;
    switch (operator) {
      case 5: // rlineto
        check(count % 2 === 0);
        for (; at < count; at += 2) this.#lineTo(d[at], d[at + 1]);
        return;
      case 6: // hlineto
      case 7: // vlineto
        for (; at < count; at += 1) {
          if ((at % 2 === 0) === (operator === 6)) this.#lineTo(d[at], 0);
          else this.#lineTo(0, d[at]);
        }
        return;
      case 8: // rrcurveto
        check(count % 6 === 0);
        for (; at < count; at += 6) this.#curveAt(d, at);
        return;
      case 24: // rcurveline
        check(count % 6 === 2);
        for (; at < count - 2; at += 6) this.#curveAt(d, at);
        this.#lineTo(d[at], d[at + 1]);
        return;
      case 25: // rlinecurve
        check(count >= 6 && count % 2 === 0);
        for (; at < count - 6; at += 2) this.#lineTo(d[at], d[at + 1]);
        this.#curveAt(d, at);
        return;
      case 26: // vvcurveto
      case 27: {
        // hhcurveto. The first curve may also move across its main direction.
        check(count % 4 < 2);
        let across = count % 4 === 1 ? d[at++] : 0;
        for (; at < count; at += 4) {
          if (operator === 26) {
            this.#curveBy(across, d[at], d[at + 1], d[at + 2], 0, d[at + 3]);
          } else {
            this.#curveBy(d[at], across, d[at + 1], d[at + 2], d[at + 3], 0);
          }
          across = 0;
        }
        return;
      }
      case 30: // vhcurveto
      case 31: {
        // hvcurveto. Tangents alternate between the axes. The last curve may
        // end off axis.
        check(count % 4 < 2);
        let horizontal = operator === 31;
        for (; at + 4 <= count; at += 4) {
          const extra = count - at === 5 ? d[at + 4] : 0;
          if (horizontal) {
            this.#curveBy(d[at], 0, d[at + 1], d[at + 2], extra, d[at + 3]);
          } else {
            this.#curveBy(0, d[at], d[at + 1], d[at + 2], d[at + 3], extra);
          }
          horizontal = !horizontal;
        }
        return;
      }
      default:
        throw new Error(`Charstring operator ${operator} is not supported`);
    }
  }

  #curveAt(d: readonly number[], at: number): void {
    this.#curveBy(d[at], d[at + 1], d[at + 2], d[at + 3], d[at + 4], d[at + 5]);
  }

  /** The last `count` operands of an operator with a fixed number of them. */
  #operands(
    operator: number,
    count: number,
    hasWidth: (count: number) => boolean = () => false,
  ): number[] {
    const operands = this.#take(hasWidth);
    if (operands.length < count) {
      throw new Error(`Charstring operator ${operator} lacks operands`);
    }
    return operands.slice(-count);
  }

  /** Runs an operator after the escape byte 12. All supported ones are flexes: two joined curves. */
  #flex(operator: number): void {
    switch (operator) {
      case 0: // dotsection, a hint that no longer has an effect
        this.#stack = [];
        return;
      case 34: {
        // hflex. The curves leave and reach the same height horizontally.
        const d = this.#operands(operator, 7);
        const y = this.#y;
        this.#curveBy(d[0], 0, d[1], d[2], d[3], 0);
        const x1 = this.#x + d[4];
        const x2 = x1 + d[5];
        this.#curveTo(x1, this.#y, x2, y, x2 + d[6], y);
        return;
      }
      case 35: {
        // flex. The last operand is the flex depth, which is only a hint.
        const d = this.#operands(operator, 13);
        this.#curveAt(d, 0);
        this.#curveAt(d, 6);
        return;
      }
      case 36: {
        // hflex1. The curves start and end at the same height.
        const d = this.#operands(operator, 9);
        const y = this.#y;
        this.#curveBy(d[0], d[1], d[2], d[3], d[4], 0);
        const x1 = this.#x + d[5];
        const x2 = x1 + d[6];
        this.#curveTo(x1, this.#y, x2, this.#y + d[7], x2 + d[8], y);
        return;
      }
      case 37: {
        // flex1. The end shares one coordinate with the start: y when the
        // curves are wider than they are high, otherwise x.
        const d = this.#operands(operator, 11);
        const [x, y] = [this.#x, this.#y];
        this.#curveAt(d, 0);
        const x1 = this.#x + d[6];
        const y1 = this.#y + d[7];
        const x2 = x1 + d[8];
        const y2 = y1 + d[9];
        if (Math.abs(x2 - x) > Math.abs(y2 - y)) {
          this.#curveTo(x1, y1, x2, y2, x2 + d[10], y);
        } else {
          this.#curveTo(x1, y1, x2, y2, x, y2 + d[10]);
        }
        return;
      }
      default:
        throw new Error(`Charstring operator 12 ${operator} is not supported`);
    }
  }
}

/** Moves a command by (dx, dy). */
function moveCommand(
  command: OpenTypePathCommand,
  dx: number,
  dy: number,
): OpenTypePathCommand {
  return mapCommand(command, (x, y) => [x + dx, y + dy]);
}

/** Applies `map` to every point of a command. */
export function mapCommand(
  command: OpenTypePathCommand,
  map: (x: number, y: number) => readonly [number, number],
): OpenTypePathCommand {
  if (command.type === "Z") return command;
  const [x, y] = map(command.x, command.y);
  if (command.type === "M" || command.type === "L") {
    return { type: command.type, x, y };
  }
  const [x1, y1] = map(command.x1, command.y1);
  if (command.type === "Q") return { type: "Q", x1, y1, x, y };
  const [x2, y2] = map(command.x2, command.y2);
  return { type: "C", x1, y1, x2, y2, x, y };
}

/** Decodes a Type 2 charstring into path commands in font units. */
export function runCharstring(
  code: DataView,
  context: CharstringContext,
): OpenTypePathCommand[] {
  const machine = new CharstringMachine(context);
  machine.run(code, 0);
  machine.close();
  return machine.commands;
}
