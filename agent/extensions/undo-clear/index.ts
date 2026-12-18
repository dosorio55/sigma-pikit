import { CustomEditor, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER, isKeyRelease, truncateToWidth } from "@earendil-works/pi-tui";

const hint = "Alt+R to restore cleared text";
const editorOptions = { paddingX: 0, embedWorkingStatus: true };

export default function undoClear(pi: ExtensionAPI) {
  let cleared: string | undefined;
  let showHint = false;

  pi.registerShortcut("alt+r", {
    description: "Restore the last cleared draft",
    handler(ctx) {
      if (cleared === undefined) {
        return;
      }

      const draft = cleared;
      const current = ctx.ui.getEditorText();
      cleared = undefined;
      showHint = false;
      ctx.ui.setEditorText(current ? `${draft}\n\n${current}` : draft);
    },
  });

  // Run after session_start so we can decorate editors installed by other extensions.
  pi.on("resources_discover", (_event, ctx) => {
    if (ctx.mode !== "tui") {
      return;
    }

    const { ui } = ctx;
    const previous = ui.getEditorComponent();
    ui.setEditorComponent((tui, theme, keys) => {
      const editor = previous?.(tui, theme, keys) ?? new CustomEditor(tui, theme, keys, editorOptions);
      const handleInput = editor.handleInput.bind(editor);
      const render = editor.render.bind(editor);

      editor.handleInput = (data) => {
        const draft = !isKeyRelease(data) && keys.matches(data, "app.clear")
          ? (editor.getExpandedText?.() ?? editor.getText()) : "";
        handleInput(data);

        if (editor.getText()) {
          showHint = false;
        } else if (draft) {
          cleared = draft;
          showHint = true;
        }
      };

      editor.render = (width) => {
        const lines = render(width);
        if (!showHint) {
          return lines;
        }

        if (editor.getText()) {
          showHint = false;
          return lines;
        }

        const row = lines.findIndex((line) => line.includes(CURSOR_MARKER));
        if (row !== -1) {
          const line = lines[row].trimEnd();
          const spare = lines[row].length - line.length;
          if (spare > 1) {
            lines[row] = `${line} ${ui.theme.fg("dim", truncateToWidth(hint, spare - 1, "…", true))}`;
          }
        }

        return lines;
      };

      return editor;
    });
  });

  pi.on("session_shutdown", () => {
    cleared = undefined;
    showHint = false;
  });
}
