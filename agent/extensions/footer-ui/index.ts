import type { ExtensionAPI, ExtensionContext, Theme, ReadonlyFooterDataProvider } from "@earendil-works/pi-coding-agent";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { TUI } from "@earendil-works/pi-tui";
import { visibleWidth, truncateToWidth } from "@earendil-works/pi-tui";

import { formatTokens, formatCost } from "./format.ts";
import { activeProfile } from "./profile.ts";
import { readUiSettings, uiSettingsDirectory, updateUiSettings, type FooterStyle } from "../ui-settings.ts";

interface Part {
  text: string;
  side: "l" | "r";
  drop: number;
}

interface Usage {
  cost: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  lastContextTokens: number;
}

/** Suma tokens/coste de todos los mensajes del asistente en la rama actual. */
function collectUsage(ctx: ExtensionContext): Usage {
  const branch = ctx.sessionManager?.getBranch?.() ?? [];
  const u: Usage = { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastContextTokens: 0 };

  for (const entry of branch as Array<{ type: string; message?: { role: string; usage?: AssistantMessage["usage"]; stopReason?: string } }>) {
    if (entry.type !== "message" || entry.message?.role !== "assistant") continue;
    const m = entry.message;
    if (!m.usage || m.stopReason === "error" || m.stopReason === "aborted") continue;
    u.cost += m.usage.cost.total;
    u.input += m.usage.input;
    u.output += m.usage.output;
    u.cacheRead += m.usage.cacheRead;
    u.cacheWrite += m.usage.cacheWrite;
    u.lastContextTokens = m.usage.input + m.usage.output + m.usage.cacheRead + m.usage.cacheWrite;
  }
  return u;
}

/** Barra de 10 caracteres coloreada por cuánto contexto se ha usado. */
function contextBar(theme: Theme, pct: number): string {
  const width = 10;
  const filled = Math.max(0, Math.min(width, Math.round((pct / 100) * width)));
  const token = pct >= 90 ? "error" : pct >= 70 ? "warning" : "success";
  const on = theme.fg(token, "█".repeat(filled));
  const off = theme.fg("dim", "░".repeat(width - filled));
  return on + off;
}

/** Color del nivel de thinking, para que se lea de un vistazo. */
function thinkingColor(level: string): Parameters<Theme["fg"]>[0] {
  switch (level) {
    case "off": return "dim";
    case "minimal": return "muted";
    case "low": return "warning";
    case "medium": return "success";
    default: return "accent"; // high / xhigh / max
  }
}

/** Ruta absoluta abreviada con ~ para el home. */
function formatPath(cwd: string): string {
  const home = process.env.HOME ?? "";
  return home && cwd.startsWith(home) ? "~" + cwd.slice(home.length) : cwd;
}

const claudeAliases = new Map([
  ["luna", "Haiku"],
  ["terra", "Sonnet"],
  ["sol", "Opus 5.5"],
]);

function footerModelAlias(model: ExtensionContext["model"], style: FooterStyle): string | undefined {
  if (style !== "claude") return undefined;

  const family = /^gpt-6(?:\.\d+)?-(luna|terra|sol)$/.exec(model?.id ?? "")?.[1];
  return family ? claudeAliases.get(family) : undefined;
}

/**
 * Reúne todas las partes de la línea principal (todo menos la ruta), cada una
 * con su prioridad de eliminación cuando falta espacio.
 */
function buildParts(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  theme: Theme,
  branch: string | null,
  profile: string | null,
  style: FooterStyle,
  alias: string | undefined,
): Part[] {
  const dim = (t: string) => theme.fg("dim", t);
  const parts: Part[] = [];

  const modelName = alias ?? ctx.model?.name ?? ctx.model?.id ?? "no-model";
  let model = style === "claude" ? modelName : theme.fg("accent", "π ") + modelName;
  if (style === "native" && ctx.model?.provider) {
    model += " " + dim(`(${ctx.model.provider})`);
  }
  parts.push({ text: model, side: "l", drop: 0 });

  // Indicador de modo: es lo único que dice qué configuración está cargada, y no
  // se puede deducir de nada más en pantalla. Por eso aguanta más que la rama o
  // los tokens cuando falta sitio, aunque no es intocable como el modelo.
  if (profile) {
    parts.push({ text: dim("◆ ") + theme.fg("accent", profile), side: "l", drop: 60 });
  }

  if (branch) {
    parts.push({ text: theme.fg("success", branch), side: "l", drop: 40 });
  }

  const u = collectUsage(ctx);

  const window = ctx.model?.contextWindow ?? 0;
  if (window > 0) {
    const pct = (u.lastContextTokens / window) * 100;
    parts.push({ text: contextBar(theme, pct), side: "r", drop: 20 });
    const label = `${formatTokens(u.lastContextTokens)}/${formatTokens(window)} ${pct.toFixed(0)}%`;
    parts.push({ text: theme.fg("muted", label), side: "r", drop: 50 });
  }

  const tok: string[] = [
    dim("↑") + theme.fg("muted", formatTokens(u.input)),
    dim("↓") + theme.fg("muted", formatTokens(u.output)),
  ];
  const promptTokens = u.input + u.cacheRead + u.cacheWrite;
  if (promptTokens > 0) {
    const hit = (u.cacheRead / promptTokens) * 100;
    tok.push(dim("⚡") + theme.fg("muted", `${hit.toFixed(0)}%`));
  }
  parts.push({ text: tok.join(" "), side: "r", drop: 25 });

  const level = pi.getThinkingLevel();
  parts.push({ text: theme.fg(thinkingColor(level), level.toUpperCase()), side: "r", drop: 45 });

  parts.push({ text: dim("$") + theme.fg("muted", formatCost(u.cost)), side: "r", drop: 0 });

  return parts;
}

