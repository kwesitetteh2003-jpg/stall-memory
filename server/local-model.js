import path from "node:path";
import { config } from "./config.js";

let generatorPromise = null;
let loadError = null;

export function localModelEnabled() {
  return config.localModel && config.localModel !== "off";
}

export function localModelStatus() {
  if (!localModelEnabled()) return { enabled: false, loaded: false, error: null };
  return {
    enabled: true,
    loaded: Boolean(generatorPromise) && !loadError,
    error: loadError,
    model: config.localModel,
  };
}

async function loadGenerator() {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = path.join(config.root, "data/models");
  env.allowLocalModels = true;
  const task = config.localModel.includes("flan") || config.localModel.includes("t5")
    ? "text2text-generation"
    : "text-generation";
  const dtype = task === "text2text-generation" ? "fp32" : "q4";
  return pipeline(task, config.localModel, { dtype });
}

export async function generateLocalReply({ system, user }) {
  if (!localModelEnabled()) throw new Error("Local model is turned off");
  if (!generatorPromise) {
    generatorPromise = loadGenerator().catch((error) => {
      loadError = error.message;
      generatorPromise = null;
      throw error;
    });
  }
  const generator = await generatorPromise;
  loadError = null;
  const task = config.localModel.includes("flan") || config.localModel.includes("t5");
  if (task) {
    const out = await generator(`${system}\n${user}`, { max_new_tokens: 90 });
    return String(out?.[0]?.generated_text || "").trim();
  }
  const out = await generator(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { max_new_tokens: 220, temperature: 0, do_sample: false, repetition_penalty: 1.05 },
  );
  const generated = out?.[0]?.generated_text;
  if (Array.isArray(generated)) return String(generated.at(-1)?.content || "").trim();
  return String(generated || "").trim();
}

export function replyKeepsDecision(text, { seller, decision, reusedFrom, currentTicket }) {
  const reply = String(text || "").replace(/\s+/g, " ").trim();
  if (reply.length < 48 || reply.length > 640) return false;
  const lower = reply.toLowerCase();
  const firstName = String(seller || "").split(/\s+/)[0].toLowerCase();
  if (firstName && !lower.includes(firstName)) return false;
  if (/\b(dollars?|pounds?|usd)\b/.test(lower)) return false;
  if (/\b(seller name|buyer claim|decision:|ticket:)\b/.test(lower) || /posted price\s*:/.test(lower) || /\*\*ticket/.test(lower)) return false;
  if (lower.includes("discounted price") || lower.includes("interested in this item")) return false;
  if (/last draft|required reply|required fact|write the required/.test(lower)) return false;
  const decisionText = String(decision || "").toLowerCase();
  if (decisionText.includes("220") && !lower.includes("220")) return false;
  if (decisionText.includes("posted") && !lower.includes("posted") && !lower.includes("220") && !lower.includes("crate price")) return false;
  if (decisionText.includes("45") && !lower.includes("45")) return false;
  if (decisionText.includes("credit") && !lower.includes("credit")) return false;
  if (/chalkboard|quote slip/.test(decisionText) && !/chalkboard|quote slip/.test(lower)) return false;
  if (decisionText.includes("1 kg") && !lower.includes("1 kg") && !lower.includes("1kg")) return false;
  if (decisionText.includes("one fifth") && !lower.includes("fifth") && !lower.includes("spoiled")) return false;
  if (decisionText.includes("unpaid balance") && !lower.includes("balance") && !lower.includes("unpaid")) return false;
  if (decisionText.includes("second payment") && !lower.includes("second")) return false;
  if (decisionText.includes("delivery fee") && !lower.includes("delivery")) return false;
  if (/\bhours?\b/.test(lower) && !decisionText.includes("hour")) return false;
  if (/ask(?:s|ed)? the buyer|from the buyer/.test(lower) && /chalkboard|quote slip/.test(lower)) return false;
  if (reusedFrom && !lower.includes(String(reusedFrom).toLowerCase())) return false;
  if (reusedFrom && !/\b(saved fix|approved fix|reused?|reusing)\b/.test(lower)) return false;
  if (reusedFrom) {
    const source = String(reusedFrom).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // The source ticket must be cited as the earlier approved fix, not as this ticket.
    const cited = new RegExp(
      "(?:approved|saved)\\s+fix\\s+(?:from|in|of|on)\\s+(?:ticket\\s+)?\\(?" + source + "(?![a-z0-9-])"
      + "|(?:reus(?:e|es|ed|ing))\\s+(?:the\\s+)?(?:ticket\\s+)?" + source + "(?![a-z0-9-])",
      "i",
    );
    const mislabeled = new RegExp(
      "\\b(?:this|your|current)\\s+(?:ticket|dispute|case)\\s*(?:is\\s*)?[:(,-]?\\s*" + source + "(?![a-z0-9-])",
      "i",
    );
    const previousNamedFirst = new RegExp(
      "(?:previous|earlier|original)\\s+ticket\\s+\\(?" + source + "(?![a-z0-9-])", "i",
    );
    if (!cited.test(reply) && !previousNamedFirst.test(reply)) return false;
    if (String(currentTicket || "").toLowerCase() !== String(reusedFrom).toLowerCase() && mislabeled.test(reply)) return false;
  }
  const sentences = reply.split(/[.!?]/).filter((part) => part.trim().length > 12);
  if (sentences.length >= 3) {
    const unique = new Set(sentences.map((part) => part.trim().toLowerCase()));
    if (unique.size < sentences.length - 1) return false;
  }
  return true;
}
