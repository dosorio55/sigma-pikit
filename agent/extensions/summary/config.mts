import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const agentDir = () => resolve(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"));
export const configDirectory = () => join(agentDir(), "summary-plugin");
const modelEfforts = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ModelEffort = typeof modelEfforts[number];
const defaults = { model: "openai/gpt-6-luna", modelEffort: "xhigh", summaries: "summaries", prompt: "prompt.md" };
const defaultPrompt = `Resume en español. Describe avances concretos, decisiones y pendientes.
Distingue lo que se hizo de lo que solo se propuso. Sé breve y omite credenciales o datos sensibles.\n`;

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

export async function configuration() {
  const settings = await readFile(join(configDirectory(), "settings.json"), "utf8")
    .then(text => JSON.parse(text), error => {
      if (!missing(error)) throw error;
      return {};
    });
  const { model, modelEffort, summaries, prompt } = { ...defaults, ...settings };
  if ((model !== null && (typeof model !== "string" || !/^\S+\/\S+$/.test(model))) ||
      typeof summaries !== "string" || !summaries.trim() || typeof prompt !== "string" || !prompt.trim()) {
    throw new Error("Invalid summary-plugin settings: use provider/model or null, a summaries path and a prompt path.");
  }

  if (!modelEfforts.includes(modelEffort)) {
    throw new Error(`Invalid summary-plugin modelEffort: use ${modelEfforts.join(", ")}.`);
  }

  return { model: model as string | null, modelEffort: modelEffort as ModelEffort, archive: resolve(configDirectory(), summaries), prompt: resolve(configDirectory(), prompt) };
}

export async function instructions() {
  return readFile((await configuration()).prompt, "utf8").catch(error => {
    if (!missing(error) || (error as NodeJS.ErrnoException).path !== join(configDirectory(), defaults.prompt)) throw error;
    return defaultPrompt;
  });
}

export async function initialize() {
  await mkdir(configDirectory(), { recursive: true, mode: 0o700 });
  for (const [file, text] of [["settings.json", JSON.stringify(defaults, null, 2) + "\n"], [defaults.prompt, defaultPrompt]]) {
    await writeFile(join(configDirectory(), file), text, { flag: "wx", mode: 0o600 }).catch(error => {
      if (error.code !== "EEXIST") throw error;
    });
  }
}
