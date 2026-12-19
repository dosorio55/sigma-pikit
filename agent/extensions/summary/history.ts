import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { isDate } from "./archive.mts";

export type Range = { start: string; end: string };
export type Conversation = { project: string; role: string; text: string; timestamp: string };

type Entry = {
  type: string;
  id?: string;
  parentId?: string | null;
  timestamp?: string;
  cwd?: string;
  message?: { role: string; content?: string | { type: string; text?: string }[] };
};

export function parse(args: string): { action: "one" | "all" | "list" | "show"; range?: Range; day?: string } {
  const [action = "all", ...values] = args.trim().split(/\s+/).filter(Boolean);
  if ((action === "one" || action === "list") && values.length === 0) {
    return { action };
  }

  if (action === "show" && values.length === 1 && isDate(values[0])) {
    return { action, day: values[0] };
  }

  if (action === "all") {
    if (values.length === 0) {
      return { action };
    }

    if (values.length <= 2 && values.every(isDate)) {
      const [start, end = start] = values;
      if (start <= end) {
        return { action, range: { start, end } };
      }
    }
  }

  throw new Error("Use /summary one, all [YYYY-MM-DD [YYYY-MM-DD]], list, or show YYYY-MM-DD.");
}

function dayOf(timestamp: string): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function conversation(entry: Entry, project: string): Conversation | undefined {
  const message = entry.type === "message" ? entry.message : undefined;
  if (!message || !entry.timestamp || (message.role !== "user" && message.role !== "assistant")) {
    return;
  }

  const body = message.content;
  const text = typeof body === "string" ? body : body?.filter((block) => block.type === "text")
    .map((block) => block.text).join("\n") ?? "";
  if (text.trim()) {
    return { project, role: message.role, text, timestamp: entry.timestamp };
  }
}

export async function readHistory(root: string, range?: Range): Promise<Map<string, Conversation[]>> {
  const days = new Map<string, Conversation[]>();
  const seen = new Set<string>();
  let latest = "";
  let directories;
  try {
    directories = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return days;
    }

    throw error;
  }

  for (const directory of directories.filter((entry) => entry.isDirectory())) {
    const path = join(root, directory.name);
    for (const file of await readdir(path, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".jsonl")) {
        continue;
      }

      const lines = createInterface({ input: createReadStream(join(path, file.name)), crlfDelay: Infinity });
      const turns = new Map<string, string>();
      let project = "";
      for await (const line of lines) {
        let entry: Entry;
        try {
          entry = JSON.parse(line);
        } catch {
          continue; // An active session can be appending its final line while we read it.
        }

        if (entry.type === "session") {
          project = entry.cwd ?? directory.name;
          continue;
        }

        let day = entry.parentId ? turns.get(entry.parentId) : undefined;
        const message = conversation(entry, project);
        if (message?.role === "user") {
          day = dayOf(message.timestamp);
          if (!range && day > latest) {
            latest = day;
            days.clear();
            seen.clear();
          }
        }

        if (day && entry.id) {
          turns.set(entry.id, day);
        }

        if (!message || !day || (range ? day < range.start || day > range.end : day !== latest)) {
          continue;
        }

        const key = `${project}\0${entry.id ?? `${entry.timestamp}\0${message.role}\0${message.text}`}`;
        if (!seen.has(key)) {
          seen.add(key);
          const messages = days.get(day) ?? [];
          messages.push(message);
          days.set(day, messages);
        }
      }
    }
  }

  return days;
}
