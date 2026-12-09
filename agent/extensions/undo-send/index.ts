import { VERSION, type ExtensionAPI, type ExtensionContext, type MessageEndEvent } from "@earendil-works/pi-coding-agent";
import { getKeybindings, isKeyRelease, matchesKey } from "@earendil-works/pi-tui";

const command = "sigma-undo-send";
const clipboardImage = /\[Image #\d+\]|pi-wsl-clipboard-[\da-f-]{36}\.png\b/i;
const dispatchCommand: NonNullable<Parameters<ExtensionAPI["sendUserMessage"]>[1]> & {
  expandPromptTemplates: true;
} = { expandPromptTemplates: true };

interface Recovery {
  text: string;
  parentId: string | null;
  message: MessageEndEvent["message"];
  toolCalled?: boolean;
}

function isPlainPrompt(message: MessageEndEvent["message"], text: string) {
  if (message.role !== "user") {
    return false;
  }

  const { content } = message;
  return typeof content === "string" ? content === text :
    content.length === 1 && content[0].type === "text" && content[0].text === text;
}

function findTurnEntry(ctx: ExtensionContext, undo: Recovery) {
  const session = ctx.sessionManager;
  let entry = session.getLeafEntry();
  while (entry?.type === "message" && entry.message.role === "assistant") {
    entry = entry.parentId === null ? undefined : session.getEntry(entry.parentId);
  }

  // Pi persists the original message object after dispatching message_end.
  return entry?.type === "message" && entry.parentId === undo.parentId && entry.message === undo.message
    ? entry.id : undefined;
}

export default function undoSend(pi: ExtensionAPI) {
  const [major, minor] = VERSION.split(".").map(Number);
  if (!(major > 1 || (major === 1 && minor >= 8)) || process.env.PI_UNDO_SEND_MS?.trim() === "0") {
    return;
  }

  let candidate: string | undefined;
  let prompt: string | undefined;
  let closeWindow: (() => void) | undefined;
  let recovery: Recovery | undefined;
  let uiPromptOpen = false;

  const uiEvents = pi as ExtensionAPI & {
    on(event: "ui_prompt_start" | "ui_prompt_end", handler: () => void): void;
  };
  uiEvents.on("ui_prompt_start", () => { uiPromptOpen = true; });
  uiEvents.on("ui_prompt_end", () => { uiPromptOpen = false; });

  pi.registerCommand(command, {
    description: "Finish recovering an interrupted prompt",
    async handler(_args, ctx) {
      const undo = recovery;
      if (!undo) {
        return;
      }

      try {
        await ctx.waitForIdle();
        if (recovery !== undo) {
          return;
        }

        if (undo.toolCalled) {
          ctx.ui.notify("A tool call was already in progress; the interrupted turn was kept.", "warning");
          return;
        }

        const entryId = ctx.isIdle() && !ctx.hasPendingMessages() ? findTurnEntry(ctx, undo) : undefined;
        if (entryId !== undefined) {
          // Selecting the user entry moves to its parent, even at the root.
          const result = await ctx.navigateTree(entryId);
          if (result.cancelled) {
            ctx.ui.notify("Could not remove the interrupted prompt from the active conversation.", "warning");
          }
        } else if (ctx.sessionManager.getLeafId() !== undo.parentId) {
          ctx.ui.notify("The active conversation changed before the prompt could be removed.", "warning");
        }
      } catch (error) {
        ctx.ui.notify(`Could not rewind the interrupted prompt: ${String(error)}`, "warning");
      } finally {
        if (recovery === undo) {
          recovery = undefined;
          closeWindow?.();
        }
      }
    },
  });

  pi.on("input", (event, ctx) => {
    if (recovery || !ctx.isIdle()) {
      return;
    }

    candidate = undefined;
    if (ctx.mode !== "tui" || event.source !== "interactive" || event.streamingBehavior ||
        event.text.startsWith("/") || event.images?.length || clipboardImage.test(event.text)) {
      return;
    }

    candidate = event.text;
  });

  pi.on("before_agent_start", (event) => {
    prompt = "prompt" in event && event.prompt === candidate && !event.images?.length ? candidate : undefined;
    candidate = undefined;
  });

  const closeOnText = ({ message }: Pick<MessageEndEvent, "message">) => {
    if (!recovery && closeWindow && message.role === "assistant" &&
        message.content.some((block) => block.type === "text" && block.text.trim())) {
      closeWindow();
    }
  };

  const commitToTool = () => {
    if (recovery) {
      recovery.toolCalled = true;
    } else {
      closeWindow?.();
    }
  };
  pi.on("tool_execution_start", commitToTool);
  pi.on("tool_call", commitToTool);

  pi.on("message_update", (event) => {
    if (event.assistantMessageEvent.type === "toolcall_end") {
      commitToTool();
    } else {
      closeOnText(event);
    }
  });

  pi.on("message_end", (event) => {
    const { message } = event;
    if (message.role === "assistant" && message.stopReason !== "aborted" && message.stopReason !== "error" &&
        message.content.some((block) => block.type === "toolCall")) {
      commitToTool();
    } else {
      closeOnText(event);
    }
  });

  pi.on("message_start", (event, ctx) => {
    closeOnText(event);
    const { message } = event;
    if (message.role !== "user" || recovery) {
      return;
    }

    closeWindow?.();
    const text = prompt;
    prompt = undefined;
    if (text === undefined || !isPlainPrompt(message, text)) {
      return;
    }

    const undo = { text, parentId: ctx.sessionManager.getLeafId(), message };
    const unsubscribe = ctx.ui.onTerminalInput((data) => {
      if (uiPromptOpen || isKeyRelease(data)) {
        return;
      }

      if (recovery) {
        const keys = getKeybindings();
        if (keys.matches(data, "tui.input.submit") || keys.matches(data, "app.message.followUp")) {
          return { consume: true };
        }
        return;
      }

      if (!matchesKey(data, "escape") || ctx.isIdle() || ctx.signal?.aborted || ctx.hasPendingMessages()) {
        return;
      }

      const stillOnTurn = ctx.sessionManager.getLeafId() === undo.parentId || findTurnEntry(ctx, undo) !== undefined;
      if (!stillOnTurn || !pi.getCommands().some(({ name, source }) => name === command && source === "extension")) {
        closeWindow?.();
        return;
      }

      recovery = undo;
      ctx.abort();
      const draft = ctx.ui.getEditorText();
      ctx.ui.setEditorText(draft ? `${undo.text}\n\n${draft}` : undo.text);
      ctx.ui.setWidget(command, undefined);
      pi.sendUserMessage(`/${command}`, dispatchCommand);
      return { consume: true };
    });

    closeWindow = () => {
      closeWindow = undefined;
      unsubscribe();
      ctx.ui.setWidget(command, undefined);
    };
    ctx.ui.setWidget(command, ["Esc to cancel and edit"]);
  });

  pi.on("agent_settled", () => {
    candidate = undefined;
    prompt = undefined;
    if (!recovery) {
      closeWindow?.();
    }
  });

  pi.on("session_shutdown", () => {
    candidate = undefined;
    prompt = undefined;
    recovery = undefined;
    uiPromptOpen = false;
    closeWindow?.();
  });
}
