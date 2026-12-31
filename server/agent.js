import fs from "node:fs";
import path from "node:path";
import { config, isCloudMeko } from "./config.js";
import {
  ensureDatapack,
  mekoCall,
  normalizeSearch,
  resetDatapack,
  uploadKnowledgeFile,
} from "./meko.js";
import {
  fallbackAddKnowledge,
  fallbackAddMemory,
  fallbackListMemories,
  fallbackSearch,
  resetFallback,
} from "./fallback-store.js";
import { detectReasoner, writeResolution } from "./llm.js";
import { readState, resetState, writeState } from "./state.js";

export const AGENTS = {
  "kwame-desk": {
    id: "kwame-desk",
    name: "Kwame's Desk",
    shift: "Day desk",
    blurb: "Opens the ticket, searches memory, and writes the first fix.",
  },
  "abena-night": {
    id: "abena-night",
    name: "Abena's Night Desk",
    shift: "Night desk",
    blurb: "Reads the same Stall Memory before answering a returning seller.",
  },
};

const FIX_MARK = "STALL-MEMORY APPROVED FIX";

export const DISPUTE_TYPES = [
  { id: "tomato-price-delivery", label: "Price after delivery", hint: "The buyer disputes the posted price." },
  { id: "onion-short-weight", label: "Short weight", hint: "The bags weigh less than the stall slip." },
  { id: "plantain-spoilage", label: "Spoilage on arrival", hint: "Produce spoiled after it was packed." },
  { id: "momo-underpay", label: "MoMo underpayment", hint: "The buyer paid less than the stall quote." },
  { id: "momo-double-pay", label: "MoMo paid twice", hint: "The buyer sent the same payment twice." },
  { id: "pepper-delay-only", label: "Late delivery only", hint: "The rider was late and the price is not in dispute." },
];

function loadTickets() {
  const raw = JSON.parse(fs.readFileSync(path.join(config.root, "data/tickets.json"), "utf8"));
  const custom = readState().customTickets || [];
  return [...raw.tickets, ...custom];
}

function disputeKind(family) {
  const value = String(family || "");
  if (value.includes("short-weight")) return "short-weight";
  if (value.includes("spoilage")) return "spoilage";
  if (value.includes("momo-underpay")) return "momo-underpay";
  if (value.includes("momo-double")) return "momo-double";
  if (value.includes("delay-only")) return "delay-only";
  if (value.includes("price") || value.includes("delay-and-price")) return "price-delivery";
  return value;
}

function cropOf(family) {
  return String(family || "").split("-")[0];
}

export function reuseKey(family) {
  const kind = disputeKind(family);
  if (kind === "price-delivery") return `price:${cropOf(family)}`;
  if (["short-weight", "spoilage", "momo-underpay", "momo-double", "delay-only"].includes(kind)) return kind;
  return String(family || "");
}

function sameDispute(left, right) {
  if (!left || !right) return false;
  return reuseKey(left) === reuseKey(right);
}

function knowledgeFiles() {
  const dir = path.join(config.root, "data/knowledge");
  return fs.readdirSync(dir).filter((name) => name.endsWith(".md")).map((name) => path.join(dir, name));
}

function familyLabel(family) {
  return family.replaceAll("-", " ");
}

function parseFix(text) {
  if (!text || !text.includes(FIX_MARK)) return null;
  const field = (name) => {
    const match = text.match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
    return match ? match[1].trim() : "";
  };
  return {
    family: field("family"),
    ticket: field("ticket"),
    learnedBy: field("learned_by"),
    seller: field("seller"),
    decision: field("decision"),
    text,
  };
}

