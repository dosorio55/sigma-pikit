import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { initTheme, type ExtensionAPI, type Theme, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Text, visibleWidth } from "@earendil-works/pi-tui";
import toolDisplay from "./index.ts";

type Renderers = Pick<ToolDefinition, "renderShell" | "renderCall" | "renderResult">;
type Resolver = (name: string, next: () => Renderers) => Renderers;
type Context = Parameters<NonNullable<Renderers["renderResult"]>>[3];

const theme = {
  fg: (_color: string, text: string) => text,
  bg: (_color: string, text: string) => text,
  bold: (text: string) => text,
} as Theme;

function renderContext(args: Context["args"]) {
  return {
    args,
    state: {},
    toolCallId: "test",
    cwd: process.cwd(),
    invalidate() {},
    lastComponent: undefined,
    executionStarted: true,
    argsComplete: true,
    isPartial: false,
    expanded: false,
    showImages: false,
    isError: false,
    keyHint: () => "Ctrl+E to expand",
  } satisfies Context & { keyHint: () => string };
}

function testDirectory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "sigma-tool-display-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function loadToolDisplay(dir: string) {
  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  let resolve: Resolver | undefined;
  const commands = new Map<string, Command>();
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  try {
    toolDisplay({
      registerToolRenderer(value: Resolver) { resolve = value; },
      registerCommand(name: string, command: Command) { commands.set(name, command); },
    } as unknown as ExtensionAPI);
  } finally {
    if (previous === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = previous;
    }
  }
  assert.ok(resolve);
  return { resolve, commands };
}

test("restores the saved toggle across extension loads and leaves other renderers intact", async (t) => {
  const dir = testDirectory(t);
  const { resolve, commands } = loadToolDisplay(dir);
  const command = commands.get("sigma-tool-display");
  assert.ok(command);

  const render = () => new Text("next renderer");
  const next = { renderCall: render, renderResult: render };
  const messages: string[] = [];
  const ctx = {
    ui: { notify(message: string) { messages.push(message); } },
  } as unknown as Parameters<typeof command.handler>[1];

  assert.notEqual(resolve("edit", () => next), next);
  await command.handler("off", ctx);
  assert.equal(resolve("edit", () => next), next);
  assert.equal(resolve("write", () => next), next);
  assert.equal(loadToolDisplay(dir).resolve("edit", () => next), next);
  await command.handler("invalid", ctx);
  assert.equal(resolve("edit", () => next), next);
  await command.handler("on", ctx);
  assert.notEqual(resolve("write", () => next), next);
  assert.notEqual(loadToolDisplay(dir).resolve("write", () => next), next);
  await command.handler("", ctx);
  assert.match(messages.at(-1) ?? "", /display is on/);
});

test("keeps the native edit preview and errors, then replaces it with the applied diff", (t) => {
  const preview = new Text("native preview");
  const error = new Text("native error");
  const edit = loadToolDisplay(testDirectory(t)).resolve("edit", () => ({
    renderShell: "self",
    renderCall(_args, _theme, { state }) {
      state.hasNativePreview = true;
      return preview;
    },
    renderResult(_result, _options, _theme, { state }) {
      assert.equal(state.hasNativePreview, true);
      return error;
    },
  }));
  assert.equal(edit.renderShell, "self");
  assert.ok(edit.renderCall && edit.renderResult);

  const args = { path: "test.ts" };
  const ctx = renderContext(args);
  const call = edit.renderCall(args, theme, ctx);
  assert.match(call.render(80).join("\n"), /native preview/);

  const diff = ["-1 old", ...Array.from({ length: 19 }, (_, i) => `+${i + 1} new ${i + 1}`)].join("\n");
  const result = Object.freeze({ content: [], details: Object.freeze({ diff }) });
  const options = { expanded: false, isPartial: false };
  assert.equal(edit.renderResult(result, options, theme, { ...ctx, isError: true }), error);

  const settled = edit.renderResult(result, options, theme, ctx).render(80).join("\n");
  assert.match(settled, /edit test\.ts\s*\n +↳ diff \+19 −1 unified/);
  assert.match(settled, /4 more lines · Ctrl\+E to expand/);
  assert.deepEqual(call.render(80), []);
  assert.doesNotMatch(settled, /new 19/);

  const wide = stripVTControlCharacters(edit.renderResult(result, options, theme, ctx).render(140).join("\n"));
  assert.match(wide, /1 │ old +│▎ +1 │ new 1/);
  assert.match(wide, /3 more rows · Ctrl\+E to expand/);

  const expanded = edit.renderResult(result, { ...options, expanded: true }, theme, ctx);
  assert.match(expanded.render(80).join("\n"), /19 │ new 19/);
});

