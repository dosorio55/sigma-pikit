import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

export type FooterStyle = "native" | "claude";

export function readFooterStyle(path: string): FooterStyle {
  try {
    return readFileSync(path, "utf8").trim() === "claude" ? "claude" : "native";
  } catch {
    return "native";
  }
}

export function writeFooterStyle(path: string, style: FooterStyle): void {
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, style + "\n");
  renameSync(temp, path);
}