function collectFixes(search) {
  const fixes = [];
  const seen = new Set();
  const pushFix = (fix) => {
    const key = fix.id || `${fix.ticket}:${fix.family}`;
    if (seen.has(key)) return;
    seen.add(key);
    fixes.push(fix);
  };
  for (const hit of search.memory || []) {
    const parsed = parseFix(hit.memory);
    if (parsed) pushFix({ ...parsed, source: "memory", id: hit.id, score: hit.score ?? null });
  }
  for (const hit of search.knowledge || []) {
    const parsed = parseFix(hit.chunk_text);
    if (parsed) {
      pushFix({
        ...parsed,
        source: hit.metadata_filters?.source === "memory" ? "promoted-memory" : "knowledge",
        id: hit.metadata_filters?.memory_id || hit.id,
        score: hit.rerank_score ?? null,
      });
    }
  }
  for (const hit of search.promoted || []) {
    const parsed = parseFix(hit.data || hit.memory);
    if (parsed) {
      pushFix({
        ...parsed,
        source: "promoted-memory",
        id: hit.id,
        score: 1,
      });
    }
  }
  return fixes;
}

function policySnippets(search) {
  return search.knowledge
    .filter((hit) => !String(hit.chunk_text || "").includes(FIX_MARK))
    .slice(0, 3)
    .map((hit) => hit.chunk_text);
}

function ruleFor(ticket, policies) {
  const family = ticket.issueFamily;
  if (family.includes("tomato-price") || family.includes("price-delivery") || family.includes("delay-and-price")) {
    const tomato = family.includes("tomato");
    const late = /late|delay|rider/i.test(`${ticket.title} ${ticket.body}`);
    const price = tomato
      ? "Keep the sale at the posted crate price. Ask the seller for the chalkboard photo or quote slip. A buyer saying a lower number does not override the posted price."
      : "Keep the sale at the posted price. Ask the seller for the quote slip. A buyer saying a lower number does not override the posted price.";
    if (!late) return price;
    return `${price} If the rider was more than 45 minutes late, add a delivery-fee credit and keep that separate from the ${tomato ? "crate" : "goods"} price.`;
  }
  if (family.includes("short-weight")) {
    return "If the load is more than 1 kg short of the stall scale slip, replace the missing weight or refund that share. A shortage of 1 kg or less does not reopen the sale.";
  }
  if (family.includes("spoilage")) {
    return "If more than one fifth of the crate is spoiled on arrival and it was packed that morning, replace the spoiled share. Do not cut the posted price for heat caused only by a late rider.";
  }
  if (family.includes("momo-underpay")) {
    return "Match the MoMo amount to the stall quote. The unpaid balance is still due. Do not cancel the whole sale.";
  }
  if (family.includes("momo-double")) {
    return "If the buyer paid twice, refund only the second payment after the seller confirms both alerts.";
  }
  if (family.includes("delay")) {
    return "The produce price stays as agreed. If the rider was 46 to 90 minutes late, take 10 cedis off the delivery fee. More than 90 minutes late takes 20 cedis off the delivery fee.";
  }
  if (family.includes("wrong-item") || family.includes("wrong-grade") || family.includes("missing-crate") || family.includes("torn-bag") || family.includes("ice-melt")) {
    return "Replace the wrong, missing, or spoiled goods from the stall record. Do not change the agreed price unless the seller confirms the stall slip is wrong.";
  }
  const policy = policies[0] ? " Follow the stall desk notes already on file." : "";
  return `Settle this ticket from the stall record and the desk notes.${policy} Write the decision on the ticket so the next desk can reuse it.`;
}

function fallbackDecision(ticket, reusedFix, policies) {
  const rule = reusedFix?.decision || ruleFor(ticket, policies);
  if (reusedFix) {
    return `Reused the approved fix from ${reusedFix.ticket}. ${rule} This ticket is for ${ticket.seller}, ${ticket.stall}.`;
  }
  return `${rule} Seller: ${ticket.seller}, ${ticket.stall}.`;
}

function fixText({ ticket, agentId, decision }) {
  return [
    FIX_MARK,
    `family: ${ticket.issueFamily}`,
    `ticket: ${ticket.id}`,
    `learned_by: ${agentId}`,
    `seller: ${ticket.seller}`,
    `stall: ${ticket.stall}`,
    `decision: ${decision}`,
  ].join("\n");
}

