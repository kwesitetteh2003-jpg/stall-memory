import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const scope = (config.datapackName || "stall-memory").replace(/[^a-zA-Z0-9_-]/g, "");
const file = path.join(config.root, "data/runtime", `${scope}-fallback-memory.json`);

function empty() {
  return { memories: [], conversations: [], knowledge: [] };
}

export function readFallback() {
  if (!fs.existsSync(file)) return empty();
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function writeFallback(state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
}

export function resetFallback() {
  writeFallback(empty());
}

function score(query, text) {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3);
  const hay = text.toLowerCase();
  if (!words.length) return 0;
  const hits = words.filter((word) => hay.includes(word)).length;
  return hits / words.length;
}

export function fallbackSearch(query) {
  const state = readFallback();
  const memory = state.memories
    .map((item) => ({ ...item, score: score(query, item.memory) }))
    .filter((item) => item.score >= 0.2)
    .sort((a, b) => b.score - a.score);
  const knowledge = state.knowledge
    .map((item) => ({ ...item, rerank_score: score(query, item.chunk_text) }))
    .filter((item) => item.rerank_score >= 0.15)
    .sort((a, b) => b.rerank_score - a.rerank_score);
  return { memory, knowledge, conversation: [], tokenSavings: null };
}

export function fallbackAddMemory(memory) {
  const state = readFallback();
  state.memories.unshift(memory);
  writeFallback(state);
  return memory;
}

export function fallbackListMemories() {
  return readFallback().memories;
}

export function fallbackAddKnowledge(docs) {
  const state = readFallback();
  state.knowledge = docs;
  writeFallback(state);
}
