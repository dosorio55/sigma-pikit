import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Loader } from "@earendil-works/pi-tui";
import { accountIdFromToken, fetchQuotaSummary, fetchUsage, formatUsage } from "./usage.ts";

const QUOTA_STATUS = "sigma-codex-quota";

type CodexProvider = "openai" | "openai-codex";

function subscriptionProvider(ctx: ExtensionContext, model: ExtensionContext["model"]): CodexProvider | undefined {
  if ((model?.provider === "openai" || model?.provider === "openai-codex") && ctx.modelRegistry.isUsingOAuth(model)) {
    return model.provider;
  }
  return undefined;
}

async function resolveUsageAuth(ctx: ExtensionContext, preferred: CodexProvider = "openai") {
  let token: string | undefined;
  let authFailed = false;
  let unsupportedAuth = false;
  let incompatibleOAuth = false;
  for (const provider of [preferred, preferred === "openai" ? "openai-codex" : "openai"]) {
    let candidate: string | undefined;
    let source: string | undefined;
    try {
      const resolved = await ctx.modelRegistry.getProviderAuth(provider);
      candidate = resolved?.auth.apiKey;
      source = resolved?.source;
    } catch {
      authFailed = true;
      continue;
    }
    if (!candidate) continue;
    try {
      // Subscription tokens carry the account ID required by the usage API.
      accountIdFromToken(candidate);
      token = candidate;
      break;
    } catch {
      if (source === "OAuth") incompatibleOAuth = true;
      else unsupportedAuth = true;
    }
  }
  return { token, authFailed, unsupportedAuth, incompatibleOAuth };
}

export default function usage(pi: ExtensionAPI): void {
  let pending = false;
  let quotaGeneration = 0;

  async function refreshQuota(ctx: ExtensionContext, provider: CodexProvider) {
    const generation = quotaGeneration;
    pending = true;

    let summary: string | undefined;
    try {
      const { token } = await resolveUsageAuth(ctx, provider);
      if (token && generation === quotaGeneration) {
        summary = await fetchQuotaSummary(token);
      }
    } catch {
      // Automatic updates are silent; /usage reports errors on demand.
    } finally {
      pending = false;
    }

    if (generation === quotaGeneration && subscriptionProvider(ctx, ctx.model) === provider) {
      ctx.ui.setStatus(QUOTA_STATUS, summary);
    }
  }

  function requestQuota(ctx: ExtensionContext) {
    if (ctx.mode !== "tui" || pending) return;

    const provider = subscriptionProvider(ctx, ctx.model);
    if (provider) {
      void refreshQuota(ctx, provider);
    } else {
      ctx.ui.setStatus(QUOTA_STATUS, undefined);
    }
  }

  pi.on("session_start", (event, ctx) => {
    if (event.reason === "startup" || event.reason === "reload") {
      requestQuota(ctx);
    }
  });

  pi.on("agent_settled", (_event, ctx) => {
    requestQuota(ctx);
  });

  pi.on("model_select", (event, ctx) => {
    if (ctx.mode === "tui" && subscriptionProvider(ctx, event.model) !== subscriptionProvider(ctx, event.previousModel)) {
      quotaGeneration++;
      ctx.ui.setStatus(QUOTA_STATUS, undefined);
    }
  });

  pi.on("session_shutdown", () => {
    quotaGeneration++;
  });

  pi.registerCommand("usage", {
    description: "Show Codex allowance, reset times, credits and available resets",
    handler: async (_args, ctx) => {
      if (pending) {
        ctx.ui.notify("A Codex usage request is already running.", "info");
        return;
      }
      const interactive = ctx.mode === "tui";
      pending = true;

      try {
        if (interactive) {
          ctx.ui.setWidget("sigma-usage", (tui, theme) => {
            const loader = new Loader(tui, (s) => theme.fg("accent", s), (s) => theme.fg("muted", s), "Checking Codex usage…");
            return Object.assign(loader, { dispose: () => loader.stop() });
          });
        }

        const { token, authFailed, unsupportedAuth, incompatibleOAuth } = await resolveUsageAuth(ctx);
        if (!token) {
          if (authFailed) {
            throw new Error("Could not resolve Codex authentication. Use /login → OpenAI → Sign in with ChatGPT (or OpenAI Codex (legacy)).");
          }
          ctx.ui.notify(
            incompatibleOAuth
              ? "You are signed in with OpenAI OAuth, but this token does not expose the ChatGPT account ID required by /usage. Configure /login → OpenAI Codex (legacy) for usage checks; keep your existing OpenAI login for models."
              : unsupportedAuth
              ? "ChatGPT OAuth authentication is required; API keys are not supported. Use /login → OpenAI → Sign in with ChatGPT (or OpenAI Codex (legacy))."
              : "Use /login → OpenAI → Sign in with ChatGPT (or OpenAI Codex (legacy)) before checking usage.",
            "warning",
          );
          return;
        }
        ctx.ui.notify(formatUsage(await fetchUsage(token)), "info");
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : "Could not read Codex usage.", "error");
      } finally {
        pending = false;
        if (interactive) {
          ctx.ui.setWidget("sigma-usage", undefined);
        }
      }
    },
  });
}