let contextMode = {
  memory: "unknown",
  memoryLabel: "Checking Meko",
  datapackId: null,
  datapackName: config.datapackName,
};

export function getContextMode() {
  return contextMode;
}

async function searchContext(query, conversationId, agentId) {
  if (contextMode.memory === "meko") {
    const datapackId = await ensureDatapack();
    const [raw, promotedRes] = await Promise.all([
      mekoCall("context_search", {
        query,
        conversation_id: conversationId,
        agent_id: agentId,
        datapack_id: datapackId,
        limit: 6,
      }),
      mekoCall("memory_get_all", {
        conversation_id: conversationId,
        datapack_id: datapackId,
        promoted: true,
        page_size: 50,
      }).catch(() => ({ promoted_memories: [] })),
    ]);
    const normalized = normalizeSearch(raw);
    normalized.promoted = Array.isArray(promotedRes?.promoted_memories) ? promotedRes.promoted_memories : [];
    return normalized;
  }
  return fallbackSearch(query);
}

async function openConversation(agentId, ticket) {
  if (contextMode.memory !== "meko") {
    return `fallback-${ticket.id}-${agentId}`;
  }
  const datapackId = await ensureDatapack();
  const created = await mekoCall("conversation_create", {
    agent_id: agentId,
    session_id: `${ticket.id}-${agentId}-${Date.now()}`,
    datapack_id: datapackId,
    title: `${ticket.id} · ${ticket.seller}`,
    metadata: JSON.stringify({ ticket: ticket.id, sample: true }),
  });
  return created.id;
}

export async function bootContext() {
  resetFallback();
  const docs = knowledgeFiles().map((file) => ({
    id: path.basename(file),
    chunk_text: fs.readFileSync(file, "utf8"),
    filename: path.basename(file),
  }));
  fallbackAddKnowledge(docs);

  try {
    const datapackId = await ensureDatapack();
    const conversation = await mekoCall("conversation_create", {
      agent_id: "stall-setup",
      session_id: "stall-memory-setup",
      datapack_id: datapackId,
      title: "Stall Memory setup",
    });
    const files = knowledgeFiles();
    let existingFileCount = 0;
    try {
      const desc = await mekoCall("datapack_describe", {
        datapack_id: datapackId,
        include_status: true,
        conversation_id: conversation.id,
      });
      existingFileCount = Number(desc?.knowledge_base_file_count || desc?.status?.knowledge_base_document_count || 0);
    } catch {
      // Fall back to checking uploads below.
    }
    if (existingFileCount < files.length) {
      for (const file of files) {
        await uploadKnowledgeFile(file, conversation.id, datapackId);
      }
    }
    contextMode = {
      memory: "meko",
      memoryLabel: isCloudMeko() ? "Meko Cloud connected" : "Meko connected",
      datapackId,
      datapackName: config.datapackName,
      cloud: isCloudMeko(),
    };
  } catch (error) {
    contextMode = {
      memory: "demo",
      memoryLabel: "Demo memory — Meko is not connected",
      datapackId: null,
      datapackName: config.datapackName,
      error: error.message,
    };
  }
  return contextMode;
}

export async function resetDemo() {
  resetState();
  resetFallback();
  if (contextMode.memory === "meko") {
    try {
      await resetDatapack();
    } catch (error) {
      contextMode.error = error.message;
    }
  }
  return bootContext();
}

const GOODS = {
  tomatoes: "tomato",
  rice: "rice",
  maize: "maize",
  onions: "onion",
  yam: "yam",
  plantain: "plantain",
  "garden eggs": "gardenegg",
  pepper: "pepper",
  fish: "fish",
  cloth: "cloth",
  fruit: "fruit",
  other: "other",
};

function familyFor(issueFamily, goods) {
  const crop = GOODS[String(goods || "").trim().toLowerCase()];
  if (!crop) return issueFamily;
  if (issueFamily.includes("price")) return `${crop}-price-delivery`;
  if (issueFamily.includes("short-weight")) return `${crop}-short-weight`;
  if (issueFamily.includes("spoilage")) return `${crop}-spoilage`;
  if (issueFamily.includes("delay")) return `${crop}-delay-only`;
  return issueFamily;
}

