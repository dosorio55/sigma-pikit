import { join } from "node:path";
import type { ExtensionAPI, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Container, Text, type Component } from "@earendil-works/pi-tui";
import { readUiSettings, uiSettingsDirectory, updateUiSettings } from "../ui-settings.ts";
import { dollars, monthlyToolCost } from "./cost.ts";
import { renderEditDiff } from "./edit-diff.ts";
import { activityLabels } from "./labels.ts";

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
  let ai = false;
  try {
    const settings = readUiSettings(settingsDir);
    enabled = settings.toolDisplayEnabled;
    ai = settings.toolDisplayAi;
  } catch {
    // Keep the defaults if the settings file cannot be read.
  }

  const labels = activityLabels(pi, () => enabled, () => ai);
  host.registerToolRenderer((name, next) => enabled ? labels.render(name, resolveRenderer(name, next)) : next());

  pi.registerCommand("sigma-tool-display", {
    description: "Toggle Sigma tool display or its optional AI captions",
    async handler(args, ctx) {
      const mode = args.trim();
      if (mode && !["on", "off", "ai on", "ai off"].includes(mode)) {
        ctx.ui.notify("Usage: /sigma-tool-display [on|off|ai on|ai off]", "warning");
        return;
      }
      if (mode) {
        const change = mode.startsWith("ai ") ? { toolDisplayAi: mode === "ai on" } : { toolDisplayEnabled: mode === "on" };
        try {
          updateUiSettings(settingsDir, change);
          enabled = change.toolDisplayEnabled ?? enabled;
          ai = change.toolDisplayAi ?? ai;
        } catch {
          ctx.ui.notify("Could not save Sigma tool display in sigma-ui.json; setting unchanged", "error");
          return;
        }
        if (!enabled || !ai) {
          labels.stop();
        }
      }

      ctx.ui.notify(`Sigma tool display is ${enabled ? "on" : "off"} · AI captions ${ai ? "on" : "off"}`, "info");
    },
  });

  pi.registerCommand("sigma-tool-cost", {
    description: "Show estimated AI caption cost for this month",
    async handler(_args, ctx) {
      const now = new Date();
      try {
        const usage = await monthlyToolCost([join(settingsDir, "sessions"), ctx.sessionManager.getSessionDir()], now);
        const month = now.toLocaleDateString(undefined, { month: "long", year: "numeric" });
        const cost = !usage.calls ? "$0.00" : usage.calls === usage.unpriced ? "Cost unavailable" : dollars(usage.cost);
        const missing = usage.unpriced ? ` · ${usage.unpriced} unpriced` : "";
        ctx.ui.notify(`${month} so far · ${usage.calls} AI calls · ${usage.tokens.toLocaleString()} tokens · ${cost} API-equivalent${missing}`, "info");
      } catch (error) {
        ctx.ui.notify(`Could not read local tool caption usage: ${error instanceof Error ? error.message : String(error)}`, "warning");
      }
    },
  });
}
