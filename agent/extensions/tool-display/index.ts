import { stripVTControlCharacters } from "node:util";
import type { ExtensionAPI, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Box, Container, Text, type Component } from "@earendil-works/pi-tui";

type Renderers = Pick<ToolDefinition, "renderShell" | "renderCall" | "renderResult">;
type Resolver = (name: string, next: () => Renderers | undefined) => Renderers | undefined;
type DiffContext = Parameters<NonNullable<Renderers["renderResult"]>>[3] & {
  outputPad?: number;
  keyHint?: (id: string, action: string) => string;
};

const DIFF_PREVIEW_LINES = 16;

class EditCall extends Container {
  native?: Component;
  nativeState = {};
  settled = false;
}

function displayText(text: string): string {
  return stripVTControlCharacters(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}

function renderEditDiff(diff: string, theme: Theme, context: DiffContext) {
  const lines = diff.split("\n");
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.startsWith("+")) added++;
    if (line.startsWith("-")) removed++;
  }

  const args = context.args as { path?: unknown; file_path?: unknown } | undefined;
  const path = args?.file_path ?? args?.path;
  const title = theme.fg("toolTitle", theme.bold("edit"));
  const target = typeof path === "string" ? ` ${theme.fg("accent", displayText(path))}` : "";
  const counts = `${theme.fg("toolDiffAdded", `+${added}`)} ${theme.fg("toolDiffRemoved", `−${removed}`)}`;
  const visible = context.expanded ? lines : lines.slice(0, DIFF_PREVIEW_LINES);
  const body = visible.map((line) => {
    const color = line.startsWith("+") ? "toolDiffAdded" : line.startsWith("-") ? "toolDiffRemoved" : "toolDiffContext";
    return theme.fg(color, displayText(line));
  });

  const remaining = lines.length - visible.length;
  if (remaining > 0) {
    const hint = context.keyHint?.("app.tools.expand", "to expand");
    body.push(theme.fg("muted", `… ${remaining} more lines${hint ? ` · ${hint}` : ""}`));
  }

  const panel = new Box(context.outputPad ?? 1, 1, (text) => theme.bg("toolSuccessBg", text));
  panel.addChild(new Text(`${title}${target}  ${counts}\n\n${body.join("\n")}`, 0, 0));
  return panel;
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
        const diff = (result.details as { diff?: unknown } | undefined)?.diff;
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
        return renderEditDiff(diff, theme, context);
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
  host.registerToolRenderer?.(resolveRenderer);
}