export function listTickets() {
  const state = readState();
  return loadTickets().map((ticket) => ({
    ...ticket,
    reuseKey: reuseKey(ticket.issueFamily),
    status: state.tickets[ticket.id]?.status || "open",
    lastRun: state.tickets[ticket.id]?.lastRun || null,
  }));
}

export function createTicket(input) {
  const seller = String(input.seller || "").trim();
  const stall = String(input.stall || "").trim();
  const body = String(input.body || "").trim();
  const chosenFamily = String(input.issueFamily || "").trim();
  const type = DISPUTE_TYPES.find((item) => item.id === chosenFamily);
  if (!seller || !stall || body.length < 12) {
    throw new Error("Add the seller, the stall, and what happened.");
  }
  if (!type) throw new Error("Choose a dispute type.");
  const issueFamily = familyFor(chosenFamily, input.goods);

  const posted = String(input.posted || "").trim();
  const claimed = String(input.claimed || "").trim();
  const priceNote = posted && claimed
    ? ` The seller posted ${posted} cedis. The buyer says ${claimed}.`
    : "";
  const state = readState();
  const custom = state.customTickets || [];
  const ticket = {
    id: `CU-${String(custom.length + 1).padStart(3, "0")}`,
    sample: false,
    label: "Entered on this desk",
    seller,
    stall,
    issueFamily,
    goods: String(input.goods || "").trim() || null,
    repeatOf: null,
    title: String(input.title || "").trim() || `${type.label} · ${seller}`,
    body: `${body}${priceNote}`,
    channel: String(input.channel || "In person").trim() || "In person",
    openedAt: new Date().toISOString(),
    demoRole: "custom",
  };
  state.customTickets = [...custom, ticket];
  writeState(state);
  return { ...ticket, status: "open", lastRun: null };
}

export async function listMemories() {
  if (contextMode.memory === "meko") {
    const datapackId = await ensureDatapack();
    const conversation = await mekoCall("conversation_create", {
      agent_id: "stall-setup",
      session_id: "stall-memory-setup",
      datapack_id: datapackId,
      title: "Stall Memory setup",
    });
    const [mine, promoted] = await Promise.all([
      mekoCall("memory_get_all", {
        conversation_id: conversation.id,
        datapack_id: datapackId,
        page_size: 50,
      }),
      mekoCall("memory_get_all", {
        conversation_id: conversation.id,
        datapack_id: datapackId,
        promoted: true,
        page_size: 50,
      }),
    ]);
    const rows = [
      ...(promoted.promoted_memories || []).map((item) => ({
        id: item.id,
        text: item.data,
        agentId: item.agent_id,
        promoted: true,
        createdAt: item.promoted_to_kb_at || item.created_at,
      })),
      ...(mine.memories || []).map((item) => ({
        id: item.id,
        text: item.data,
        agentId: item.agent_id,
        promoted: false,
        createdAt: item.created_at,
      })),
    ];
    return rows.filter((row) => String(row.text || "").includes(FIX_MARK));
  }
  return fallbackListMemories().map((item) => ({
    id: item.id,
    text: item.memory,
    agentId: item.agent_id,
    promoted: false,
    createdAt: item.created_at,
  }));
}

