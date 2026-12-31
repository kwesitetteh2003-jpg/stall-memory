import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config, isCloudMeko } from "./config.js";

let rpcId = 1;

function parseToolResult(payload) {
  if (payload?.error) {
    const message = payload.error.message || JSON.stringify(payload.error);
    throw new Error(message);
  }
  const result = payload?.result;
  if (!result) throw new Error("Meko returned an empty result");
  if (result.isError) {
    const text = result.content?.[0]?.text || "Meko tool failed";
    throw new Error(text);
  }
  const text = result.content?.[0]?.text;
  if (typeof text !== "string") return result.structuredContent ?? result;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && parsed.error) {
      throw new Error(parsed.detail || parsed.error);
    }
    return parsed;
  } catch (error) {
    if (error instanceof SyntaxError) return text;
    throw error;
  }
}

async function readMcpBody(response) {
  const raw = await response.text();
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const dataLine = trimmed
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  if (!dataLine) throw new Error(`Meko returned an unreadable reply: ${trimmed.slice(0, 180)}`);
  return JSON.parse(dataLine.slice(5).trim());
}

export async function mekoCall(name, args = {}) {
  if (!config.mekoToken) {
    throw new Error("No Meko token. Start local Meko or set MEKO_API_KEY.");
  }
  const response = await fetch(config.mekoUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.mekoToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": "stall-memory/1.0",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: rpcId++,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Meko HTTP ${response.status}: ${body.slice(0, 240)}`);
  }
  return parseToolResult(await readMcpBody(response));
}

async function setupConversation(datapackId) {
  const created = await mekoCall("conversation_create", {
    agent_id: "stall-setup",
    session_id: "stall-memory-setup",
    datapack_id: datapackId,
    title: "Stall Memory setup",
  });
  return created.id;
}

async function listDatapacks() {
  if (!isCloudMeko()) {
    const response = await fetch(config.mekoUrl.replace(/\/mcp$/, "/api/v1/datapacks"), {
      headers: {
        Authorization: `Bearer ${config.mekoToken}`,
        "User-Agent": "stall-memory/1.0",
      },
    });
    if (response.ok) {
      const body = await response.json();
      return body.data || [];
    }
  }
  const conversationId = await setupConversation();
  const listed = await mekoCall("datapack_list", {
    conversation_id: conversationId,
    query: config.datapackName,
    limit: 20,
  });
  return listed.datapacks || [];
}

export async function mekoPing() {
  return listDatapacks();
}

export async function ensureDatapack() {
  if (config.datapackId) return config.datapackId;
  const packs = await listDatapacks();
  const found = (Array.isArray(packs) ? packs : []).find(
    (pack) => pack.name === config.datapackName || pack.datapack_name === config.datapackName,
  );
  if (found) {
    config.datapackId = found.datapack_id || found.id;
    return config.datapackId;
  }
  const conversationId = await setupConversation();
  const created = await mekoCall("datapack_create", {
    name: config.datapackName,
    conversation_id: conversationId,
  });
  config.datapackId = created.datapack_id;
  if (!config.datapackId) throw new Error("Meko did not return a datapack id");
  return config.datapackId;
}

export async function resetDatapack() {
  const current = await ensureDatapack();
  if (process.env.MEKO_DATAPACK_ID) {
    // Pinned cloud datapack: clear memories without deleting the datapack itself.
    const conversationId = await setupConversation(current);
    for (const agentId of ["kwame-desk", "abena-night", "stall-setup", undefined]) {
      try {
        const args = { conversation_id: conversationId, datapack_id: current };
        if (agentId) args.agent_id = agentId;
        await mekoCall("memory_delete_all", args);
      } catch {
        // Ignore if no memories exist for this agent.
      }
    }
    return current;
  }
  try {
    const conversationId = await setupConversation(current);
    await mekoCall("datapack_delete", { datapack_id: current, conversation_id: conversationId });
  } catch {
    // A missing datapack is fine; we create a fresh one next.
  }
  config.datapackId = "";
  const packs = await listDatapacks();
  const leftover = packs.find((pack) => (pack.name || pack.datapack_name) === config.datapackName);
  if (leftover) {
    const conversationId = await setupConversation(leftover.datapack_id);
    await mekoCall("datapack_delete", {
      datapack_id: leftover.datapack_id,
      conversation_id: conversationId,
    });
  }
  config.datapackId = "";
  return ensureDatapack();
}

async function waitForDocument(documentKey, conversationId, datapackId) {
  for (let i = 0; i < 20; i += 1) {
    const status = await mekoCall("knowledgebase_document_status", {
      document_key: documentKey,
      conversation_id: conversationId,
      datapack_id: datapackId,
    });
    if (status.state === "completed") return status;
    if (status.state === "failed" || status.state === "abandoned") {
      throw new Error(status.message || `Knowledge upload ${status.state}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("Knowledge file did not finish indexing");
}

async function uploadCloudDocument(filePath, conversationId, datapackId) {
  const bytes = fs.readFileSync(filePath);
  const filename = path.basename(filePath);
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const head = bytes.subarray(0, 3072).toString("base64");
  const ticket = await mekoCall("knowledgebase_upload_document", {
    filename,
    size: bytes.length,
    content_hash: hash,
    content_head_base64: head,
    conversation_id: conversationId,
    datapack_id: datapackId,
  });
  if (ticket.already_uploaded) return ticket;
  const form = new FormData();
  for (const [key, value] of Object.entries(ticket.fields || {})) {
    form.append(key, value);
  }
  form.append("file", new Blob([bytes]), filename);
  const uploaded = await fetch(ticket.url, { method: "POST", body: form });
  if (!uploaded.ok) {
    throw new Error(`Knowledge upload failed with HTTP ${uploaded.status}`);
  }
  return waitForDocument(ticket.key || ticket.document_key, conversationId, datapackId);
}

export async function uploadKnowledgeFile(filePath, conversationId, datapackId) {
  if (!isCloudMeko()) {
    const uploaded = await mekoCall("knowledgebase_upload_file", {
      path: filePath,
      conversation_id: conversationId,
      datapack_id: datapackId,
      agent_id: "stall-setup",
    });
    if (uploaded.already_uploaded || uploaded.state === "completed") return uploaded;
    if (uploaded.document_key || uploaded.key) {
      return waitForDocument(uploaded.document_key || uploaded.key, conversationId, datapackId);
    }
    return uploaded;
  }
  return uploadCloudDocument(filePath, conversationId, datapackId);
}

export function normalizeSearch(search) {
  const results = search?.results || {};
  const memory = Array.isArray(results.memory) ? results.memory : [];
  const knowledge = Array.isArray(results.knowledge_base) ? results.knowledge_base : [];
  const conversation = results.conversation?.hits || [];
  return {
    memory,
    knowledge,
    conversation,
    tokenSavings: search?.token_savings || null,
    raw: search,
  };
}
