import { stripVTControlCharacters } from "node:util";
import { getLanguageFromPath, highlightCode, type Theme } from "@earendil-works/pi-coding-agent";
import { Box, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

type Kind = " " | "+" | "-";
type DiffLine = { kind: Kind; text: string; old?: string; new?: string };
type Side = "old" | "new";
type Cell = { line: DiffLine; side: Side };
type Row = [Cell?, Cell?];

const PREVIEW_ROWS = 16;
const MIN_SPLIT_WIDTH = 120;
const changeColors = { "+": "toolDiffAdded", "-": "toolDiffRemoved" } as const;

function displayText(text: string) {
  return stripVTControlCharacters(text).replace(/\t/g, "    ").replace(/[\x00-\x1f\x7f-\x9f]/g, "");
}

function gap(): DiffLine {
  return { kind: " ", text: "…" };
}

function parsePatch(patch: string) {
  const lines: DiffLine[] = [];
  let oldNumber = 0;
  let newNumber = 0;
  let inHunk = false;

  for (const raw of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      if (inHunk) {
        lines.push(gap());
      }
      oldNumber = Number(hunk[1]);
      newNumber = Number(hunk[2]);
      inHunk = true;
      continue;
    }

    const kind = raw[0];
    if (inHunk && (kind === " " || kind === "+" || kind === "-")) {
      lines.push({
        kind,
        old: kind === "+" ? undefined : String(oldNumber++),
        new: kind === "-" ? undefined : String(newNumber++),
        text: displayText(raw.slice(1)),
      });
    }
  }
  return lines;
}

function parseDiff(diff: string, patch?: string): DiffLine[] {
  const lines = patch ? parsePatch(patch) : [];
  if (lines.length > 0) {
    if (/^ +\.\.\.$/.test(diff.split("\n", 1)[0])) {
      lines.unshift(gap());
    }
    if (/\n +\.\.\.\s*$/.test(diff)) {
      lines.push(gap());
    }
    return lines;
  }

  let offset = 0;
  return diff.split("\n").flatMap((raw): DiffLine[] => {
    if (/^ +\.\.\.$/.test(raw)) {
      return [gap()];
    }

    const match = /^([ +\-]) *(\d+) (.*)$/.exec(raw);
    if (!match) {
      return raw ? [{ kind: " ", text: displayText(raw) }] : [];
    }

    const kind = match[1] as Kind;
    const number = match[2];
    const text = displayText(match[3]);
    if (kind === "+") {
      offset++;
      return [{ kind, text, new: number }];
    }
    if (kind === "-") {
      offset--;
      return [{ kind, text, old: number }];
    }
    return [{ kind, text, old: number, new: String(Number(number) + offset) }];
  });
}

function splitRows(lines: DiffLine[]) {
  const rows: Row[] = [];
  let removed: Cell[] = [];
  let added: Cell[] = [];

  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      rows.push([removed[i], added[i]]);
    }
    removed = [];
    added = [];
  }

  for (const line of lines) {
    if (line.kind === "-") {
      removed.push({ line, side: "old" });
    } else if (line.kind === "+") {
      added.push({ line, side: "new" });
    } else {
      flush();
      rows.push([{ line, side: "old" }, { line, side: "new" }]);
    }
  }
  flush();
  return rows;
}

function rowBackground(kind: "+" | "-", theme: Theme & { appearance?: "light" | "dark" }) {
  const light = theme.appearance === "light";
  if (theme.getColorMode?.() === "256color") {
    const index = kind === "+" ? (light ? 194 : 22) : (light ? 224 : 52);
    return `\x1b[48;5;${index}m`;
  }
  const rgb = kind === "+" ? (light ? "221;240;216" : "43;62;42") : (light ? "248;224;224" : "48;34;43");
  return `\x1b[48;2;${rgb}m`;
}

function renderCell(
  cell: Cell | undefined,
  width: number,
  gutter: number,
  theme: Theme,
  highlighted: (line: DiffLine) => string,
) {
  if (!cell) {
    return [renderGutter("", gutter, theme) + " ".repeat(width - gutter)];
  }

  const { line, side } = cell;
  const color = line.kind === " " ? undefined : changeColors[line.kind];
  const bg = line.kind === " " ? "" : rowBackground(line.kind, theme);
  const codeWidth = width - gutter;
  const code = wrapTextWithAnsi(highlighted(line), codeWidth);

  return (code.length ? code : [""]).map((segment, i) => {
    const number = i === 0 ? (line[side] ?? "") : "";
    const bar = color ? theme.fg(color, "▎") : " ";
    const label = theme.fg(color ?? "muted", number.padStart(gutter - 4));
    const body = truncateToWidth(segment, codeWidth, "", true);
    const row = `${bar}${label} ${theme.fg("muted", "│")} ${body}`;
    // Foreground styling can contain a full reset; keep the tint through the padded cell.
    return bg ? `${bg}${row.replace(/\x1b\[(?:0|49)?m/g, `$&${bg}`)}\x1b[49m` : row;
  });
}