export async function resolveTicket({ ticketId, agentId }) {
  const ticket = loadTickets().find((item) => item.id === ticketId);
  if (!ticket) throw new Error("Unknown ticket");
  const agent = AGENTS[agentId];
  if (!agent) throw new Error("Unknown agent");

  const started = Date.now();
  const steps = [];
  const reasoner = await detectReasoner();
  const conversationId = await openConversation(agentId, ticket);

  const query = `${ticket.title}. ${ticket.body} ${ticket.seller} ${ticket.stall} ${familyLabel(ticket.issueFamily)}`;
  const searchStarted = Date.now();
  let search = await searchContext(query, conversationId, agentId);
  let fixes = collectFixes(search);
  let reusedFix = fixes.find((fix) => sameDispute(fix.family, ticket.issueFamily)) || null;
  if (!reusedFix) {
    await new Promise((resolve) => setTimeout(resolve, 450));
    const retry = await searchContext(query, conversationId, agentId);
    const retryFixes = collectFixes(retry);
    const retryFix = retryFixes.find((fix) => sameDispute(fix.family, ticket.issueFamily)) || null;
    if (retryFix) {
      search = retry;
      fixes = retryFixes;
      reusedFix = retryFix;
    }
  }
  steps.push({
    id: "search",
    title: "Search Stall Memory",
    detail: "Look through saved fixes, policy notes, and earlier ticket conversations before solving.",
    ms: Date.now() - searchStarted,
  });
  const policies = policySnippets(search);

  if (reusedFix) {
    steps.push({
      id: "reuse",
      title: "Reuse the approved fix",
      detail: `Found the fix from ${reusedFix.ticket}, saved by ${reusedFix.learnedBy}.`,
      ms: 0,
    });
  } else {
    steps.push({
      id: "policy",
      title: "Read the stall policies",
      detail: policies.length ? "Matched market notes in the knowledge base." : "No earlier fix was on file, so the desk worked from the policy notes.",
      ms: 0,
    });
    steps.push({
      id: "fresh",
      title: "Work out a fresh resolution",
      detail: "No approved fix matched this issue family.",
      ms: 0,
    });
  }

  const decision = reusedFix?.decision || ruleFor(ticket, policies);
  const replyDraft = fallbackDecision(ticket, reusedFix, policies);
  const withoutMemoryReply = fallbackDecision(ticket, null, policies);
  const system = [
    "Rewrite the required reply as a short message to the seller.",
    "Start with the seller name.",
    "Keep every fact and every number from the required reply.",
    "If the required reply reuses a saved fix, write the exact phrase \"This reuses the approved fix from\" followed by that earlier ticket id.",
    "The earlier ticket is a different ticket from the current one. Never call the earlier ticket the current ticket.",
    "Use cedis. Do not add thanks, a new fee, another currency, or a new rule.",
  ].join(" ");
  const user = [
    `Seller name: ${ticket.seller}`,
    `Current ticket: ${ticket.id}`,
    reusedFix
      ? `This reuses the saved fix from ${reusedFix.ticket}. The reply must include ${reusedFix.ticket}.`
      : "This is the first resolution. No saved fix matched.",
    `Required reply: ${replyDraft}`,
  ].join("\n");
  const guard = {
    seller: ticket.seller,
    decision: `${decision} ${replyDraft}`,
    reusedFrom: reusedFix?.ticket || "",
    currentTicket: ticket.id,
  };

  const written = await writeResolution({
    reasoner,
    system,
    user,
    fallbackText: replyDraft,
    guard,
  });

  const reply = written.usedFallback ? replyDraft : written.text.trim();
  steps.push({
    id: "reply",
    title: written.usedFallback ? "Write the seller reply with labeled fallback" : "Write the seller reply",
    detail: written.usedFallback
      ? written.error || "The reply used the labeled demo reasoning path."
      : `The reply used ${reasoner.label}.`,
    ms: 0,
  });

  if (contextMode.memory === "meko") {
    await mekoCall("conversation_add_message", {
      conversation_id: conversationId,
      agent_id: agentId,
      datapack_id: contextMode.datapackId,
      input: `${ticket.id}: ${ticket.body}`,
      output: reply,
      reasoning: reusedFix
        ? `Reused approved fix from ${reusedFix.ticket}`
        : "No approved fix matched; solved from policy notes",
      plan: steps.map((step) => step.title),
      seed: `${ticket.id}-${agentId}-${conversationId}`,
    });
  }

  const run = {
    ticketId: ticket.id,
    agentId,
    agentName: agent.name,
    reused: Boolean(reusedFix),
    reusedFrom: reusedFix,
    reply,
    replySource: written.usedFallback ? "labeled-fallback" : "model",
    modelDraft: written.modelDraft || null,
    modelNote: written.usedFallback ? written.error || null : null,
    decision,
    withoutMemory: {
      decision: ruleFor(ticket, policies),
      reply: withoutMemoryReply,
      steps: 4,
      label: "Without saved memory",
    },
    withMemory: reusedFix
      ? {
          decision,
          reply: replyDraft,
          steps: 3,
          from: reusedFix.ticket,
          label: "With saved memory",
        }
      : null,
    steps,
    stepCount: steps.length,
    ms: Date.now() - started,
    tokens: written.inputTokens + written.outputTokens,
    tokenSource: written.tokenSource,
    reasoner: written.usedFallback
      ? {
          mode: "demo-reasoning",
          label: reasoner.real
            ? `Labeled fallback — ${reasoner.label} draft was not used`
            : "Demo reasoning — no model key",
          real: false,
          attempted: reasoner.real ? reasoner.label : null,
        }
      : reasoner,
    memoryMode: contextMode,
    search: {
      memory: search.memory.map((hit) => ({ id: hit.id, text: hit.memory, score: hit.score, agentId: hit.agent_id })),
      knowledge: search.knowledge.map((hit) => ({
        id: hit.id,
        text: hit.chunk_text,
        score: hit.rerank_score,
        fromMemory: hit.metadata_filters?.source === "memory" || String(hit.chunk_text || "").includes(FIX_MARK),
      })),
      conversation: search.conversation,
      tokenSavings: search.tokenSavings,
    },
    conversationId,
    status: "awaiting-approval",
    createdAt: new Date().toISOString(),
  };

  const state = readState();
  state.tickets[ticket.id] = { status: "awaiting-approval", lastRun: run };
  state.runs.unshift(run);
  writeState(state);
  return run;
}

