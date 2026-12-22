import { mkdtemp, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configuration, initialize } from "./config.mts";

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function list(): Promise<string[]> {
  try {
    const entries = await readdir((await configuration()).archive, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => entry.name.slice(0, -3)).filter(isDate).sort().reverse();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

async function summaryPath(day: string): Promise<string> {
  if (!isDate(day)) {
    throw new Error("Use a date in YYYY-MM-DD format.");
  }

  return join((await configuration()).archive, `${day}.md`);
}

export async function show(day: string): Promise<string> {
  return readFile(await summaryPath(day), "utf8");
}

export async function remove(day: string): Promise<void> {
  await unlink(await summaryPath(day));
}

export async function save(day: string, markdown: string, signal?: AbortSignal): Promise<void> {
  const directory = (await configuration()).archive;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const scratch = await mkdtemp(join(directory, ".summary-"));
  try {
    const temporary = join(scratch, "summary.md");
    await writeFile(temporary, markdown, { mode: 0o600 });
    signal?.throwIfAborted();
    await rename(temporary, join(directory, `${day}.md`));
    await initialize();
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
