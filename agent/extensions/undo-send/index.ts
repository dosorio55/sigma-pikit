import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getKeybindings, isKeyRelease, matchesKey } from "@earendil-works/pi-tui";

const widgetId = "sigma-undo-send";
const clipboardImage = /\[Image #\d+\]|pi-wsl-clipboard-[\da-f-]{36}\.png\b/i;

export default function undoSend(pi: ExtensionAPI) {
  const configured = Number(process.env.PI_UNDO_SEND_MS?.trim() || 1000);
  const delay = Number.isInteger(configured) && configured >= 0 && configured <= 2_147_483_647
    ? configured
    : 1000;

  if (delay === 0) {
    return;
  }

  let cancelPending: (() => void) | undefined;
  pi.on("session_shutdown", () => cancelPending?.());

  pi.on("input", async (event, ctx) => {
    if (ctx.mode !== "tui" || event.source !== "interactive" || event.streamingBehavior ||
        !ctx.isIdle() || event.text.startsWith("/") || event.images?.length ||
        clipboardImage.test(event.text) || cancelPending) {
      return;
    }

    const controller = new AbortController();
    const restoreDraft = () => {
      const draft = ctx.ui.getEditorText();
      ctx.ui.setEditorText(draft ? `${event.text}\n\n${draft}` : event.text);
    };

    cancelPending = () => controller.abort();
    const unsubscribe = ctx.ui.onTerminalInput((data) => {
      if (isKeyRelease(data)) {
        return;
      }

      if (matchesKey(data, "escape")) {
        controller.abort();
        restoreDraft();
        return { consume: true };
      }

      const keys = getKeybindings();
      if (keys.matches(data, "tui.input.submit") || keys.matches(data, "app.message.followUp")) {
        return { consume: true };
      }
    });
    ctx.ui.setWidget(widgetId, ["Sending… Esc to edit"]);

    try {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay);
        controller.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
    } finally {
      cancelPending = undefined;
      unsubscribe();
      ctx.ui.setWidget(widgetId, undefined);
    }

    if (controller.signal.aborted) {
      return { action: "handled" };
    }

    if (!ctx.isIdle()) {
      restoreDraft();
      return { action: "handled" };
    }
  });
}
