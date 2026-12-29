import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ExtensionAPI, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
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
  assert.match(settled, /edit test.ts +\+19 −1/);
  assert.match(settled, /4 more lines · Ctrl\+E to expand/);
  assert.deepEqual(call.render(80), []);
  assert.doesNotMatch(settled, /\+19 new 19/);

  const wide = edit.renderResult(result, options, theme, ctx).render(140).join("\n");
  assert.match(wide, /-1 old +│ \+1 new 1/);
  assert.match(wide, /3 more rows · Ctrl\+E to expand/);

  const expanded = edit.renderResult(result, { ...options, expanded: true }, theme, { ...ctx, expanded: true });
  assert.match(expanded.render(80).join("\n"), /\+19 new 19/);
});

test("aligns edit changes side by side only when the panel is wide enough", (t) => {
  const native = () => new Text("native");
  const edit = loadToolDisplay(testDirectory(t)).resolve("edit", () => ({ renderCall: native, renderResult: native }));
  assert.ok(edit.renderResult);

  const diff = [
    " 1 context", "-2 old 漢字", "+2 new", "+3 inserted", " 4 unchanged", "-5 removed",
    `+5 ${"界".repeat(40)} end`,
  ].join("\n");
  const result = edit.renderResult(
    { content: [], details: { diff } },
    { expanded: false, isPartial: false },
    theme,
    renderContext({ path: "test.txt" }),
  );

  const wide = result.render(122);
  assert.ok(wide.every((line) => visibleWidth(line) <= 122));
  assert.ok(wide.filter((line) => line.includes("│")).every((line) => visibleWidth(line.split("│")[0]!) === 60));
  assert.match(wide.join("\n"), /-2 old 漢字 +│ \+2 new\s*\n +│ \+3 inserted/);
  assert.match(wide.join("\n"), /4 unchanged +│ +4 unchanged/);
  assert.match(wide.join("\n"), /│ .*\n +│ .* end/);

  const narrow = result.render(121).join("\n");
  assert.doesNotMatch(narrow, /│/);
  assert.match(narrow, /-2 old 漢字\s*\n +\+2 new/);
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
