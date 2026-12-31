import express from "express";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import {
  AGENTS,
  approveTicket,
  bootContext,
  createTicket,
  DISPUTE_TYPES,
  getContextMode,
  knowledgeCatalog,
  listMemories,
  listTickets,
  metricsSnapshot,
  resetDemo,
  resolveTicket,
  runProof,
} from "./agent.js";
import { detectReasoner } from "./llm.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

let booted = null;
let lastBootAttempt = 0;
app.use(async (_req, _res, next) => {
  try {
    const needsRetry =
      booted &&
      config.mekoToken &&
      getContextMode().memory !== "meko" &&
      Date.now() - lastBootAttempt > 10_000;
    if (!booted || needsRetry) {
      lastBootAttempt = Date.now();
      booted = bootContext();
    }
    await booted;
    next();
  } catch (error) {
    next(error);
  }
});

app.get("/api/health", async (_req, res) => {
  const reasoner = await detectReasoner();
  res.json({
    ok: true,
    product: "Stall Memory",
    context: getContextMode(),
    reasoner,
  });
});

app.get("/api/bootstrap", async (_req, res) => {
  const reasoner = await detectReasoner();
  res.json({
    agents: Object.values(AGENTS),
    tickets: listTickets(),
    disputeTypes: DISPUTE_TYPES,
    knowledge: knowledgeCatalog(),
    context: getContextMode(),
    reasoner,
    sampleNotice: "Every seller, stall, ticket, and policy note in this app is labeled sample data.",
  });
});

app.get("/api/tickets", (_req, res) => {
  res.json({ tickets: listTickets() });
});

app.post("/api/tickets", (req, res) => {
  try {
    const ticket = createTicket(req.body || {});
    res.json({ ticket, tickets: listTickets() });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/tickets/:id/resolve", async (req, res) => {
  try {
    const run = await resolveTicket({
      ticketId: req.params.id,
      agentId: req.body.agentId || "kwame-desk",
    });
    res.json({ run });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/tickets/:id/approve", async (req, res) => {
  try {
    const run = await approveTicket({
      ticketId: req.params.id,
      save: req.body.save !== false,
    });
    res.json({ run });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/memories", async (_req, res) => {
  try {
    res.json({ memories: await listMemories(), context: getContextMode() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/metrics", async (_req, res) => {
  try {
    res.json(await metricsSnapshot());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/proof", async (_req, res) => {
  try {
    res.json({ proof: await runProof() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/demo/reset", async (_req, res) => {
  try {
    const context = await resetDemo();
    res.json({ ok: true, context, tickets: listTickets() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const dist = path.join(config.root, "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(dist, "index.html"));
  });
}

if (!process.env.VERCEL) {
  await bootContext();
  app.listen(config.port, "127.0.0.1", () => {
    const mode = getContextMode();
    console.log(`Stall Memory listening on http://127.0.0.1:${config.port}`);
    console.log(`Context: ${mode.memoryLabel}`);
  });
}

export default app;
