import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readUiSettings, uiSettingsDirectory, updateUiSettings } from "./ui-settings.ts";

test("shares UI settings across launches and carries forward the legacy footer style", (t) => {
  const base = mkdtempSync(join(tmpdir(), "sigma-ui-settings-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const instance = join(base, "launch");
  mkdirSync(instance);
  writeFileSync(join(instance, "pi-profile.json"), JSON.stringify({ agentDir: base }));

  assert.equal(uiSettingsDirectory(base), base);
  assert.deepEqual(readUiSettings(base), { footerStyle: "native", toolDisplayEnabled: true, toolDisplayAi: false });
  writeFileSync(join(base, "footer-style"), "claude\n");

  const shared = uiSettingsDirectory(instance);
  assert.equal(shared, base);
  assert.equal(readUiSettings(shared).footerStyle, "claude");
  updateUiSettings(shared, { toolDisplayEnabled: false });
  assert.deepEqual(readUiSettings(base), { footerStyle: "claude", toolDisplayEnabled: false, toolDisplayAi: false });

  updateUiSettings(base, { footerStyle: "native" });
  assert.deepEqual(readUiSettings(shared), { footerStyle: "native", toolDisplayEnabled: false, toolDisplayAi: false });
  assert.equal(readFileSync(join(base, "footer-style"), "utf8"), "claude\n");
});

test("does not overwrite broken settings", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sigma-ui-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "sigma-ui.json");
  writeFileSync(path, "{");

  assert.throws(() => updateUiSettings(dir, { toolDisplayEnabled: false }), SyntaxError);
  assert.equal(readFileSync(path, "utf8"), "{");
});
