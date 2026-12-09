import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { ExtensionAPI, TerminalInputHandler } from "@earendil-works/pi-coding-agent";

mock.module("@earendil-works/pi-coding-agent", { namedExports: { VERSION: "1.8.0" } });
const { default: undoSend } = await import("./index.ts");

const text = "first line\nsecond line";
const input = { source: "interactive", text };
const user = { role: "user", timestamp: 123, content: [{ type: "text", text }] };

function setup() {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  let command: { name: string; handler: (args: string, ctx: unknown) => Promise<void> };
  let listener: TerminalInputHandler | undefined;
  let editorText = "";
  let idle = true;
  let queued = false;
  let commandAvailable = true;
  let leafId: string | null = null;
  const entries = new Map<string, { id: string; parentId: string | null; type: string; message: unknown }>();
  let resolveIdle!: () => void;
  const wait = new Promise<void>((resolve) => { resolveIdle = resolve; });
  let commandDone: Promise<void> | undefined;

  const abort = mock.fn();
  const navigateTree = mock.fn(async (id: string) => {
    leafId = entries.get(id)!.parentId;
    return { cancelled: false };
  });
  const ctx = {
    mode: "tui",
    isIdle: () => idle,
    hasPendingMessages: () => queued,
    abort,
    waitForIdle: () => wait,
    navigateTree,
    sessionManager: {
      getLeafId: () => leafId,
      getLeafEntry: () => leafId === null ? undefined : entries.get(leafId),
      getEntry: (id: string) => entries.get(id),
    },
    ui: {
      getEditorText: () => editorText,
      setEditorText: (value: string) => { editorText = value; },
      setWidget() {},
      notify: mock.fn(),
      onTerminalInput(handler: TerminalInputHandler) {
        listener = handler;
        return () => { listener = undefined; };
      },
    },
  };
  undoSend({
    on: (name: string, handler: never) => handlers.set(name, handler),
    registerCommand: (name: string, options: Omit<typeof command, "name">) => { command = { name, ...options }; },
    getCommands: () => [{ name: commandAvailable ? command.name : `${command.name}:1`, source: "extension" }],
    sendUserMessage(name: string, options: unknown) {
      assert.equal(name, `/${command.name}`);
      assert.deepEqual(options, { expandPromptTemplates: true });
      commandDone = command.handler("", ctx);
    },
  } as unknown as ExtensionAPI);

  const emit = (name: string, event?: unknown) => handlers.get(name)?.(event, ctx);
  return {
    emit, ctx, abort, navigateTree,
    get leafId() { return leafId; },
    get editorText() { return editorText; },
    press: (key: string) => listener?.(key),
    queue: () => { queued = true; },
    renameCommand: () => { commandAvailable = false; },
    select: (id: string | null) => { leafId = id; },
    save(id: string, message: unknown, type = "message") {
      entries.set(id, { id, parentId: leafId, type, message });
      leafId = id;
    },
    start(event = input) {
      assert.equal(emit("input", event), undefined, "sending must not wait or intercept the prompt");
      idle = false;
      emit("before_agent_start", { prompt: event.text });
      const message = { ...user, content: [{ type: "text", text: event.text }] };
      emit("message_start", { message });
      return message;
    },
    savePrompt(message: unknown) {
      emit("message_end", { message });
      this.save("sent", message);
    },
    send(event = input) {
      this.savePrompt(this.start(event));
    },
    async settle() {
      idle = true;
      emit("agent_settled");
      resolveIdle();
      await commandDone;
    },
  };
}

test("thinking, blank text, and an unfinished tool call leave Escape available", async () => {
  const pi = setup();
  pi.send();
  const thinking = { type: "thinking", thinking: "wait" };
  pi.emit("message_update", {
    assistantMessageEvent: { type: "thinking_delta" },
    message: { role: "assistant", content: [thinking, { type: "text", text: " \n" }] },
  });
  pi.emit("message_update", {
    assistantMessageEvent: { type: "toolcall_start" },
    message: { role: "assistant", content: [thinking, { type: "toolCall", name: "unfinished" }] },
  });
  pi.ctx.ui.setEditorText("new draft");

  assert.deepEqual(pi.press("\x1b"), { consume: true });
  assert.equal(pi.abort.mock.callCount(), 1);
  assert.equal(pi.editorText, `${text}\n\nnew draft`);
  assert.deepEqual(pi.press("\r"), { consume: true });
  assert.equal(pi.navigateTree.mock.callCount(), 0);

  pi.ctx.ui.setEditorText("edited during recovery");
  pi.save("aborted", { role: "assistant", content: [thinking] });
  await pi.settle();
  assert.deepEqual(pi.navigateTree.mock.calls[0].arguments, ["sent"]);
  assert.equal(pi.leafId, null);
  assert.equal(pi.editorText, "edited during recovery");
  assert.equal(pi.press("\x1b"), undefined);
});

