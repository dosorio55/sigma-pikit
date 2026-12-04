import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ExtensionAPI,
  ExtensionContext,
  InputEvent,
  InputEventResult,
  TerminalInputHandler,
} from "@earendil-works/pi-coding-agent";
import undoSend from "./index.ts";

test("recovers pending prompts without sending or losing the current draft", async (t) => {
  process.env.PI_UNDO_SEND_MS = "1500";
  t.mock.timers.enable({ apis: ["setTimeout"] });

  type InputHandler = (event: InputEvent, ctx: ExtensionContext) => Promise<InputEventResult | undefined>;
  let input!: InputHandler;
  let shutdown!: () => void;
  undoSend({
    on(name: string, handler: unknown) {
      if (name === "input") input = handler as InputHandler;
      if (name === "session_shutdown") shutdown = handler as () => void;
    },
  } as unknown as ExtensionAPI);

  let listener: TerminalInputHandler | undefined;
  let editorText = "";
  let idle = true;
  let widget: string[] | undefined;
  const ctx = {
    mode: "tui",
    isIdle: () => idle,
    ui: {
      getEditorText: () => editorText,
      setEditorText(text: string) { editorText = text; },
      setWidget(_id: string, content: string[] | undefined) { widget = content; },
      onTerminalInput(handler: TerminalInputHandler) {
        listener = handler;
        return () => { listener = undefined; };
      },
    },
  } as unknown as ExtensionContext;
  const prompt = { type: "input", source: "interactive", text: "first line\nsecond line" } as const;

  for (const event of [
    { ...prompt, text: "/tree" },
    { ...prompt, text: "Review [Image #1]" },
    { ...prompt, text: "Review /tmp/pi-wsl-clipboard-2121ae35-2067-48aa-b250-24db9af92846.png" },
    { ...prompt, streamingBehavior: "steer" },
    { ...prompt, streamingBehavior: "followUp" },
    { ...prompt, source: "extension" },
  ] satisfies InputEvent[]) {
    assert.equal(await input(event, ctx), undefined);
    assert.equal(listener, undefined);
  }
  assert.equal(await input(prompt, { ...ctx, mode: "rpc" }), undefined);

  const canceled = input(prompt, ctx);
  assert.match(widget![0], /Esc/);
  assert.deepEqual(listener?.("\r"), { consume: true });
  assert.equal(listener?.("x"), undefined);
  t.mock.timers.tick(1499);
  editorText = "new draft";
  assert.deepEqual(listener?.("\x1b"), { consume: true });
  assert.deepEqual(await canceled, { action: "handled" });
  assert.equal(editorText, `${prompt.text}\n\nnew draft`);
  assert.equal(listener, undefined);
  assert.equal(widget, undefined);

  editorText = "";
  const sent = input(prompt, ctx);
  t.mock.timers.tick(1500);
  assert.equal(await sent, undefined);
  assert.equal(listener, undefined);
  assert.equal(editorText, "");

  const interrupted = input(prompt, ctx);
  idle = false;
  t.mock.timers.tick(1500);
  assert.deepEqual(await interrupted, { action: "handled" });
  assert.equal(editorText, prompt.text);

  editorText = "";
  idle = true;
  const discarded = input(prompt, ctx);
  shutdown();
  assert.deepEqual(await discarded, { action: "handled" });
  assert.equal(editorText, "");
  assert.equal(listener, undefined);
});