/** Ancho que ocupan varias partes unidas por separadores de 2 espacios. */
function groupWidth(parts: Part[]): number {
  if (parts.length === 0) return 0;
  return parts.reduce((w, p) => w + visibleWidth(p.text), 0) + 2 * (parts.length - 1);
}

/**
 * Compone la línea final: izquierda pegada al borde izquierdo, derecha al
 * derecho, relleno en medio (space-between). Si no cabe, elimina partes por
 * prioridad hasta que quepa; como última red, recorta.
 */
const MARGIN_L = 1;
const MARGIN_R = 2;

function compose(width: number, parts: Part[]): string {
  const active = parts.filter((p) => p.text);
  const sep = "  ";

  const fits = () => {
    const l = groupWidth(active.filter((p) => p.side === "l"));
    const r = groupWidth(active.filter((p) => p.side === "r"));
    return MARGIN_L + l + 1 + r + MARGIN_R <= width;
  };

  while (!fits()) {
    const victim = active
      .filter((p) => p.drop > 0)
      .sort((a, b) => a.drop - b.drop)[0];
    if (!victim) break;
    active.splice(active.indexOf(victim), 1);
  }

  const leftStr = active.filter((p) => p.side === "l").map((p) => p.text).join(sep);
  const rightStr = active.filter((p) => p.side === "r").map((p) => p.text).join(sep);

  const avail = Math.max(0, width - MARGIN_L - MARGIN_R);
  const rightW = visibleWidth(rightStr);

  if (rightW >= avail) {
    return " ".repeat(MARGIN_L) + truncateToWidth(rightStr, avail);
  }

  const finalLeft = truncateToWidth(leftStr, Math.max(0, avail - rightW - 1));
  const gap = Math.max(1, avail - visibleWidth(finalLeft) - rightW);

  return " ".repeat(MARGIN_L) + finalLeft + " ".repeat(gap) + rightStr;
}

function buildPathLine(
  ctx: ExtensionContext,
  theme: Theme,
  width: number,
  aliased: boolean,
  quota: string | undefined,
): string {
  const path = " ".repeat(MARGIN_L) + formatPath(ctx.cwd ?? process.cwd());
  const available = Math.max(0, width - MARGIN_R);
  const marker = aliased && available >= 2 ? " π" : "";
  const left = truncateToWidth(path, available - visibleWidth(marker)) + marker;
  const gap = available - visibleWidth(left) - visibleWidth(quota ?? "");

  if (quota && gap >= 2) {
    return theme.fg("dim", left) + " ".repeat(gap) + theme.fg("muted", quota);
  }

  return theme.fg("dim", left);
}

export default function footerUI(pi: ExtensionAPI) {
  let profile: string | null = null;
  const settingsDir = uiSettingsDirectory();

  function setFooter(ctx: ExtensionContext, style: FooterStyle) {
    ctx.ui.setFooter((tui: TUI, theme: Theme, footerData: ReadonlyFooterDataProvider) => ({
      dispose: footerData.onBranchChange(() => tui.requestRender()),
      invalidate() {},
      render(width: number): string[] {
        const branch = footerData.getGitBranch();
        try {
          const quota = footerData.getExtensionStatuses().get("sigma-codex-quota");
          const alias = footerModelAlias(ctx.model, style);
          return [
            buildPathLine(ctx, theme, width, alias !== undefined, quota),
            compose(width, buildParts(pi, ctx, theme, branch, profile, style, alias)),
          ];
        } catch {
          return [];
        }
      },
    }));
  }

  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;

    profile = activeProfile();
    try {
      setFooter(ctx, readUiSettings(settingsDir).footerStyle);
    } catch {
      setFooter(ctx, "native");
      ctx.ui.notify("Could not read sigma-ui.json; using the native footer style", "warning");
    }
  });

  function applyStyle(ctx: ExtensionContext, style: FooterStyle) {
    try {
      updateUiSettings(settingsDir, { footerStyle: style });
      setFooter(ctx, style);
      ctx.ui.notify(style === "claude" ? "Claude footer style" : "Native footer style", "info");
    } catch {
      ctx.ui.notify("Could not apply footer style", "error");
    }
  }

  function registerStyleCommand(name: string, description: string, claudeOption: string, nativeOption: string) {
    const options = [
      { value: claudeOption, label: claudeOption, description: "Use Claude model aliases", style: "claude" },
      { value: nativeOption, label: nativeOption, description: "Use original model names", style: "native" },
    ] as const;

    pi.registerCommand(name, {
      description,
      getArgumentCompletions: (prefix) => options.filter((option) => option.value.startsWith(prefix)),
      handler: async (args, ctx) => {
        if (!ctx.hasUI) return;

        const input = args.trim();
        const choice = input || await ctx.ui.select(description, options.map((option) => option.value));
        if (choice === undefined) return;

        const selected = options.find((option) => option.value === choice);
        if (!selected) {
          ctx.ui.notify(`Usage: /${name} [${claudeOption}|${nativeOption}]`, "warning");
          return;
        }

        applyStyle(ctx, selected.style);
      },
    });
  }

  registerStyleCommand("footer-ui", "Choose a footer style", "claude", "native");
  registerStyleCommand("claude-mode", "Use Claude model aliases?", "on", "off");
}
