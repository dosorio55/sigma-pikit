import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

export type FooterStyle = "native" | "claude";

type UiSettings = {
  footerStyle: FooterStyle;
  toolDisplayEnabled: boolean;
  toolDisplayAi: boolean;
};

export function uiSettingsDirectory(agentDir = getAgentDir()): string {
  try {
    const profile = JSON.parse(readFileSync(join(agentDir, "pi-profile.json"), "utf8"));
    if (typeof profile?.agentDir === "string" && isAbsolute(profile.agentDir)) {
      return profile.agentDir;
    }
  } catch {
    // A standalone Pi launch has no profile metadata.
  }
  return agentDir;
}

function readOptionalFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
    return undefined;
  }
}

export function readUiSettings(directory: string): UiSettings {
  const raw = readOptionalFile(join(directory, "sigma-ui.json"));
  if (raw === undefined) {
    const legacy = readOptionalFile(join(directory, "footer-style"));
    return { footerStyle: legacy?.trim() === "claude" ? "claude" : "native", toolDisplayEnabled: true, toolDisplayAi: false };
  }

  const data = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("sigma-ui.json must contain an object");
  }

  return {
    ...data,
    footerStyle: data.footerStyle === "claude" ? "claude" : "native",
    toolDisplayEnabled: data.toolDisplayEnabled !== false,
    toolDisplayAi: data.toolDisplayAi === true,
  };
}

export function updateUiSettings(directory: string, change: Partial<UiSettings>): void {
  const path = join(directory, "sigma-ui.json");
  const settings = { ...readUiSettings(directory), ...change };
  const temp = `${path}.${randomUUID()}.tmp`;

  try {
    writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
