import { deepEqual, equal, rejects, throws } from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { configuration } from "./config.mts";
import summary from "./index.ts";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { list, remove, save, show } from "./archive.mts";
import { parse, readHistory } from "./history.ts";

function entry(id: string, parentId: string | null, day: number, role: string, content: string) {
  return { type: "message", id, parentId, timestamp: `2026-01-0${day}T12:00:00Z`, message: { role, content } };
}

test("latest user date and inclusive range retain the right turns, not tools or duplicated forks", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-summary-"));
  try {
    const project = join(root, "project");
    await mkdir(project);
    const entries = [
      { type: "session", cwd: "/work/Project" },
      entry("a", null, 2, "user", "Earlier turn"),
      entry("b", "a", 3, "user", "Latest turn"),
      entry("c", "b", 3, "toolResult", "Tool output"),
      entry("d", "c", 4, "assistant", "Late answer"),
      entry("e", "d", 4, "user", "Today’s turn"),
    ];
    const document = entries.map((item) => JSON.stringify(item)).join("\n");
    await writeFile(join(project, "original.jsonl"), document + "\n{");
    await writeFile(join(project, "fork.jsonl"), document);

    const latest = await readHistory(root, undefined, "2026-01-04");
    deepEqual([...latest.keys()], ["2026-01-03"]);
    deepEqual(latest.get("2026-01-03")?.map((message) => message.text), ["Latest turn", "Late answer"]);

    const range = parse("all 2026-01-02 2026-01-03").range;
    deepEqual([...(await readHistory(root, range)).keys()], ["2026-01-02", "2026-01-03"]);
    deepEqual([...(await readHistory(root, parse("all 2026-01-04").range)).keys()], ["2026-01-04"]);
    throws(() => parse("all 2026-01-03 2026-01-02"));
    throws(() => parse("all 2026-02-31"));
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("daily archive lists only dated Markdown and refreshes the same private file", async () => {
  const previous = process.env.PI_CODING_AGENT_DIR;
  const root = await mkdtemp(join(tmpdir(), "pi-summary-"));
  process.env.PI_CODING_AGENT_DIR = root;
  try {
    deepEqual(await list(), []);
    await save("2026-01-02", "# Friday");
    const settingsPath = join(root, "summary-plugin/settings.json");
    const settings = JSON.parse(await readFile(settingsPath, "utf8"));
    equal(settings.model, "openai/gpt-6-luna");
    equal(settings.modelEffort, "xhigh");
    await writeFile(settingsPath, JSON.stringify({ ...settings, modelEffort: "low" }));
    equal((await configuration()).modelEffort, "low");
    await writeFile(settingsPath, JSON.stringify({ ...settings, modelEffort: "invalid" }));
    await rejects(configuration(), /Invalid summary-plugin modelEffort/);
    await writeFile(settingsPath, JSON.stringify(settings));

    let handler!: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
    summary({ registerCommand: (_name, command) => { handler = command.handler; } } as ExtensionAPI);
    let displayed = "";
    let escape: ((data: string) => unknown) | undefined;
    let cancel = false;
    const context = {
      mode: "tui",
      cwd: "/work/Project",
      sessionManager: {
        getBranch: () => [entry("a", null, 2, "user", "Draw an ER diagram")],
        getSessionName: () => "Diagram",
      },
      modelRegistry: {
        find: (provider: string, id: string) => ({ provider, id, reasoning: true, thinkingLevelMap: { xhigh: "xhigh" } }),
        streamSimple: (_model: unknown, _context: unknown, options: { reasoning: string; signal: AbortSignal }) => {
          if (cancel) {
            deepEqual(escape?.("\x1b"), { consume: true });
            equal(options.signal.aborted, true);
          }

          equal(options.reasoning, "xhigh");
          return { result: async () => ({ stopReason: "stop", content: [{ type: "text", text: JSON.stringify({
            status: "done", brief: "Diagrama ER generado.", summary: "Se usó Archify para documentar las relaciones.",
          }) }] }) };
        },
      },
      ui: {
        onTerminalInput: (handler: typeof escape) => {
          escape = handler;
          return () => { escape = undefined; };
        },
        notify: (message: string, level: string) => { if (level === "error") throw new Error(message); },
        editor: async (_title: string, markdown: string) => { displayed = markdown; },
      },
    } as unknown as ExtensionCommandContext;
    await handler("one", context);
    equal(displayed.includes("**En breve:** Diagrama ER generado.\n\nSe usó Archify"), true);
    equal(escape, undefined);
    displayed = "";
    cancel = true;
    await handler("one", context);
    equal(displayed, "");
    equal(escape, undefined);

    await save("2026-01-05", "# Monday");
    await save("2026-01-05", "# Monday updated");
    deepEqual(await list(), ["2026-01-05", "2026-01-02"]);
    equal(await show("2026-01-05"), "# Monday updated");
    equal((await stat(join(root, "summary-plugin/summaries/2026-01-05.md"))).mode & 0o777, 0o600);
    await rejects(remove("../2026-01-05"), /YYYY-MM-DD/);
    await remove("2026-01-05");
    deepEqual(await list(), ["2026-01-02"]);
  } finally {
    if (previous === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = previous;
    }

    await rm(root, { force: true, recursive: true });
  }
});
