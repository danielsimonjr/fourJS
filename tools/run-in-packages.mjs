/**
 * Run a command or Bun script in library packages (RFC 0006). See tools/README.md.
 * Root test and coverage scripts put their commands before user options.
 * An explicit -- separates arguments intended only for the child process.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { workspacePackages } from "./workspace-packages.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

function parseOptions(argv) {
  let concurrency = 1;
  let selector, shard, script;
  let list = false;
  const command = [];
  const boundary = argv.indexOf("--");
  const childArgs = boundary < 0 ? [] : argv.slice(boundary + 1);
  const args = boundary < 0 ? argv : argv.slice(0, boundary);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--list") {
      list = true;
    } else if (arg.startsWith("--package=")) {
      if (selector !== undefined) throw Error("Select one package.");
      selector = arg.slice("--package=".length);
      if (!selector) throw Error("Expected --package=<folder-or-name>.");
    } else if (arg.startsWith("--shard=")) {
      if (shard) throw Error("Select one shard.");
      const match = /^--shard=(\d+)\/(\d+)$/.exec(arg);
      if (!match) throw Error("Expected --shard=index/count.");
      const index = Number(match[1]),
        count = Number(match[2]);
      if (index < 1 || index > count || !Number.isSafeInteger(count))
        throw Error("Shard index must be between one and the shard count.");
      shard = { index, count };
    } else if (arg === "--sequential") {
      concurrency = 1;
    } else if (arg === "--concurrency" || arg.startsWith("--concurrency=")) {
      const value =
        arg === "--concurrency"
          ? args[++i]
          : arg.slice("--concurrency=".length);
      concurrency = Number(value);
      if (!Number.isSafeInteger(concurrency) || concurrency < 1)
        throw Error("Expected a positive integer for --concurrency.");
    } else if (arg === "--script") {
      if (script) throw Error("Select one script.");
      script = args[++i];
      if (!script || script.startsWith("-"))
        throw Error("Expected --script <name>.");
    } else if (/^--(?:package|shard|list|script|sequential)(?:=|$)/.test(arg)) {
      throw Error(
        "Invalid runner option " + arg + ". Use -- before child flags.",
      );
    } else {
      command.push(arg);
    }
  }

  if (script && command.length) throw Error("Pass script arguments after --.");
  if (script) command.push("bun", "run", "--silent", script);
  if ((!list && !command.length) || command[0]?.startsWith("-"))
    throw Error("Expected a command, --script <name> or --list.");
  return {
    list,
    selector,
    shard,
    concurrency,
    command: command.concat(childArgs),
  };
}

function selectPackages(packages, { selector, shard }) {
  let target;
  if (selector) {
    const matches = packages.filter(
      ({ name, manifest }) => selector === name || selector === manifest.name,
    );
    if (matches.length === 0)
      throw Error(
        "Unknown package " + selector + ". Run with --list to see folders.",
      );
    if (matches.length > 1) throw Error("Ambiguous package " + selector);
    target = matches[0];
  }
  // Apply the shard to the full ordered list, even with a package filter.
  const selected = packages.filter(
    (pkg, i) =>
      (!shard || i % shard.count === shard.index - 1) &&
      (!target || target === pkg),
  );
  if (selected.length === 0) throw Error("No workspace packages selected.");
  return selected;
}

function runnerArgs({ manifest }, command, args) {
  if (process.env.RUNNER_ENVIRONMENT !== "self-hosted") return args;
  const direct = command === "vitest" && args[0] === "run";
  const script =
    command === "bun" &&
    args[0] === "run" &&
    args[1] === "--silent" &&
    args[2] === "test" &&
    manifest.scripts?.test === "vitest run --passWithNoTests";
  if (!direct && !script) return args;

  // Several package sweeps and other repositories share a self-hosted CPU.
  const result = [...args];
  const add = (name, value) => {
    if (!result.some((arg) => arg === name || arg.startsWith(name + "=")))
      result.push(name + "=" + value);
  };
  if (!process.env.VITEST_MAX_WORKERS) add("--maxWorkers", 4);
  if (script) {
    // Functional tests can exceed the 5 s default under shared CPU load.
    add("--testTimeout", 30000);
    add("--hookTimeout", 30000);
  }
  return result;
}

function runOne(pkg, [command, ...originalArgs]) {
  const { name, dir } = pkg;
  const args = runnerArgs(pkg, command, originalArgs);
  console.log("\n▸ " + name);
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: dir,
      stdio: "inherit",
      shell: false,
    });
    child.on("error", (error) => {
      console.error(error);
      resolve(1);
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const packages = selectPackages(workspacePackages(root), options);
  if (options.list) {
    for (const pkg of packages) console.log(pkg.name);
    return;
  }

  let next = 0;
  let failure = 0;
  const workers = Array.from(
    { length: Math.min(options.concurrency, packages.length) },
    async () => {
      while (next < packages.length) {
        const code = await runOne(packages[next++], options.command);
        if (code !== 0 && failure === 0) failure = code;
      }
    },
  );
  await Promise.all(workers);
  process.exitCode = failure;
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
