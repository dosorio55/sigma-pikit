import { basename } from "node:path";
import { stripVTControlCharacters } from "node:util";

export const labelKind = "sigma-tool-label";

export type Activity = { text?: string; sketch?: string; failed?: number };
export type SavedLabel = { toolCallId: string; text: string; cost?: number };
type Action = { text: string; group?: string };
type Inspection = { actions: Action[]; unknown: number };

const empty = (): Inspection => ({ actions: [], unknown: 0 });
const search = (text = "Search files"): Action => ({ text, group: "Search files" });
const setup = new Set(["cd", "pwd", "export", "set", "printf", "echo", "true", ":"]);
const filters = new Set(["head", "tail", "cut", "sort", "uniq", "wc", "tr"]);
const gitActions: Record<string, string> = {
  status: "Check Git status", diff: "Inspect Git changes", log: "Read Git history", show: "Inspect Git object",
  "rev-parse": "Resolve Git revision or path", "ls-files": "List tracked files", grep: "Search tracked files",
  add: "Stage files", commit: "Commit changes", push: "Push Git changes", fetch: "Fetch Git refs",
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function plainLine(value: string): string {
  return stripVTControlCharacters(value).replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
}

function short(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const text = plainLine(value);
  return text.length > 44 ? `${text.slice(0, 43)}…` : text;
}

function file(value: unknown): string {
  return typeof value === "string" && value ? short(basename(value)) : "";
}

function shellParts(command: string) {
  const tokens = /'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\\[\s\S]|&&|\|\||<<-?|>>|[()<>;&|\n]|[ \t\r]+|[^'"\\()<>;&|\s]+/gy;
  const parts: { words: string[]; piped: boolean }[] = [];
  let words: string[] = [];
  let word = "";
  let piped = false;
  let opaque = false;
  let dynamic = false;
  let offset = 0;

  function finishWord() {
    if (word) {
      words.push(word);
      word = "";
    }
  }

  function finishPart() {
    finishWord();
    if (words.length) {
      parts.push({ words, piped });
      words = [];
    }
  }

  for (const match of command.matchAll(tokens)) {
    const token = match[0];
    offset += token.length;
    if (/^[()&]$/.test(token) || (!/^["'\\]/.test(token) && token.includes("`"))) {
      opaque = true;
      words = [];
      word = "";
      break;
    }
    if (token.startsWith("<<")) {
      finishPart();
      opaque = true;
      break;
    }
    if ([";", "\n", "&&", "||", "|"].includes(token)) {
      finishPart();
      piped = token === "|";
    } else if (token === ">" || token === ">>" || token === "<") {
      finishWord();
      words.push(token);
    } else if (/^[ \t\r]+$/.test(token)) {
      finishWord();
    } else if (token !== "\\\n") {
      dynamic ||= token.startsWith('"') && /\$\(|`/.test(token);
      word += /^["']/.test(token) ? token.slice(1, -1) : token.replace(/^\\/, "");
    }
  }

  if (offset < command.length && !opaque) {
    words = [];
    word = "";
    opaque = true;
  }
  finishPart();
  return { parts, opaque: opaque || dynamic };
}

function shellAction(words: string[], piped: boolean): Action | "setup" | undefined {
  let start = 0;
  while (/^[A-Za-z_]\w*=/.test(words[start] ?? "")) {
    if (/[$`]/.test(words[start])) {
      return;
    }
    start++;
  }
  const name = basename(words[start] ?? "");
  const args = words.slice(start + 1);
  const output = args.findIndex((arg) => arg === ">" || arg === ">>");
  if (!name || setup.has(name)) {
    return "setup";
  }
  if (name === "cat" && output !== -1) {
    const target = file(args[output + 1]);
    return { text: target ? `Write ${target}` : "Write file" };
  }
  if (piped && filters.has(name) && output === -1 && !args.some((arg) => /^(-i|--in-place)/.test(arg))) {
    return "setup";
  }
  if (name === "rg" || name === "grep") {
    if (args.includes("--files")) {
      return { text: "Find files" };
    }
    const fixed = args.findIndex((arg) => arg === "-F" || arg === "--fixed-strings");
    const literal = args[fixed + 1];
    if (fixed >= 0 && args.slice(0, fixed).every((arg) => /^(-[inl]+|--hidden|--no-ignore|--files-with-matches)$/.test(arg)) &&
        literal && /^[\p{L}\p{N}][\p{L}\p{N} ._:-]{0,43}$/u.test(literal)) {
      const filesOnly = args.some((arg) => /^(-[in]*l[in]*|--files-with-matches)$/.test(arg));
      return search(`${filesOnly ? "Find files containing" : "Search for"} “${literal}”`);
    }
    return search();
  }
  if (name === "git") {
    let index = 0;
    while (args[index] === "-C" || args[index] === "-c") {
      index += 2;
    }
    const subcommand = args[index];
    if (subcommand === "diff" && args.slice(index + 1).includes("--check")) {
      return { text: "Check diff whitespace" };
    }
    if (Object.hasOwn(gitActions, subcommand)) {
      return subcommand === "grep" ? search(gitActions[subcommand]) : { text: gitActions[subcommand] };
    }
  }
  if (name === "node" && args.includes("--test")) {
    const target = file(args.find((arg) => /\.(?:[cm]?[jt]sx?)$/.test(arg)));
    return { text: target ? `Run tests in ${target}` : "Run Node tests" };
  }
  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    const script = args[0] === "run" ? args[1] : args[0];
    if (script === "test" || (args[0] === "exec" && args[1] === "ng" && args[2] === "test")) {
      return { text: "Run project tests" };
    }
    if (["check", "typecheck", "lint", "build"].includes(script)) {
      return { text: script === "build" ? "Build project" : `Run project ${script === "check" ? "checks" : script}` };
    }
  }
  if (["ls", "find", "fd"].includes(name)) {
    return { text: "Find files" };
  }
  if (["cat", "nl", "head", "tail", "bat"].includes(name) && args.some((arg) => !arg.startsWith("-"))) {
    const target = file(args.at(-1));
    return { text: target && !/[$`]/.test(target) ? `Read ${target}` : "Read files" };
  }
  if (["cp", "mv", "rm", "rmdir", "mkdir", "mktemp", "touch"].includes(name)) {
    const labels: Record<string, string> = {
      cp: "Copy files", mv: "Move files", rm: "Remove files", rmdir: "Remove directories",
      mkdir: "Create directories", mktemp: "Create temporary path", touch: "Touch files",
    };
    return { text: labels[name] };
  }
}

function inspect(name: string, args: unknown): Inspection {
  const input = object(args);
  if (name === "bash" && typeof input.command === "string" && input.command.length <= 8_000) {
    const { parts, opaque } = shellParts(input.command);
    const result = empty();
    result.unknown = Number(opaque);
    for (const { words, piped } of parts) {
      if (["if", "for", "while", "until", "case", "function", "{", "else"].includes(words[0])) {
        result.unknown++;
        break;
      }
      const action = shellAction(words, piped);
      if (action && action !== "setup") {
        result.actions.push(action);
      } else if (!action) {
        result.unknown++;
      }
    }
    return result;
  }

  const target = file(input.path ?? input.file_path);
  if (["read", "edit", "write"].includes(name) && target) {
    const verb = name === "read" ? "Read" : name === "edit" ? "Edit" : "Write";
    return { actions: [{ text: `${verb} ${target}` }], unknown: 0 };
  }
  if (["ffgrep", "grep"].includes(name)) {
    const pattern = short(input.pattern);
    return { actions: [search(pattern ? `Search for “${pattern}”` : undefined)], unknown: 0 };
  }
  if (["fffind", "find", "ls"].includes(name)) {
    return { actions: [{ text: "Find files" }], unknown: 0 };
  }
  return { actions: [], unknown: 1 };
}

// Only fixed vocabulary leaves the process; literals, paths, output and arbitrary identifiers do not.
const sketchWords = new Set((
  "hc herdr-app status list get read wait send terminal node python python3 powershell pnpm npm test build bash " +
  "git rg grep ls cat cp mv rm mkdir mktemp echo import require subprocess json stdin stdout loads dumps print " +
  "rows cols width height readFile writeFile readdir stat spawn execFile execSync assert puppeteer browser " +
  "launch screenshot fetch clipboard Get-Clipboard parse render compile open sleep curl awk sed tail head " +
  "connect newPage goto setContent evaluate save rename copy unlink link readlink diff check shell"
).split(" "));
const relevantPrograms = /(?:^|[\s;|])(?:node|python3?|powershell(?:\.exe)?|hc|herdr-app)(?=\s|$)/;
const sensitive = /(?:(?:^|[^a-z0-9])(?:token|secret|password|passwd|authorization|bearer|cookie|credentials?|api[_-]?key)(?=[^a-z0-9]|$)|(?:^|[\s/'"])(?:\.env|\.ssh|\.aws|\.netrc|\.npmrc)(?:\b|$))/i;

function safeSketch(command: string): string | undefined {
  if (command.length > 8_000 || sensitive.test(command) || !relevantPrograms.test(command)) {
    return;
  }
  const words = (command.match(/[A-Za-z][A-Za-z0-9-]*/g) ?? []).filter((word) => sketchWords.has(word));
  return words.length >= 3 ? words.slice(0, 70).join(" ") : undefined;
}

function summarize(actions: Action[], unknown: number): string | undefined {
  if (!actions.length) {
    return;
  }
  const groups = new Map<string, { first: string; count: number }>();
  for (const action of actions) {
    const key = action.group ?? action.text;
    const group = groups.get(key);
    if (group) {
      group.count++;
    } else {
      groups.set(key, { first: action.text, count: 1 });
    }
  }
  const labels = [...groups].slice(0, 2).map(([key, { first, count }]) => count > 1 ? `${key} ×${count}` : first);
  if (groups.size > 2 || unknown) {
    labels.push("more steps");
  }
  return labels.join(" · ");
}

function previewArgs(args: unknown): unknown {
  try {
    return typeof args === "string" ? JSON.parse(args) : undefined;
  } catch {
    return undefined;
  }
}

export function toolActivity(name: string, args?: unknown, details?: unknown, nested?: unknown): Activity {
  if (name !== "codemode") {
    const result = inspect(name, args);
    const command = object(args).command;
    return {
      text: summarize(result.actions, result.unknown),
      sketch: result.unknown && name === "bash" && typeof command === "string" ? safeSketch(command) : undefined,
    };
  }

  const history = object(nested);
  const preview = object(details).calls;
  const durable = Array.isArray(history.calls);
  const calls: unknown[] = durable ? history.calls as unknown[] : Array.isArray(preview) ? preview : [];
  const actions: Action[] = [];
  const sketches: string[] = [];
  let unknown = Number(history.complete === false);
  let failed = 0;

  for (const row of calls) {
    const call = object(row);
    if (typeof call.name !== "string") {
      continue;
    }
    const input = durable ? call.arguments : previewArgs(call.args);
    const result = inspect(call.name, input);
    actions.push(...result.actions);
    unknown += result.unknown;
    failed += Number(call.status === "error");
    const command = object(input).command;
    if (result.unknown && call.name === "bash" && typeof command === "string" && sketches.length < 3) {
      const sketch = safeSketch(command);
      if (sketch) {
        sketches.push(sketch);
      }
    }
  }
  return { text: summarize(actions, unknown), sketch: sketches.length ? sketches.join("\n") : undefined, failed };
}
