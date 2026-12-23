import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readProfileName } from "./profile.ts";

test("reads only the profile from the current launch directory", (t) => {
  const a = mkdtempSync(join(tmpdir(), "sigma-profile-a-"));
  const b = mkdtempSync(join(tmpdir(), "sigma-profile-b-"));
  t.after(() => { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }); });
  const put = (dir: string, value: string) => writeFileSync(join(dir, "pi-profile.json"), value);
  assert.equal(readProfileName(a), null);
  put(a, JSON.stringify({ profile: "code" }));
  put(b, JSON.stringify({ profile: "ui-designer" }));
  assert.equal(readProfileName(a), "code");
  assert.equal(readProfileName(b), "ui-designer");
  put(a, JSON.stringify({ profile: "music" }));
  assert.equal(readProfileName(a), "music");
  assert.equal(readProfileName(b), "ui-designer");
  for (const bad of ["{", "null", '{"profile":7}', '{"profile":"bad name"}', '{"profile":"\\u001b[31m"}']) {
    put(a, bad);
    assert.equal(readProfileName(a), null);
  }
});
