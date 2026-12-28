import { config } from "./config.js";
import { generateLocalReply, localModelEnabled, replyKeepsDecision } from "./local-model.js";

function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || "").length / 4));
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
    return {
      mode: "openai-compatible",
      label: `Hosted model · ${config.llmModel}`,
      real: true,
      model: config.llmModel,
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
  };
}

async function chatCompatible(system, user) {
  const response = await fetch(`${config.llmBase.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.llmKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.llmModel,
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Model HTTP ${response.status}: ${body.slice(0, 180)}`);
  }
  const body = await response.json();
  const text = body.choices?.[0]?.message?.content || "";
  return {
    text,
    inputTokens: body.usage?.prompt_tokens || estimateTokens(system + user),
    outputTokens: body.usage?.completion_tokens || estimateTokens(text),
    tokenSource: body.usage ? "model" : "estimated",
  };
}

async function chatLocal(system, user) {
  const text = await generateLocalReply({ system, user });
  return {
    text,
    inputTokens: estimateTokens(system + user),
    outputTokens: estimateTokens(text),
    tokenSource: "estimated",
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
        "The local model draft did not keep the stall decision, so the labeled fallback wrote the seller reply.",
        text,
      );
    }
    return { ...result, text, usedFallback: false, modelDraft: text };
  } catch (error) {
    return fallbackResult(system, user, fallbackText, error.message);
  }
}
