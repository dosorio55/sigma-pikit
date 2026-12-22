import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import usage from "./index.ts";
import { USAGE_URL } from "./usage.ts";

test("handles missing auth, concurrent requests and auth failures without leaking secrets", async (t) => {
  let handler!: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
  usage({
    on() {},
    registerCommand(_name: string, command: { handler: typeof handler }) {
      handler = command.handler;
    },
  } as unknown as ExtensionAPI);
  const messages: string[] = [];
  let resolveAuth!: (value: undefined) => void;
  const widgets: Array<"show" | "clear"> = [];
  const ctx = {
    mode: "tui",
    modelRegistry: {
      getProviderAuth: (provider: string) => provider === "openai"
        ? new Promise<undefined>((resolve) => { resolveAuth = resolve; })
        : Promise.resolve(undefined),
    },
    ui: {
      notify(message: string) { messages.push(message); },
      setWidget(_key: string, content: unknown) { widgets.push(content ? "show" : "clear"); },
    },
  } as unknown as ExtensionCommandContext;
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("No request should be made without credentials");
  });
  const pending = handler("", ctx);
  await handler("", ctx);
  assert.match(messages[0], /already running/);
  assert.deepEqual(widgets, ["show"]);
  resolveAuth(undefined);
  await pending;
  assert.match(messages[1], /Use \/login/);
  assert.deepEqual(widgets, ["show", "clear"]);
  assert.equal(fetchMock.mock.callCount(), 0);

  ctx.modelRegistry.getProviderAuth = async () => { throw new Error("secret-auth-detail"); };
  await handler("", ctx);
  assert.match(messages[2], /Could not resolve Codex authentication/);
  assert.deepEqual(widgets, ["show", "clear", "show", "clear"]);
  assert.doesNotMatch(messages.join("\n"), /secret-auth-detail/);

  ctx.modelRegistry.getProviderAuth = async () => undefined;
  await handler("", ctx);
  assert.match(messages[3], /Use \/login/);
});

function subscriptionToken(account: string): string {
  return `header.${Buffer.from(JSON.stringify({
    "https://api.openai.com/auth": { chatgpt_account_id: account },
  })).toString("base64url")}.signature`;
}

test("uses current OpenAI subscription auth and falls back to legacy without sending API keys", async (t) => {
  let handler!: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
  usage({
    on() {},
    registerCommand(_name: string, command: { handler: typeof handler }) {
      handler = command.handler;
    },
  } as unknown as ExtensionAPI);
  const current = subscriptionToken("current-account");
  const legacy = subscriptionToken("legacy-account");
  const cases = [
    { current, legacy, expected: current, calls: ["openai"] },
    { current: undefined, legacy, expected: legacy, calls: ["openai", "openai-codex"] },
    { current: "sk-secret", legacy, expected: legacy, calls: ["openai", "openai-codex"] },
    { current: "throws", legacy, expected: legacy, calls: ["openai", "openai-codex"] },
    { current: "sk-secret", legacy: undefined, expected: undefined, calls: ["openai", "openai-codex"] },
    { current: "malformed", legacy: "malformed", expected: undefined, calls: ["openai", "openai-codex"] },
    { current: "encrypted-oauth", legacy: undefined, expected: undefined, calls: ["openai", "openai-codex"] },
  ];
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url: string | URL | Request, options?: RequestInit) => {
    assert.equal(options?.headers && (options.headers as Record<string, string>).Authorization, `Bearer ${expected}`);
    return new Response(JSON.stringify({ credits: { has_credits: false, unlimited: false } }));
  });
  let expected: string | undefined;
  for (const scenario of cases) {
    expected = scenario.expected;
    const calls: string[] = [];
    const messages: string[] = [];
    const ctx = {
      modelRegistry: {
        async getProviderAuth(provider: string) {
          calls.push(provider);
          const token = provider === "openai" ? scenario.current : scenario.legacy;
          if (token === "throws") throw new Error("secret-auth-detail");
          return token ? { auth: { apiKey: token }, source: token === "encrypted-oauth" ? "OAuth" : undefined } : undefined;
        },
      },
      ui: { notify(message: string) { messages.push(message); } },
    } as unknown as ExtensionCommandContext;
    const before = fetchMock.mock.callCount();
    await handler("", ctx);
    assert.deepEqual(calls, scenario.calls);
    assert.equal(fetchMock.mock.callCount() - before, expected ? 1 : 0);
    assert.match(messages[0], expected ? /Codex usage/ : scenario.current === "encrypted-oauth"
      ? /signed in with OpenAI OAuth.*does not expose.*account ID/
      : /ChatGPT OAuth authentication is required/);
    assert.doesNotMatch(messages.join("\n"), /sk-secret|secret-auth-detail/);
  }
});

test("refreshes only subscription quota at startup and after settling, and discards results after a model switch", async (t) => {
  type Event = {
    reason?: "startup" | "resume";
    model?: ExtensionContext["model"];
    previousModel?: ExtensionContext["model"];
  };
  const handlers = new Map<string, (event: Event, ctx: ExtensionContext) => void>();
  usage({
    on(name: string, handler: (event: Event, ctx: ExtensionContext) => void) { handlers.set(name, handler); },
    registerCommand() {},
  } as unknown as ExtensionAPI);

  const model = { provider: "openai" } as ExtensionContext["model"];
  const otherModel = { provider: "anthropic" } as ExtensionContext["model"];
  const statuses: Array<string | undefined> = [];
  let oauth = false;
  const ctx = {
    mode: "tui",
    model,
    modelRegistry: {
      isUsingOAuth: () => oauth,
      async getProviderAuth(provider: string) {
        return {
          source: "OAuth",
          auth: { apiKey: provider === "openai" ? "incompatible-oauth" : subscriptionToken("legacy") },
        };
      },
    },
    ui: { setStatus(_key: string, text?: string) { statuses.push(text); } },
  };
  const emit = (name: string, event: Event = {}) => handlers.get(name)!(event, ctx as unknown as ExtensionContext);
  const urls: string[] = [];
  const requests: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    urls.push(url);
    return new Promise<Response>((resolve) => { requests.push(resolve); });
  });
  const payload = {
    rate_limit: {
      primary_window: { used_percent: 28, limit_window_seconds: 604800, reset_at: 1700259200 },
      secondary_window: { used_percent: 70, limit_window_seconds: 18000, reset_at: 1700008100 },
    },
    rate_limit_reset_credits: { available_count: 2 },
  };

  assert.deepEqual(urls, []);
  emit("session_start", { reason: "startup" });
  await setImmediate();
  assert.deepEqual(urls, []);

  oauth = true;
  emit("session_start", { reason: "resume" });
  await setImmediate();
  assert.deepEqual(urls, []);

  emit("session_start", { reason: "startup" });
  emit("agent_settled");
  await setImmediate();
  assert.deepEqual(urls, [USAGE_URL]);
  requests[0](Response.json(payload));
  await setImmediate();
  assert.deepEqual(urls, [USAGE_URL]);
  assert.equal(statuses.at(-1), "5h: 30% · Weekly: 72%");

  emit("agent_settled");
  await setImmediate();
  assert.deepEqual(urls, [USAGE_URL, USAGE_URL]);
  ctx.model = otherModel;
  emit("model_select", { model: otherModel, previousModel: model });
  assert.equal(statuses.at(-1), undefined);
  const updates = statuses.length;
  requests[1](Response.json(payload));
  await setImmediate();
  assert.equal(statuses.length, updates);
});
