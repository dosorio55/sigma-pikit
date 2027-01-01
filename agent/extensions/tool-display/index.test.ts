import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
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

function renderContext(args: Context["args"], toolCallId = "test") {
  return {
    args,
    state: {},
    toolCallId,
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
  type Handler = (event: unknown, ctx: unknown) => unknown;
  let resolve: Resolver | undefined;
  const commands = new Map<string, Command>();
  const handlers = new Map<string, Handler>();
  const entries: { type: "custom"; customType: string; data: unknown }[] = [];
  const usage: unknown[] = [];
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  try {
    toolDisplay({
      registerToolRenderer(value: Resolver) { resolve = value; },
      registerCommand(name: string, command: Command) { commands.set(name, command); },
      on(name: string, handler: Handler) { handlers.set(name, handler); },
      appendEntry(customType: string, data: unknown) { entries.push({ type: "custom", customType, data }); },
      appendUsage(record: unknown) { usage.push(record); },
    } as unknown as ExtensionAPI);
  } finally {
    if (previous === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = previous;
    }
  }
  assert.ok(resolve);
  return {
    resolve, commands, entries, usage,
    emit(type: string, event: object, ctx: unknown) {
      const handler = handlers.get(type);
      assert.ok(handler, `Missing ${type} handler`);
      return handler({ type, ...event }, ctx);
    },
  };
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
  assert.equal(resolve("custom", () => native), native);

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

test("adds Bash, read and search captions without replacing native output", (t) => {
  const { resolve } = loadToolDisplay(testDirectory(t));
  for (const [name, args, caption] of [
    ["bash", { command: "git status --short" }, /Check Git status/],
    ["read", { path: "src/main.ts" }, /Read main\.ts/],
    ["grep", { pattern: "TODO" }, /Search for .*TODO/],
    ["find", { pattern: "*.ts" }, /Find files/],
  ] as const) {
    const output = new Text("\nnative output", 0, 0);
    const renderCall = () => new Text("native call", 0, 0);
    const previous: unknown[] = [];
    const renderer = resolve(name, () => ({
      renderCall,
      renderResult(_result, _options, _theme, ctx) {
        previous.push(ctx.lastComponent);
        return output;
      },
    }));
    assert.equal(renderer.renderShell, "self", name);
    assert.ok(renderer.renderCall && renderer.renderResult);
    const result = { content: [], details: undefined };
    const options = { expanded: false, isPartial: false };
    const ctx = renderContext(args);
    const painted: { color: string; text: string }[] = [];
    const palette = {
      ...theme,
      bg(color: string, text: string) {
        painted.push({ color, text });
        return text;
      },
    } as Theme;
    const header = renderer.renderCall(args, palette, ctx).render(80);
    assert.match(header[0], caption, name);
    assert.match(header[1], /native call/, name);
    assert.ok(painted.some(({ color, text }) => color === "toolPendingBg" && caption.test(text)), name);
    assert.ok(painted.some(({ color, text }) => color === "toolSuccessBg" && text.includes("native call")), name);
    const partial = renderer.renderResult(result, { ...options, isPartial: true }, theme, ctx);
    assert.match(partial.render(80).join("\n"), /^ +─{24} *\n +native output/, name);
    const settled = renderer.renderResult(result, options, theme, { ...ctx, lastComponent: partial });
    assert.doesNotMatch(settled.render(80).join("\n"), caption, name);
    const expanded = renderer.renderResult(result, { ...options, expanded: true }, theme, { ...ctx, lastComponent: settled });
    assert.match(expanded.render(12)[0], /^ +─{8} +$/, name);
    assert.equal(previous.at(-1), output, name);
  }
});

test("shows canonical nested failures alongside an otherwise successful codemode result", (t) => {
  const { emit, resolve } = loadToolDisplay(testDirectory(t));
  const details = { calls: [{ name: "bash", args: '{"command":"git status"}', status: "success" }] };
  const result = { content: [], details };
  const message = {
    ...result, role: "toolResult", toolName: "codemode", toolCallId: "outer", isError: false,
    nestedCalls: { complete: true, calls: [{ name: "bash", arguments: { command: "npm test" }, status: "error" }] },
  };
  const ctx = { hasUI: true };
  emit("tool_execution_start", { toolName: "codemode", toolCallId: "outer" }, ctx);
  emit("message_end", { message }, ctx);
  const renderer = resolve("codemode", () => ({ renderCall: () => new Text("native script"), renderResult: () => new Text("native success") }));
  assert.ok(renderer.renderCall && renderer.renderResult);
  const context = renderContext({}, "outer");
  const call = renderer.renderCall({}, theme, context);
  const output = renderer.renderResult(result, { isPartial: false, expanded: false }, theme, context);
  assert.match(call.render(80)[0], /Run project tests · 1 nested call failed/);
  assert.match(output.render(80).join("\n"), /native success/);
});

const opaque = "python3 <<'SCRIPT'\nimport json\nprint(json.loads('private-value'))\nSCRIPT";
const mixedOpaque = `git status --short; ${opaque}`;
const label = "Parse JSON from a script";
const response = {
  model: "gpt-6-luna", provider: "openai", stopReason: "stop",
  content: [{ type: "text", text: label }],
  usage: { input: 20, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 25, cost: { total: 0.00013 } },
};

function labelSession(dir: string, persistent = true) {
  const display = loadToolDisplay(dir);
  const model = { provider: "openai", id: "gpt-6-luna" };
  const requests: { model: unknown; input: { messages: { content: string }[] }; options: { reasoning: string; signal: AbortSignal } }[] = [];
  type Entry = { type: "message"; message: { role: "toolResult"; toolCallId: string; toolName: string } };
  let branch: (Entry | (typeof display.entries)[number])[] = [];
  let finish: (value: typeof response) => void = () => assert.fail("No model request to finish");
  const ctx = {
    hasUI: true,
    ui: { notify() {} },
    sessionManager: {
      getSessionId: () => "same-session",
      getSessionFile: () => persistent ? "/test/session.jsonl" : undefined,
      getBranch: () => branch,
    },
    modelRegistry: {
      find(provider: string, id: string) { return provider === model.provider && id === model.id ? model : undefined; },
      hasConfiguredAuth: () => true,
      streamSimple(requested: unknown, input: (typeof requests)[number]["input"], options: (typeof requests)[number]["options"]) {
        requests.push({ model: requested, input, options });
        const result = new Promise<typeof response>((resolve) => { finish = resolve; });
        return { result: () => result };
      },
    },
  };
  display.emit("session_start", {}, ctx);
  return {
    ...display, requests, model,
    async enableAi() {
      const command = display.commands.get("sigma-tool-display");
      assert.ok(command);
      await command.handler("ai on", ctx as unknown as Parameters<typeof command.handler>[1]);
    },
    bash(id: string, command: string) {
      const message = { role: "toolResult" as const, toolName: "bash", toolCallId: id, content: [], isError: false };
      display.emit("tool_execution_start", { toolName: "bash", toolCallId: id, args: { command: opaque } }, ctx);
      display.emit("tool_result", { toolName: "bash", toolCallId: id, input: { command }, isError: false }, ctx);
      return () => {
        branch.push({ type: "message", message });
        display.emit("message_end", { message }, ctx);
      };
    },
    render(id: string, command = opaque, width = 90) {
      const renderer = display.resolve("bash", () => ({ renderCall: () => new Text("native command", 0, 0), renderResult: () => new Text("native output") }));
      assert.ok(renderer.renderCall);
      return renderer.renderCall({ command }, theme, renderContext({ command }, id)).render(width).join("\n");
    },
    reopen() {
      branch.push(...display.entries);
      display.emit("session_start", {}, ctx);
    },
    switchBranch() {
      // A fork can retain the result as a common ancestor under the same session ID.
      branch = [...branch];
      display.emit("session_tree", {}, ctx);
    },
    async finish() {
      finish(response);
      await setImmediate();
    },
  };
}

test("makes no model requests without opt-in, for ordinary Bash, or without a session file", async (t) => {
  const session = labelSession(testDirectory(t));
  session.bash("default-opaque", opaque)();
  assert.equal(session.requests.length, 0);
  await session.enableAi();
  session.bash("ordinary", "git status --short")();
  assert.equal(session.requests.length, 0);
  assert.deepEqual(session.usage, []);
  assert.deepEqual(session.entries, []);

  const noSession = labelSession(testDirectory(t), false);
  await noSession.enableAi();
  noSession.bash("ephemeral-opaque", opaque)();
  assert.equal(noSession.requests.length, 0);
});

test("animates only the pending opaque Bash tab, then persists usage and restores by result ID", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const session = labelSession(testDirectory(t));
  await session.enableAi();
  const finalize = session.bash("labeled", mixedOpaque);
  assert.equal(session.requests.length, 0);
  finalize();
  session.bash("concurrent", opaque)();
  assert.equal(session.requests.length, 1);
  const firstFrame = session.render("labeled", mixedOpaque);
  assert.match(firstFrame, /^ AI .+Summarizing… *\n *native command/);
  t.mock.timers.tick(160);
  assert.notEqual(session.render("labeled", mixedOpaque), firstFrame);
  assert.doesNotMatch(session.render("concurrent"), /Summarizing/);
  const [request] = session.requests;
  assert.equal(request.model, session.model);
  assert.equal(request.options.reasoning, "low");
  assert.doesNotMatch(request.input.messages[0].content, /private-value|SCRIPT/);

  await session.finish();
  assert.deepEqual(session.usage, [{ kind: "sigma-tool-label", model: response.model, provider: response.provider,
    usage: response.usage, note: "labeled" }]);
  assert.deepEqual(session.entries, [{ type: "custom", customType: "sigma-tool-label",
    data: { toolCallId: "labeled", text: label, cost: response.usage.cost.total } }]);
  assert.match(session.render("labeled", mixedOpaque), /^ AI +Check Git status · Parse JSON from a script · ≈ \$0\.00013/);
  assert.match(session.render("labeled", mixedOpaque, 12), /^ AI /);
  assert.doesNotMatch(session.render("labeled", mixedOpaque), /Summarizing/);
  assert.doesNotMatch(session.render("concurrent"), /Parse JSON from a script/);

  session.reopen();
  session.bash("labeled", mixedOpaque)();
  assert.match(session.render("labeled", mixedOpaque), /^ AI +Check Git status · Parse JSON from a script · ≈ \$0\.00013/);
  assert.doesNotMatch(session.render("concurrent"), /Parse JSON from a script/);
  assert.equal(session.requests.length, 1);
});

test("discards a pending label when switching branches, even if the fork retains the result", async (t) => {
  const session = labelSession(testDirectory(t));
  await session.enableAi();
  session.bash("pending", opaque)();
  assert.equal(session.requests.length, 1);
  assert.match(session.render("pending"), /Summarizing/);
  session.switchBranch();
  assert.equal(session.requests[0].options.signal.aborted, true);
  assert.doesNotMatch(session.render("pending"), /Summarizing/);
  await session.finish();
  assert.deepEqual(session.entries, []);
  assert.doesNotMatch(session.render("pending"), /Parse JSON from a script/);
});
