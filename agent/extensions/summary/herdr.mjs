import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { isDate, list, remove, show } from "./archive.mts";

import { configDirectory, initialize } from "./config.mts";

async function openConfig() {
  await initialize();
  const directory = configDirectory();
  const wsl = process.platform === "linux" && Boolean(process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP);
  const windows = process.platform === "win32" || wsl;
  const target = wsl ? execFileSync("wslpath", ["-w", directory], { encoding: "utf8" }).trim() : directory;
  const opener = windows ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  await new Promise((resolve, reject) => {
    const child = spawn(opener, [target], { stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", code => {
      if (code === 0 || (windows && code === 1)) {
        resolve();
      } else {
        reject(new Error(`${opener} could not open ${directory}.`));
      }
    });
  });
}

async function generate(day) {
  const localPi = join(homedir(), ".local", "bin", "pi");
  const extension = fileURLToPath(new URL("./index.ts", import.meta.url));
  const pi = spawn(existsSync(localPi) ? localPi : "pi", [
    "--mode", "rpc", "--no-session", "--no-extensions", "--extension", extension,
    "--no-mcp", "--no-tools", "--no-skills", "--no-prompt-templates", "--no-context-files",
  ], { cwd: homedir(), stdio: ["pipe", "pipe", "pipe"] });
  const timer = setTimeout(() => pi.kill("SIGKILL"), 560_000);
  let stderr = "";
  pi.stderr.setEncoding("utf8");
  pi.stderr.on("data", (text) => { stderr = (stderr + text).slice(-2000); });
  pi.stdin.on("error", () => {});

  const lines = createInterface({ input: pi.stdout });
  try {
    return await new Promise((resolve, reject) => {
      pi.once("error", reject);
      pi.once("close", () => reject(new Error(stderr.trim() || "Pi stopped before returning a summary.")));
      lines.on("line", (line) => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }

        if (event.type === "response" && event.command === "prompt" && !event.success) {
          reject(new Error(event.error || "Pi rejected the summary command."));
          return;
        }

        const prefix = "pi-summary-plugin:";
        if (event.type === "extension_ui_request" && event.method === "notify" && event.message?.startsWith(prefix)) {
          const result = JSON.parse(event.message.slice(prefix.length));
          if (result.error) {
            reject(new Error(result.error));
          } else {
            resolve(result);
          }
        }
      });
      pi.stdin.write(JSON.stringify({ type: "prompt", message: day ? `/summary all ${day}` : "/summary all" }) + "\n");
    });
  } finally {
    clearTimeout(timer);
    lines.close();
    pi.stdin.end();
    const shutdown = setTimeout(() => pi.kill("SIGKILL"), 2_000);
    shutdown.unref();
    pi.once("close", () => clearTimeout(shutdown));
  }
}

try {
  const [action, day] = process.argv.slice(2);
  if (action === "list") {
    console.log(JSON.stringify(await list()));
  } else if (action === "show" && day) {
    process.stdout.write(await show(day));
  } else if (action === "delete" && day) {
    await remove(day);
  } else if (action === "open-config") {
    await openConfig();
  } else if (action === "generate-date" && day && isDate(day)) {
    console.log(JSON.stringify(await generate(day)));
  } else if (action === "generate") {
    console.log(JSON.stringify(await generate()));
  } else {
    throw new Error("Use list, show YYYY-MM-DD, delete YYYY-MM-DD, open-config, generate-date YYYY-MM-DD, or generate.");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
