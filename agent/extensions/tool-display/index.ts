import { stripVTControlCharacters } from "node:util";
import type { ExtensionAPI, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Box, Container, Text, type Component } from "@earendil-works/pi-tui";
import { readUiSettings, uiSettingsDirectory, updateUiSettings } from "../ui-settings.ts";

type Renderers = Pick<ToolDefinition, "renderShell" | "renderCall" | "renderResult">;
type Resolver = (name: string, next: () => Renderers | undefined) => Renderers | undefined;
type DiffContext = Parameters<NonNullable<Renderers["renderResult"]>>[3] & {
  outputPad?: number;
  keyHint?: (id: string, action: string) => string;
};

const DIFF_PREVIEW_LINES = 16;
const MIN_SPLIT_WIDTH = 120;
const SPLIT_SEPARATOR = " │ ";

class EditCall extends Container {
  native?: Component;
  nativeState = {};
  settled = false;
}

function displayText(text: string): string {
  return stripVTControlCharacters(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}

function colorDiffLine(line: string, theme: Theme) {
  const color = line.startsWith("+") ? "toolDiffAdded" : line.startsWith("-") ? "toolDiffRemoved" : "toolDiffContext";
  return theme.fg(color, displayText(line));
}

function splitDiffRows(lines: string[]) {
  const rows: [string, string][] = [];
  let removed: string[] = [];
  let added: string[] = [];

  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      rows.push([removed[i] ?? "", added[i] ?? ""]);
    }
    removed = [];
    added = [];
  }

  for (const line of lines) {
    if (line.startsWith("-")) {
      removed.push(line);
    } else if (line.startsWith("+")) {
      added.push(line);
    } else {
      flush();
      rows.push([line, line]);
    }
  }
  flush();
  return rows;
}

function renderSplitRow([left, right]: [string, string], width: number, theme: Theme) {
  const available = width - SPLIT_SEPARATOR.length;
  const leftWidth = Math.floor(available / 2);
  const rightWidth = available - leftWidth;
  const leftLines = new Text(colorDiffLine(left, theme), 0, 0).render(leftWidth);
  const rightLines = new Text(colorDiffLine(right, theme), 0, 0).render(rightWidth);
  const separator = theme.fg("muted", SPLIT_SEPARATOR);
  const blankLeft = " ".repeat(leftWidth);

  return Array.from({ length: Math.max(1, leftLines.length, rightLines.length) }, (_, i) =>
    `${leftLines[i] ?? blankLeft}${separator}${rightLines[i] ?? ""}`,
  );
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
  const heading = new Text(`${title}${target}  ${counts}`, 0, 0);
  const limit = context.expanded ? Infinity : DIFF_PREVIEW_LINES;
  let splitRows: ReturnType<typeof splitDiffRows> | undefined;
  let cached: { width: number; lines: string[] } | undefined;

  const panel = new Box(context.outputPad ?? 1, 1, (text) => theme.bg("toolSuccessBg", text));
  panel.addChild({
    invalidate() {
      cached = undefined;
    },
    render(width) {
      if (cached?.width === width) {
        return cached.lines;
      }

      const split = width >= MIN_SPLIT_WIDTH;
      let body: string[];
      let remaining: number;
      if (split) {
        splitRows ??= splitDiffRows(lines);
        body = splitRows.slice(0, limit).flatMap((row) => renderSplitRow(row, width, theme));
        remaining = splitRows.length - limit;
      } else {
        const visible = lines.slice(0, limit).map((line) => colorDiffLine(line, theme));
        body = new Text(visible.join("\n"), 0, 0).render(width);
        remaining = lines.length - limit;
      }

      const output = [...heading.render(width), "", ...body];
      if (remaining > 0) {
        const hint = context.keyHint?.("app.tools.expand", "to expand");
        const unit = split ? "rows" : "lines";
        const notice = theme.fg("muted", `… ${remaining} more ${unit}${hint ? ` · ${hint}` : ""}`);
        output.push(...new Text(notice, 0, 0).render(width));
      }

      cached = { width, lines: output };
      return cached.lines;
    },
  });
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
