import { mkdtemp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const archive = () => join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "pi", "summaries");

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function list(): Promise<string[]> {
  try {
    const entries = await readdir(archive(), { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => entry.name.slice(0, -3)).filter(isDate).sort().reverse();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

export async function show(day: string): Promise<string> {
  if (!isDate(day)) {
    throw new Error("Use a date in YYYY-MM-DD format.");
  }

  return readFile(join(archive(), `${day}.md`), "utf8");
}

export async function save(day: string, markdown: string): Promise<void> {
  const directory = archive();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const scratch = await mkdtemp(join(directory, ".summary-"));
  try {
    const temporary = join(scratch, "summary.md");
    await writeFile(temporary, markdown, { mode: 0o600 });
    await rename(temporary, join(directory, `${day}.md`));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