function renderGutter(label: string, width: number, theme: Theme) {
  return theme.fg("muted", ` ${label.padStart(width - 4)} │ `);
}

export function renderEditDiff(
  diff: string,
  patch: string | undefined,
  path: string,
  theme: Theme,
  context: { expanded: boolean; outputPad?: number; keyHint?: (id: string, action: string) => string },
) {
  const lines = parseDiff(diff, patch);
  let added = 0;
  let removed = 0;
  let gutter = 7;

  for (const line of lines) {
    if (line.kind === "+") {
      added++;
    } else if (line.kind === "-") {
      removed++;
    }
    gutter = Math.max(gutter, (line.old?.length ?? 0) + 4, (line.new?.length ?? 0) + 4);
  }

  const title = theme.fg("warning", theme.bold(`edit${path ? ` ${displayText(path)}` : ""}`));
  const language = path ? getLanguageFromPath(path) : undefined;
  const limit = context.expanded ? Infinity : PREVIEW_ROWS;
  const total = added + removed;
  const addBars = added && removed ? Math.max(1, Math.min(15, Math.round(16 * added / total))) : added ? 16 : 0;
  const removeBars = total ? 16 - addBars : 0;
  let paired: Row[] | undefined;
  let syntax = new WeakMap<DiffLine, string>();
  let cached: { width: number; lines: string[] } | undefined;

  function highlight(line: DiffLine) {
    const saved = syntax.get(line);
    if (saved !== undefined) {
      return saved;
    }
    const text = language && line.text ? highlightCode(line.text, language)[0] : undefined;
    const styled = text ?? theme.fg("toolOutput", line.text);
    syntax.set(line, styled);
    return styled;
  }

  const panel = new Box(context.outputPad ?? 1, 1);
  panel.addChild({
    invalidate() {
      cached = undefined;
      syntax = new WeakMap();
    },
    render(width) {
      if (width <= 0) {
        return [];
      }
      if (cached?.width === width) {
        return cached.lines;
      }

      const split = width >= MIN_SPLIT_WIDTH && width >= 2 * (gutter + 3) + 1;
      const counts = `${theme.fg("toolDiffAdded", `+${added}`)} ${theme.fg("toolDiffRemoved", `−${removed}`)}`;
      let summary = `↳ diff ${counts} ${split ? "split" : "unified"}`;
      if (total && visibleWidth(summary) + 19 <= width) {
        const bar = theme.fg("toolDiffAdded", "━".repeat(addBars)) + theme.fg("toolDiffRemoved", "━".repeat(removeBars));
        summary += ` [${bar}]`;
      }
      const rows = [
        truncateToWidth(title, width, "…"),
        truncateToWidth(summary, width, "…"),
        theme.fg("muted", "─".repeat(width)),
      ];

      let remaining: number;
      if (split) {
        paired ??= splitRows(lines);
        const leftWidth = Math.floor((width - 1) / 2);
        const rightWidth = width - leftWidth - 1;
        const divider = theme.fg("muted", "│");
        const blank = (cellWidth: number) => renderGutter("", gutter, theme) + " ".repeat(cellWidth - gutter);
        const oldHeader = truncateToWidth(renderGutter("old", gutter, theme), leftWidth, "", true);
        rows.push(oldHeader + divider + renderGutter("new", gutter, theme));

        for (const [left, right] of paired.slice(0, limit)) {
          const oldRows = renderCell(left, leftWidth, gutter, theme, highlight);
          const newRows = renderCell(right, rightWidth, gutter, theme, highlight);
          for (let i = 0; i < Math.max(oldRows.length, newRows.length); i++) {
            rows.push(`${oldRows[i] ?? blank(leftWidth)}${divider}${newRows[i] ?? blank(rightWidth)}`);
          }
        }
        remaining = paired.length - limit;
      } else {
        for (const line of lines.slice(0, limit)) {
          if (width > gutter + 1) {
            rows.push(...renderCell({ line, side: line.kind === "+" ? "new" : "old" }, width, gutter, theme, highlight));
          } else {
            rows.push(truncateToWidth(highlight(line), width, "…"));
          }
        }
        remaining = lines.length - limit;
      }

      if (remaining > 0) {
        const hint = context.keyHint?.("app.tools.expand", "to expand");
        const unit = split ? "rows" : "lines";
        const notice = `… ${remaining} more ${unit}${hint ? ` · ${hint}` : ""}`;
        rows.push(theme.fg("muted", truncateToWidth(notice, width, "…")));
      }

      cached = { width, lines: rows };
      return rows;
    },
  });
  return panel;
}
