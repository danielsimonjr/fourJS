/** A JavaScript authoring frame. The line and column are one-based. */
export interface ShaderAuthorFrame {
  readonly fn: string;
  readonly file: string;
  /** Full script path or URL with query and fragment removed. */
  readonly source: string;
  readonly line: number;
  readonly column: number;
}

/** Captures an authoring stack or reads one captured previously by the host. */
export class ShaderStackTrace {
  readonly frames: readonly ShaderAuthorFrame[];

  constructor(source: Error | string = new Error()) {
    const frames: ShaderAuthorFrame[] = [];
    const stack = typeof source === "string" ? source : (source.stack ?? "");
    for (const line of stack.split("\n")) {
      const v8 = /^\s*at\s+(?:(.+?)\s+\((.+)\)|(.+))$/.exec(line);
      const firefox = !v8 && /^([^@]*)@(.+)$/.exec(line);
      const fn = v8?.[1] ?? (firefox ? firefox[1] : "");
      const location = v8?.[2] ?? v8?.[3] ?? (firefox ? firefox[2] : "");
      const parts = /^(.+):(\d+):(\d+)$/.exec(location);
      if (!parts) continue;
      const path = parts[1].split(/[?#]/, 1)[0];
      const file = path.slice(
        Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1,
      );
      if (
        /(?:^|[\\/])(?:packages[\\/]materials|@fourjs[\\/]materials)[\\/](?:src|dist)[\\/](?:node-material-builder|shader-diagnostics)\.(?:[cm]?js|ts)$/.test(
          path,
        ) ||
        /^(?:new ShaderStackTrace|(?:ShaderGraphBuilder|NodeMaterialBuilder|ShaderExpression)\..+)$/.test(
          fn,
        )
      )
        continue;
      frames.push({
        fn,
        file,
        source: path,
        line: Number(parts[2]),
        column: Number(parts[3]),
      });
    }
    this.frames = frames;
  }

  /** The first authoring frame, suitable for a concise diagnostic. */
  getLocation(): string {
    const first = this.frames[0];
    if (!first) return "[Unknown location]";
    return (
      (first.fn ? `"${first.fn}()" at ` : "") + `"${first.file}:${first.line}"`
    );
  }

  /** Formats the message followed by the captured authoring frames. */
  getError(message: string): string {
    return [
      message,
      ...this.frames.map(({ fn, file, line, column }) => {
        const location = `${file}:${line}:${column}`;
        return "    at " + (fn ? `${fn} (${location})` : location);
      }),
    ].join("\n");
  }
}

/** Graph validation failure, with the original node index and optional authoring trace. */
export class ShaderGraphError extends RangeError {
  constructor(
    message: string,
    readonly nodeId: number | null = null,
    readonly stackTrace: ShaderStackTrace | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ShaderGraphError";
  }
}
