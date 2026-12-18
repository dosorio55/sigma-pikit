import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER, KeybindingsManager, visibleWidth } from "@earendil-works/pi-tui";
import undoClear from "./index.ts";

type EditorFactory = NonNullable<Parameters<ExtensionContext["ui"]["setEditorComponent"]>[0]>;

function setup() {
  const events = new Map<string, (event: unknown, ctx: unknown) => void>();
  let restore!: (ctx: unknown) => void;
  let text = "";
  let nativeClear = true;
  const base = {
    getText: () => text,
    setText(value: string) { text = value; },
    handleInput(data: string) {
      if (data === "\x03") {
        if (nativeClear) {
          text = "";
        }
      } else {
        text += data;
      }
    },
    render(width: number) {
      const cursor = `${CURSOR_MARKER}\x1b[7m \x1b[0m`;
      return ["─".repeat(width), `${cursor}${text.padEnd(width - 1)}`, "─".repeat(width)];
    },
    invalidate() {},
  };
  let factory: EditorFactory = () => base;
  const ctx = {
    mode: "tui",
    ui: {
      getEditorText: base.getText,
      setEditorText: base.setText,
      getEditorComponent: () => factory,
      setEditorComponent: (value: EditorFactory) => { factory = value; },
      theme: { fg: (color: string, value: string) => {
        assert.equal(color, "dim");
        return value;
      } },
    },
  };
  undoClear({
    on: (name: string, handler: never) => { events.set(name, handler); },
    registerShortcut(key: string, options: { handler: typeof restore }) {
      assert.equal(key, "alt+r");
      restore = options.handler;
    },
  } as unknown as ExtensionAPI);
  events.get("resources_discover")!(undefined, ctx);

  const keys = new KeybindingsManager({ "app.clear": { defaultKeys: "ctrl+c", description: "Clear editor" } });
  const editor = factory({} as never, {} as never, keys as Parameters<EditorFactory>[2]);
  assert.equal(editor, base, "the existing editor keeps its own behavior");
  return {
    editor,
    restore: () => restore(ctx),
    shutdown: () => events.get("session_shutdown")!(undefined, ctx),
    allowClear: (enabled: boolean) => { nativeClear = enabled; },
  };
}

test("draws the hint on the empty input row and hides it on typing without losing the draft", () => {
  const { editor, restore } = setup();
  editor.setText("older draft");
  editor.handleInput("\x03");
  editor.setText("first line\nsecond line");
  editor.handleInput("\x03");

  const lines = editor.render(40);
  assert.equal(lines.length, 3);
  assert.match(lines[1], /Alt\+R to restore cleared text/);
  assert.equal(editor.getText(), "");
  assert.equal(visibleWidth(editor.render(8)[1].slice(CURSOR_MARKER.length)), 8);

  editor.handleInput("new draft");
  assert.doesNotMatch(editor.render(40)[1], /Alt\+R/);
  editor.setText("");
  assert.doesNotMatch(editor.render(40)[1], /Alt\+R/);
  editor.setText("new draft");
  restore();
  assert.equal(editor.getText(), "first line\nsecond line\n\nnew draft");
  restore();
  assert.equal(editor.getText(), "first line\nsecond line\n\nnew draft");
});

test("does not offer undo when Pi leaves text intact or the session has ended", () => {
  const { editor, restore, shutdown, allowClear } = setup();
  editor.setText("draft");
  allowClear(false);
  editor.handleInput("\x03");
  restore();
  assert.equal(editor.getText(), "draft");

  allowClear(true);
  editor.handleInput("\x03");
  shutdown();
  restore();
  assert.equal(editor.getText(), "");
  assert.doesNotMatch(editor.render(40)[1], /Alt\+R/);
});