test("Escape can abort after message_start but before Pi saves the user entry", async () => {
  const pi = setup();
  pi.save("prior", { role: "user" });
  const message = pi.start();
  assert.deepEqual(pi.press("\x1b"), { consume: true });
  pi.savePrompt(message);
  await pi.settle();
  assert.deepEqual(pi.navigateTree.mock.calls[0].arguments, ["sent"]);
  assert.equal(pi.leafId, "prior");
});

test("reply text, committed tools, queueing, and lost command dispatch leave Escape to Pi", async () => {
  const reply = { role: "assistant", content: [{ type: "text", text: "Hi" }] };
  const toolReply = { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", name: "committed" }] };
  for (const close of [
    (pi: ReturnType<typeof setup>) => pi.emit("message_start", { message: reply }),
    (pi: ReturnType<typeof setup>) => pi.emit("message_update", { assistantMessageEvent: { type: "text_delta" }, message: reply }),
    (pi: ReturnType<typeof setup>) => pi.emit("message_update", { assistantMessageEvent: { type: "toolcall_end" }, message: toolReply }),
    (pi: ReturnType<typeof setup>) => pi.emit("message_end", { message: toolReply }),
    (pi: ReturnType<typeof setup>) => pi.emit("tool_call"),
    (pi: ReturnType<typeof setup>) => pi.emit("message_start", { message: { ...user, timestamp: 124 } }),
    (pi: ReturnType<typeof setup>) => pi.queue(),
    (pi: ReturnType<typeof setup>) => pi.settle(),
    (pi: ReturnType<typeof setup>) => pi.renameCommand(),
  ]) {
    const pi = setup();
    pi.send();
    await close(pi);
    assert.equal(pi.press("\x1b"), undefined);
    assert.equal(pi.abort.mock.callCount(), 0);
  }
});

test("blocking Pi dialogs keep their Escape and Enter keys even during recovery", async () => {
  const pi = setup();
  pi.send();
  pi.emit("ui_prompt_start");
  assert.equal(pi.press("\x1b"), undefined);
  assert.equal(pi.abort.mock.callCount(), 0);

  pi.emit("ui_prompt_end");
  assert.deepEqual(pi.press("\x1b"), { consume: true });
  pi.emit("ui_prompt_start");
  assert.equal(pi.press("\r"), undefined);

  pi.emit("ui_prompt_end");
  assert.deepEqual(pi.press("\r"), { consume: true });
  await pi.settle();
  assert.equal(pi.leafId, null);
});

test("recovery never rewinds past unrelated entries or onto a different turn with identical text and timestamp", async () => {
  for (const change of [
    (pi: ReturnType<typeof setup>) => pi.save("later", { ...user, timestamp: 124 }),
    (pi: ReturnType<typeof setup>) => pi.save("custom", undefined, "custom_message"),
    (pi: ReturnType<typeof setup>) => {
      pi.select("prior");
      pi.save("identical", { ...user });
    },
    (pi: ReturnType<typeof setup>) => pi.emit("tool_execution_start"),
    (pi: ReturnType<typeof setup>) => pi.queue(),
  ]) {
    const pi = setup();
    pi.save("prior", { role: "assistant" });
    pi.send();
    assert.deepEqual(pi.press("\x1b"), { consume: true });
    change(pi);
    await pi.settle();
    assert.equal(pi.navigateTree.mock.callCount(), 0);
    assert.equal(pi.ctx.ui.notify.mock.callCount(), 1);
    assert.equal(pi.editorText, text);
  }
});

test("excluded inputs never bind Escape", () => {
  for (const event of [
    { ...input, text: "/tree" },
    { ...input, text: "Review [Image #1]" },
    { ...input, streamingBehavior: "steer" },
    { ...input, source: "extension" },
  ]) {
    const pi = setup();
    pi.send(event);
    assert.equal(pi.press("\x1b"), undefined);
  }
});
