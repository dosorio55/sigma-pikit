import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { readUiSettings } from "../ui-settings.ts";
import footerUI from "./index.ts";

test("suggests both footer command arguments and saves a selection only when made", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sigma-footer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  const commands = new Map<string, Command>();
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  try {
    footerUI({
      on() {},
      registerCommand(name: string, command: Command) { commands.set(name, command); },
    } as unknown as ExtensionAPI);
  } finally {
    if (previous === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = previous;
    }
  }

  const footer = commands.get("footer-ui");
  const claude = commands.get("claude-mode");
  assert.ok(footer?.getArgumentCompletions && claude?.getArgumentCompletions);
  assert.deepEqual((await footer.getArgumentCompletions(""))?.map(({ value }) => value), ["claude", "native"]);
  assert.deepEqual((await claude.getArgumentCompletions("of"))?.map(({ value }) => value), ["off"]);

  let selection: string | undefined = "claude";
  let footerUpdates = 0;
  const ctx = {
    hasUI: true,
    ui: {
      async select(_title: string, options: string[]) {
        assert.deepEqual(options, ["claude", "native"]);
        return selection;
      },
      setFooter() { footerUpdates++; },
      notify() {},
    },
  } as unknown as ExtensionCommandContext;

  await footer.handler("", ctx);
  assert.equal(footerUpdates, 1);
  assert.equal(readUiSettings(dir).footerStyle, "claude");

  selection = undefined;
  await footer.handler("", ctx);
  assert.equal(footerUpdates, 1);
  assert.equal(readUiSettings(dir).footerStyle, "claude");

  await claude.handler("off", ctx);
  assert.equal(footerUpdates, 2);
  assert.equal(readUiSettings(dir).footerStyle, "native");
});
