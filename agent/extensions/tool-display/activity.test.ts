import assert from "node:assert/strict";
import { test } from "node:test";
import { toolActivity } from "./activity.ts";

test("groups five structured searches and keeps deterministic captions for mixed Bash", () => {
  const calls = Array.from({ length: 5 }, (_, index) => ({
    name: "ffgrep", args: JSON.stringify({ pattern: `term-${index}` }), status: "success",
  }));
  assert.equal(toolActivity("codemode", undefined, { calls }).text, "Search files ×5");

  const mixed = toolActivity("bash", {
    command: "cd fixture && rg 'a|b' src | head -n 3; git diff --check; custom-step",
  });
  assert.equal(mixed.text, "Search files · Check diff whitespace · more steps");
  assert.equal(mixed.sketch, undefined);
});

test("uses canonical nested status and arguments even when the outer call succeeds", () => {
  const details = { status: "success", calls: [{ name: "bash", args: '{"command":"git status"}', status: "success" }] };
  const nested = {
    complete: true,
    calls: [
      { name: "read", arguments: { path: "src/main.ts" }, status: "error" },
      { name: "bash", arguments: { command: "npm test" }, status: "success" },
    ],
  };
  const result = toolActivity("codemode", undefined, details, nested);
  assert.equal(result.text, "Read main.ts · Run project tests");
  assert.equal(result.failed, 1);
});

test("keeps opaque heredocs out of deterministic captions and sketches only safe words", () => {
  const command = "python3 <<'CUSTOM_END'\nimport json\nprint(json.loads('/home/private-42/data.txt'))\nCUSTOM_END";
  const activity = toolActivity("bash", { command }, { output: "arbitrary-result-literal" });
  assert.equal(activity.text, undefined);
  assert.equal(activity.sketch, "python3 import json print json loads");
  for (const sensitive of ["password=private-value", "'/home/user/.ssh/config'"]) {
    assert.equal(toolActivity("bash", { command: `# ${sensitive}\n${command}` }).sketch, undefined);
  }
});