export async function approveTicket({ ticketId, save }) {
  const state = readState();
  const current = state.tickets[ticketId];
  if (!current?.lastRun) throw new Error("Resolve the ticket before approving it");
  const ticket = loadTickets().find((item) => item.id === ticketId);
  const run = current.lastRun;

  if (save) {
    const text = fixText({ ticket, agentId: run.agentId, decision: run.decision });
    if (contextMode.memory === "meko") {
      const added = await mekoCall("memory_add", {
        text,
        conversation_id: run.conversationId,
        agent_id: run.agentId,
        datapack_id: contextMode.datapackId,
        metadata: JSON.stringify({ ticket: ticket.id, family: ticket.issueFamily, sample: true }),
      });
      const memoryId = added.results?.[0]?.id || added.id || added.memory_id;
      if (memoryId) {
        await mekoCall("memory_promote", {
          conversation_id: run.conversationId,
          agent_id: run.agentId,
          datapack_id: contextMode.datapackId,
          memory_ids: [memoryId],
        });
      }
      run.savedMemoryId = memoryId || null;
    } else {
      const memory = {
        id: `demo-${ticket.id}`,
        memory: text,
        agent_id: run.agentId,
        created_at: new Date().toISOString(),
        score: 1,
      };
      fallbackAddMemory(memory);
      run.savedMemoryId = memory.id;
    }
    run.saved = true;
  } else {
    run.saved = false;
  }

  run.status = save ? "remembered" : "resolved";
  state.tickets[ticketId] = { status: run.status, lastRun: run };
  writeState(state);
  return run;
}

