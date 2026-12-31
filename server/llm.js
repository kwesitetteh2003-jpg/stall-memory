import { config } from "./config.js";
import { generateLocalReply, localModelEnabled, replyKeepsDecision } from "./local-model.js";

const MAX_CACHE_ENTRIES = 200;
const responseCache = new Map();

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || "").length / 4));
}

function cacheGet(key) {
  if (!responseCache.has(key)) return null;
  const value = responseCache.get(key);
  responseCache.delete(key);
  responseCache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    responseCache.delete(oldest);
  }
  responseCache.set(key, value);
}

async function ollamaReady() {
  try {
    const response = await fetch(`${config.ollamaHost}/api/tags`, { signal: AbortSignal.timeout(800) });
    if (!response.ok) return null;
    const body = await response.json();
    const models = (body.models || []).map((model) => model.name);
    const match = models.find((name) => name === config.ollamaModel || name.startsWith(`${config.ollamaModel}`));
    return match || models[0] || null;
  } catch {
    return null;
  }
}

export async function detectReasoner() {
  const ollamaModel = await ollamaReady();
  if (ollamaModel) {
    return {
      mode: "ollama",
      label: `Local model · ${ollamaModel}`,
      real: true,
      model: ollamaModel,
    };
  }
  if (config.llmKey) {
    const provider = config.llmBase.includes("groq.com") ? "Groq" : "Hosted model";
    return {
      mode: "openai-compatible",
      label: `${provider} · ${config.llmModel}`,
      real: true,
      model: config.llmModel,
      fallbackModel: config.llmFallbackModel || null,
    };
  }
  if (localModelEnabled()) {
    return {
      mode: "local-transformers",
      label: `Local model · ${config.localModel.split("/").pop()}`,
      real: true,
      model: config.localModel,
    };
  }
  return {
    mode: "demo-reasoning",
    label: "Demo reasoning — no model key",
    real: false,
    model: null,
  };
}

async function chatOllama(model, system, user) {
  const response = await fetch(`${config.ollamaHost}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      options: { temperature: 0.2 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
  const body = await response.json();
  const text = body.message?.content || "";
  return {
    text,
    inputTokens: body.prompt_eval_count || estimateTokens(system + user),
    outputTokens: body.eval_count || estimateTokens(text),
    tokenSource: body.prompt_eval_count ? "model" : "estimated",
    modelUsed: model,
  };
}

async function callCompatibleModel(model, system, user) {
  const payload = {
    model,
    temperature: 0.2,
    max_completion_tokens: 380,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };
  if (model.includes("gpt-oss")) {
    payload.reasoning_effort = "low";
  }

  const response = await fetch(`${config.llmBase.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.llmKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const body = await response.text();
    const err = new Error(
      response.status === 429
        ? `Model rate-limited (HTTP 429) on ${model}`
        : `Model HTTP ${response.status} on ${model}: ${body.slice(0, 160)}`,
    );
    err.status = response.status;
    throw err;
  }
  const body = await response.json();
  const rawContent = String(body.choices?.[0]?.message?.content || "");
  const text = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!text) throw new Error(`The model (${model}) returned an empty reply`);
  return {
    text,
    inputTokens: body.usage?.prompt_tokens || estimateTokens(system + user),
    outputTokens: body.usage?.completion_tokens || estimateTokens(text),
    tokenSource: body.usage ? "model" : "estimated",
    modelUsed: body.model || model,
  };
}

async function chatCompatible(system, user) {
  const models = [config.llmModel, config.llmFallbackModel].filter(
    (m, i, arr) => Boolean(m) && arr.indexOf(m) === i,
  );
  const cacheKey = `${models[0]}\0${system}\0${user}`;
  const cached = cacheGet(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  let lastError = null;
  for (const model of models) {
    try {
      const result = await callCompatibleModel(model, system, user);
      cacheSet(cacheKey, result);
      return { ...result, cached: false };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("No hosted model answered");
}

async function chatLocal(system, user) {
  const text = await generateLocalReply({ system, user });
  return {
    text,
    inputTokens: estimateTokens(system + user),
    outputTokens: estimateTokens(text),
    tokenSource: "estimated",
    modelUsed: config.localModel,
  };
}

function fallbackResult(system, user, fallbackText, error, modelDraft) {
  return {
    text: fallbackText,
    inputTokens: estimateTokens(system + user),
    outputTokens: estimateTokens(fallbackText),
    tokenSource: "estimated",
    usedFallback: true,
    error: error || null,
    modelDraft: modelDraft || null,
  };
}

export async function writeResolution({ reasoner, system, user, fallbackText, guard }) {
  if (reasoner.mode === "demo-reasoning") {
    return fallbackResult(system, user, fallbackText);
  }
  try {
    const result =
      reasoner.mode === "ollama"
        ? await chatOllama(reasoner.model, system, user)
        : reasoner.mode === "local-transformers"
          ? await chatLocal(system, user)
          : await chatCompatible(system, user);
    const text = result.text.trim();
    if (!text) throw new Error("The model returned an empty reply");
    if (guard && !replyKeepsDecision(text, guard)) {
      return fallbackResult(
        system,
        user,
        fallbackText,
        "The model draft did not keep the stall decision, so the labeled fallback wrote the seller reply.",
        text,
      );
    }
    return { ...result, text, usedFallback: false, modelDraft: text };
  } catch (error) {
    return fallbackResult(system, user, fallbackText, error.message);
  }
}