test("renders patch line numbers, syntax and row-local tints without overflowing either layout", (t) => {
  initTheme("dark", false);
  const native = () => new Text("native");
  const edit = loadToolDisplay(testDirectory(t)).resolve("edit", () => ({ renderCall: native, renderResult: native }));
  assert.ok(edit.renderResult);

  const patch = [
    "--- test.ts", "+++ test.ts", "@@ -18,3 +31,4 @@",
    " // context", "-const x = '漢字';", "+const x = 'new';", "+// inserted", " // unchanged",
    "@@ -60,2 +74,2 @@", " // another hunk", "-// removed", `+// ${"界".repeat(40)} end`,
    "\\ No newline at end of file", "",
  ].join("\n");
  const result = edit.renderResult(
    { content: [], details: { diff: "  ...\n-19 old\n+32 new", patch } },
    { expanded: false, isPartial: false },
    theme,
    renderContext({ path: "test.ts" }),
  );

  const wide = result.render(122);
  const plain = wide.map(stripVTControlCharacters);
  assert.ok(wide.every((line) => visibleWidth(line) <= 122));
  for (const row of plain.filter((line) => line.includes("│"))) {
    const [gutter, old] = row.split("│");
    assert.equal(visibleWidth(`${gutter}│${old}`), 60);
  }
  assert.match(plain.join("\n"), /old │ +│ new │/);
  assert.match(plain.join("\n"), /19 │ const x = '漢字'; +│▎ +32 │ const x = 'new';/);
  assert.match(plain.join("\n"), /│ +│▎ +33 │ \/\/ inserted/);
  assert.match(plain.join("\n"), /20 │ \/\/ unchanged +│ +34 │ \/\/ unchanged/);
  assert.match(plain.join("\n"), /60 │ \/\/ another hunk +│ +74 │ \/\/ another hunk/);
  assert.match(plain.join("\n"), /│ +│▎ +│ .* end/);
  assert.doesNotMatch(plain.join("\n"), /No newline at end of file/);

  const contextRow = wide[plain.findIndex((line) => line.includes("// context"))];
  const changedRow = wide[plain.findIndex((line) => line.includes("漢字"))];
  assert.doesNotMatch(contextRow, /\x1b\[48;/);
  assert.match(changedRow, /\x1b\[48;[^m]+m.*\x1b\[49m│\x1b\[48;/);
  assert.match(changedRow, /\x1b\[(?:38;[\d;]+|[39]\d)mconst/);

  const narrow = result.render(121).map(stripVTControlCharacters).join("\n");
  assert.match(narrow, /unified/);
  assert.doesNotMatch(narrow, /old │/);
  assert.match(narrow, /19 │ const x = '漢字';\s*\n +▎ +32 │ const x = 'new';/);
});

test("retains the write content preview and delegates partial or failed writes", (t) => {
  const { resolve } = loadToolDisplay(testDirectory(t));
  const nativeCall = () => new Text("native content preview");
  const nativeResult = new Text("native result");
  const native = { renderCall: nativeCall, renderResult: () => nativeResult };
  for (const name of ["read", "grep", "find", "ls", "bash", "custom"]) {
    assert.equal(resolve(name, () => native), native);
  }

  const write = resolve("write", () => native);
  assert.equal(write.renderCall, nativeCall);
  assert.ok(write.renderResult);

  const result = Object.freeze({ content: [], details: undefined });
  const options = { expanded: false, isPartial: false };
  const ctx = renderContext({ content: "café" });
  assert.equal(write.renderResult(result, { ...options, isPartial: true }, theme, ctx), nativeResult);
  assert.equal(write.renderResult(result, options, theme, { ...ctx, isError: true }), nativeResult);
  assert.match(write.renderResult(result, options, theme, ctx).render(80).join("\n"), /Written · 5 bytes/);
});