export async function metricsSnapshot() {
  const state = readState();
  const runs = state.runs;
  const first = runs.filter((run) => !run.reused);
  const repeat = runs.filter((run) => run.reused);
  const avg = (rows, key) => (rows.length ? rows.reduce((sum, row) => sum + row[key], 0) / rows.length : 0);
  let mekoMetrics = null;
  if (contextMode.memory === "meko") {
    try {
      const conversation = await mekoCall("conversation_create", {
        agent_id: "stall-setup",
        session_id: "stall-memory-setup",
        datapack_id: contextMode.datapackId,
        title: "Stall Memory setup",
      });
      const desc = await mekoCall("datapack_describe", {
        conversation_id: conversation.id,
        datapack_id: contextMode.datapackId,
        include_status: true,
      });
      mekoMetrics = {
        datapackId: desc.datapack_id,
        datapackName: desc.datapack_name,
        status: desc.status?.status || "active",
        memoryCount: desc.memory_count ?? 0,
        collectiveMemoryCount: desc.collective_memory_count ?? 0,
        knowledgeBaseFileCount: desc.knowledge_base_file_count ?? 0,
        knowledgeChunkCount: desc.knowledge_chunk_count ?? 0,
      };
    } catch (error) {
      mekoMetrics = { error: error.message };
    }
  }
  return {
    ticketCount: loadTickets().length,
    repeatTickets: loadTickets().filter((ticket) => ticket.repeatOf).length,
    resolved: Object.keys(state.tickets).length,
    remembered: Object.values(state.tickets).filter((item) => item.status === "remembered").length,
    firstTime: {
      count: first.length,
      avgMs: Math.round(avg(first, "ms")),
      avgSteps: Number(avg(first, "stepCount").toFixed(2)),
      avgTokens: Math.round(avg(first, "tokens")),
    },
    repeat: {
      count: repeat.length,
      avgMs: Math.round(avg(repeat, "ms")),
      avgSteps: Number(avg(repeat, "stepCount").toFixed(2)),
      avgTokens: Math.round(avg(repeat, "tokens")),
    },
    proof: state.proof,
    mekoMetrics,
    contextMode,
  };
}

export async function runProof() {
  await resetDemo();
  const pairs = [
    ["SM-001", "SM-002"],
    ["SM-004", "SM-005"],
    ["SM-006", "SM-011"],
    ["SM-007", "SM-008"],
    ["SM-031", "SM-032"],
  ];
  // The second id in each pair is a fresh family on purpose for the first pass,
  // then a true repeat is resolved after the first ticket is remembered.
  const firstIds = ["SM-001", "SM-004", "SM-006", "SM-007", "SM-008"];
  const repeatIds = ["SM-002", "SM-014", "SM-016", "SM-017", "SM-024"];
  const firstRuns = [];
  for (const id of firstIds) {
    const run = await resolveTicket({ ticketId: id, agentId: "kwame-desk" });
    await approveTicket({ ticketId: id, save: true });
    firstRuns.push(run);
  }
  const repeatRuns = [];
  for (const id of repeatIds) {
    const run = await resolveTicket({ ticketId: id, agentId: "abena-night" });
    repeatRuns.push(run);
  }
  const avg = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
  const proof = {
    ranAt: new Date().toISOString(),
    note: "SAMPLE DATA proof. First-time tickets were solved by Kwame's Desk and approved into memory. Repeat tickets were solved by Abena's Night Desk.",
    firstTime: {
      tickets: firstIds,
      avgMs: Math.round(avg(firstRuns, "ms")),
      avgSteps: Number(avg(firstRuns, "stepCount").toFixed(2)),
      avgTokens: Math.round(avg(firstRuns, "tokens")),
      reused: firstRuns.filter((run) => run.reused).length,
    },
    repeat: {
      tickets: repeatIds,
      avgMs: Math.round(avg(repeatRuns, "ms")),
      avgSteps: Number(avg(repeatRuns, "stepCount").toFixed(2)),
      avgTokens: Math.round(avg(repeatRuns, "tokens")),
      reused: repeatRuns.filter((run) => run.reused).length,
    },
    pairs,
  };
  const state = readState();
  state.proof = proof;
  writeState(state);
  return proof;
}

export function knowledgeCatalog() {
  return knowledgeFiles().map((file) => ({
    filename: path.basename(file),
    text: fs.readFileSync(file, "utf8"),
    label: "SAMPLE DATA",
  }));
}
