import type { ExtensionAPI, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Container, Text, type Component } from "@earendil-works/pi-tui";
import { readUiSettings, uiSettingsDirectory, updateUiSettings } from "../ui-settings.ts";
import { renderEditDiff } from "./edit-diff.ts";

type Renderers = Pick<ToolDefinition, "renderShell" | "renderCall" | "renderResult">;
type Resolver = (name: string, next: () => Renderers | undefined) => Renderers | undefined;
type DiffContext = Parameters<NonNullable<Renderers["renderResult"]>>[3] & {
  outputPad?: number;
  keyHint?: (id: string, action: string) => string;
};

class EditCall extends Container {
  native?: Component;
  nativeState = {};
  settled = false;
}

const resolveRenderer: Resolver = (name, next) => {
  const base = next();
  if (name === "edit" && base?.renderCall && base.renderResult) {
    const { renderCall, renderResult } = base;
    return {
      ...base,
      renderCall(args, theme, context) {
        const call = context.lastComponent instanceof EditCall ? context.lastComponent : new EditCall();
        context.state.sigmaEditCall = call;
        if (!call.settled) {
          call.native = renderCall(args, theme, { ...context, state: call.nativeState, lastComponent: call.native });
          call.clear();
          call.addChild(call.native);
        }
        return call;
      },
      renderResult(result, options, theme, context) {
        const { diff, patch } = (result.details ?? {}) as { diff?: unknown; patch?: unknown };
        const call = context.state.sigmaEditCall as EditCall | undefined;
        if (context.isError || options.isPartial || typeof diff !== "string" || !diff) {
          return renderResult(result, options, theme, call ? { ...context, state: call.nativeState } : context);
        }

        if (call && !call.settled) {
          call.settled = true;
          call.clear();
          call.native = undefined;
          call.nativeState = {};
        }
        const args = context.args as { path?: unknown; file_path?: unknown } | undefined;
        const path = args?.file_path ?? args?.path;
        return renderEditDiff(
          diff,
          typeof patch === "string" ? patch : undefined,
          typeof path === "string" ? path : "",
          theme,
          { ...context, expanded: options.expanded },
        );
      },
    };
  }

  if (name === "write" && base?.renderResult) {
    const { renderResult } = base;
    return {
      ...base,
      renderResult(result, options, theme, context) {
        if (context.isError || options.isPartial) {
          return renderResult(result, options, theme, context);
        }

        const content = (context.args as { content?: unknown } | undefined)?.content;
        const size = typeof content === "string" ? ` · ${Buffer.byteLength(content).toLocaleString("en-US")} bytes` : "";
        return new Text(`${theme.fg("success", "✓ Written")}${theme.fg("muted", size)}`, 0, 0);
      },
    };
  }

  return base;
};

export default function (pi: ExtensionAPI) {
  // The workspace still type-checks against a Pi SDK older than this optional runtime API.
  const host = pi as ExtensionAPI & { registerToolRenderer?: (resolver: Resolver) => void };
  if (!host.registerToolRenderer) {
    return;
  }

  const settingsDir = uiSettingsDirectory();
  let enabled = true;
  try {
    enabled = readUiSettings(settingsDir).toolDisplayEnabled;
  } catch {
    // Keep the default if the settings file cannot be read.
  }
  host.registerToolRenderer((name, next) => enabled ? resolveRenderer(name, next) : next());

  pi.registerCommand("sigma-tool-display", {
    description: "Enable or disable Sigma rendering for new tool calls",
    async handler(args, ctx) {
      const mode = args.trim();
      if (mode === "on" || mode === "off") {
        try {
          updateUiSettings(settingsDir, { toolDisplayEnabled: mode === "on" });
          enabled = mode === "on";
        } catch {
          ctx.ui.notify("Could not save Sigma tool display in sigma-ui.json; setting unchanged", "error");
          return;
        }
      } else if (mode !== "") {
        ctx.ui.notify("Usage: /sigma-tool-display on|off", "warning");
        return;
      }

      ctx.ui.notify(`Sigma tool display is ${enabled ? "on" : "off"} for new tool calls.`, "info");
    },
  });
}
