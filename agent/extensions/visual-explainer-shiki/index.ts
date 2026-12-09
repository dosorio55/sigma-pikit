import { execFileSync } from "node:child_process";
import { chmodSync, lstatSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function outputDirectory(pi: ExtensionAPI, cwd: string) {
  const override = process.env.VISUAL_EXPLAINER_OUTPUT_DIR?.trim();
  if (override) return resolve(override);

  const host = pi as ExtensionAPI & { getSettings?: () => { visualExplainer?: { outputDir?: unknown } } };
  const settings = host.getSettings?.();
  const value = settings?.visualExplainer?.outputDir;
  if (value !== undefined && typeof value !== "string") return;
  if (!value?.trim()) return join(homedir(), ".agents", "diagrams");
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return join(homedir(), value.slice(2));
  if (value !== "project") return resolve(cwd, value);

  const env = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR"]) {
    delete env[key];
  }

  let root = cwd;
  try {
    root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\r?\n$/, "");
  } catch {
    // Visual Explainer falls back to cwd outside a Git worktree.
  }

  return join(root, ".agents", "diagrams");
}

function sourceFile(input: string, directory: string) {
  if (!/\.src\.html?$/i.test(input) || !lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return;
  if (realpathSync(directory) !== directory) return;

  const requested = resolve(directory, input);
  const fromRoot = relative(directory, requested);
  if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return;

  const stats = lstatSync(requested, { throwIfNoEntry: false });
  if (!stats?.isFile() || realpathSync(requested) !== requested) return;

  return { path: requested, mode: stats.mode & 0o777 };
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "visual_explainer" || event.input.action !== "render") return;

    const { path, html, filename } = event.input;
    if (typeof path !== "string" || html !== undefined || filename !== undefined) return;

    try {
      const directory = outputDirectory(pi, ctx.cwd);
      if (!directory) return;

      const source = sourceFile(path.trim(), directory);
      if (!source) return;

      const original = readFileSync(source.path, "utf8");
      if (!original.includes("language-")) return;

      const { highlight } = await import("./highlight.ts");
      const updated = await highlight(original);
      if (updated === original) return;

      ctx.signal?.throwIfAborted();
      const current = sourceFile(path.trim(), directory);
      if (current?.path !== source.path || readFileSync(source.path, "utf8") !== original) {
        return { block: true, reason: "The Visual Explainer source changed while highlighting. Render it again." };
      }

      const temporary = mkdtempSync(join(dirname(source.path), ".shiki-"));
      try {
        const draft = join(temporary, "source.html");
        writeFileSync(draft, updated, { mode: current.mode });
        chmodSync(draft, current.mode);
        renameSync(draft, source.path);
      } finally {
        rmSync(temporary, { recursive: true, force: true });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { block: true, reason: `Visual Explainer highlighting failed: ${message}` };
    }
  });
}
