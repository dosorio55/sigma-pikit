import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import profiles from "./index.ts";

test("kept chats record and resume under the new profile only after reload starts it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sigma-profiles-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  for (const name of ["code", "study"]) {
    const path = join(dir, "profiles", name);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "AGENTS.md"), name);
  }
  writeFileSync(join(dir, "profiles/active"), "code\n");
  symlinkSync("profiles/code/AGENTS.md", join(dir, "AGENTS.md"));

  const entries: Array<{ type: string; customType: string; data: { profile: string } }> = [];
  type Handler = (args: string, ctx: ExtensionCommandContext) => Promise<void>;
  type Hook = (event: Record<string, unknown>, ctx: ExtensionCommandContext) => unknown;
  let command!: Handler;
  const hooks = new Map<string, Hook>();
  const bind = () => {
    hooks.clear();
    profiles({
      registerCommand(_name: string, options: { handler: Handler }) { command = options.handler; },
      on(event: string, handler: Hook) { hooks.set(event, handler); },
      appendEntry(customType: string, data: { profile: string }) { entries.push({ type: "custom", customType, data }); },
    } as unknown as ExtensionAPI);
  };
  let skipReloadStart = false;
  let newSessions = 0;
  const selections: Array<(options: string[]) => string | undefined> = [];
  const expectSessionOptions = (options: string[]) => {
    assert.deepEqual(options, ["Keep current session", "Start a new session"]);
  };
  const ctx = {
    hasUI: true,
    sessionManager: { getSessionId: () => "same-session", getEntries: () => entries },
    ui: {
      notify() {},
      async select(_title: string, options: string[]) {
        const select = selections.shift();
        assert.ok(select, "unexpected picker");
        return select(options);
      },
    },
    async waitForIdle() {},
    async newSession() { newSessions++; return { cancelled: false }; },
    async reload() {
      if (skipReloadStart) return;
      bind();
      hooks.get("session_start")!({ reason: "reload" }, ctx);
    },
  } as unknown as ExtensionCommandContext;
  const guidance = () => hooks.get("before_agent_start")!({ systemPrompt: "Base prompt" }, ctx) as
    { systemPrompt: string } | undefined;
  const activeConfig = () => readFileSync(join(dir, "AGENTS.md"), "utf8");

  bind();
  hooks.get("session_start")!({ reason: "startup" }, ctx);
  assert.equal(guidance(), undefined);

  selections.push(() => "study", (options) => { expectSessionOptions(options); });
  await command("", ctx);
  assert.equal(activeConfig(), "code");
  assert.equal(newSessions, 0);
  assert.deepEqual(entries.map((entry) => entry.data.profile), ["code"]);

  selections.push(() => "study", (options) => {
    expectSessionOptions(options);
    return options[0];
  });
  await command("", ctx);
  assert.equal(newSessions, 0);
  assert.equal(activeConfig(), "study");
  assert.deepEqual(entries.map((entry) => entry.data.profile), ["code", "study"]);
  assert.match(guidance()?.systemPrompt ?? "", /^Base prompt\n\nThe active profile is "study".*tool calls/);

  skipReloadStart = true;
  await assert.rejects(command("code --keep", ctx), /restored "study"/);
  assert.equal(activeConfig(), "study");
  assert.deepEqual(entries.map((entry) => entry.data.profile), ["code", "study"]);

  const savedSession = join(dir, "session.jsonl");
  writeFileSync(savedSession, entries.map((entry) => JSON.stringify(entry)).join("\n"));
  selections.push(() => "code", (options) => {
    expectSessionOptions(options);
    return options[1];
  });
  await command("", ctx);
  assert.equal(newSessions, 1);
  assert.equal(activeConfig(), "code");

  await command("code --new", ctx);
  assert.equal(newSessions, 2);
  await hooks.get("session_before_switch")!({ reason: "resume", targetSessionFile: savedSession }, ctx);
  assert.equal(activeConfig(), "study");
  bind();
  hooks.get("session_start")!({ reason: "resume" }, ctx);
  assert.match(guidance()?.systemPrompt ?? "", /active profile is "study"/);
});
