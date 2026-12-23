import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const VALID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Read pi-profile-switch's per-launch metadata, without depending on the package. */
export function readProfileName(agentDir: string): string | null {
  try {
    const data: unknown = JSON.parse(readFileSync(join(agentDir, "pi-profile.json"), "utf8"));
    if (!data || typeof data !== "object" || !("profile" in data)) return null;
    const name = data.profile;
    return typeof name === "string" && VALID.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** Called only when the footer updates its session state; no watchers or polling. */
export function activeProfile(): string | null {
  return readProfileName(getAgentDir());
}
