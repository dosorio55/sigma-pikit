import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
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

function loadRenderer() {
  let resolver: Resolver | undefined;
  toolDisplay({ registerToolRenderer(value: Resolver) { resolver = value; } } as unknown as ExtensionAPI);
  assert.ok(resolver);
  return resolver;
}

test("keeps the native edit preview and errors, then replaces it with the applied diff", () => {
  const preview = new Text("native preview");
  const error = new Text("native error");
  const edit = loadRenderer()("edit", () => ({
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

  const expanded = edit.renderResult(result, { ...options, expanded: true }, theme, { ...ctx, expanded: true });
  assert.match(expanded.render(80).join("\n"), /\+19 new 19/);
});

test("retains the write content preview and delegates partial or failed writes", () => {
  const resolve = loadRenderer();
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
