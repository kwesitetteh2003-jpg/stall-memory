import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readEnvFile() {
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

readEnvFile();

function localMekoToken() {
  if (process.env.MEKO_TOKEN) return process.env.MEKO_TOKEN;
  if (process.env.MEKO_API_KEY) return process.env.MEKO_API_KEY;
  try {
    return execFileSync("meko", ["token"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

export const config = {
  root,
  runtimeDir: process.env.VERCEL ? "/tmp/stall-memory-runtime" : path.join(root, "data/runtime"),
  port: Number(process.env.PORT || 4173),
  mekoUrl: process.env.MEKO_MCP_URL || "http://127.0.0.1:7777/mcp",
  mekoToken: localMekoToken(),
  datapackName: process.env.MEKO_DATAPACK_NAME || "stall-memory",
  datapackId: process.env.MEKO_DATAPACK_ID || "",
  ollamaHost: process.env.OLLAMA_HOST || "http://127.0.0.1:11434",
  ollamaModel: process.env.OLLAMA_MODEL || "qwen2.5:1.5b",
  localModel: process.env.LOCAL_MODEL || (process.env.VERCEL ? "off" : "onnx-community/Qwen2.5-1.5B-Instruct"),
  llmKey: process.env.LLM_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || "",
  llmBase: process.env.LLM_BASE_URL || (process.env.OPENAI_API_KEY ? "https://api.openai.com/v1" : "https://api.groq.com/openai/v1"),
  llmModel: process.env.LLM_MODEL || (process.env.OPENAI_API_KEY ? "gpt-4o-mini" : "openai/gpt-oss-120b"),
  llmFallbackModel: process.env.LLM_FALLBACK_MODEL || ((process.env.LLM_MODEL || "").includes("gpt-oss-120b") ? "openai/gpt-oss-20b" : ""),
};

export function isCloudMeko() {
  return config.mekoUrl.includes("mekodata.ai") || Boolean(process.env.MEKO_API_KEY);
}
