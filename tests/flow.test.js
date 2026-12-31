import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { replyKeepsDecision } from "../server/local-model.js";

test("model drafts that change the stall decision are rejected", () => {
  const decision = "Keep the sale at the posted crate price. Ask the seller for the chalkboard photo or quote slip. If the rider was more than 45 minutes late, add a delivery-fee credit.";
  assert.equal(replyKeepsDecision(
    "Ama Mensah should keep the sale at the posted crate price of 220 cedis. Ask the seller for the chalkboard photo. If the rider was more than 45 minutes late, add a delivery-fee credit.",
    { seller: "Ama Mensah", decision, reusedFrom: "" },
  ), true);
  assert.equal(replyKeepsDecision(
    "Ama Mensah, Makola, tomato row, stall 14, decided to keep the sale at the posted crate price of 220 cedis per crate. She asked for the chalkboard photo from the buyer. Add a delivery fee credit if the buyer was more than four and a half hours late.",
    { seller: "Ama Mensah", decision, reusedFrom: "" },
  ), false);
  assert.equal(replyKeepsDecision(
    "Ama Mensah, keep the sale at the posted crate price. Ask the seller for the chalkboard photo or quote slip. If the rider was more than 45 minutes late, add a delivery-fee credit.",
    { seller: "Ama Mensah", decision, reusedFrom: "" },
  ), true);
  assert.equal(replyKeepsDecision(
    "Ama Mensah, keep the sale at the posted crate price. If the buyer says a lower number, do not override the posted price. If the rider was more than 45 minutes late, add a delivery-fee credit.",
    { seller: "Ama Mensah", decision, reusedFrom: "" },
  ), false);
  assert.equal(replyKeepsDecision(
    "Ama Mensah, keep the sale at the posted price. A buyer saying a lower number does not override it. Ask the seller for the chalkboard photo. If the rider was more than 45 minutes late, add a delivery-fee credit.",
    { seller: "Ama Mensah", decision: `${decision} A buyer saying a lower number does not override the posted price.`, reusedFrom: "" },
  ), true);
  assert.equal(replyKeepsDecision(
    "Adwoa Boateng, keep the original crate price. If the rider was more than 45 minutes late, include an additional delivery fee. The approved fix from SM-001 remains valid.",
    { seller: "Adwoa Boateng", decision: `${decision} Reused the approved fix from SM-001.`, reusedFrom: "SM-001" },
  ), false);
  assert.equal(replyKeepsDecision(
    "Adwoa Boateng, keep the sale at the posted crate price. Ask the seller for the chalkboard photo or quote slip. If the rider was more than 45 minutes late, add a delivery-fee credit. This reuses the earlier saved fix.",
    { seller: "Adwoa Boateng", decision: `${decision} Reused the approved fix from SM-001.`, reusedFrom: "SM-001" },
  ), false);
  assert.equal(replyKeepsDecision(
    "Adwoa Boateng, this reuses the saved fix from SM-001. Keep the sale at the posted crate price. Ask the seller for the chalkboard photo or quote slip. If the rider was more than 45 minutes late, add a delivery-fee credit.",
    { seller: "Adwoa Boateng", decision: `${decision} Reused the approved fix from SM-001.`, reusedFrom: "SM-001" },
  ), true);
  assert.equal(replyKeepsDecision(
    "Fiifi Coleman, this reuses the saved fix from SM-004. If the load is more than 1 kg short of the stall scale slip, replace the missing weight. The last draft left out a required fact. Write the required reply again.",
    { seller: "Fiifi Coleman", decision: "If the load is more than 1 kg short of the stall scale slip. Reused the approved fix from SM-004.", reusedFrom: "SM-004" },
  ), false);
});


test("reused fixes do not misidentify the current ticket", () => {
  const guard = {
    seller: "Adwoa Boateng",
    decision: "Keep the sale at the posted crate price. Ask the seller for the chalkboard photo or quote slip. Reused the approved fix from SM-001.",
    reusedFrom: "SM-001",
    currentTicket: "SM-002",
  };
  assert.equal(replyKeepsDecision("Adwoa Boateng, this ticket (SM-001) reuses the approved fix. Keep the sale at the posted crate price in cedis. A buyer’s lower number does not override the posted price. Please provide the chalkboard photo or the quote slip for the Makola tomato row, stall 22.", guard), false);
  assert.equal(replyKeepsDecision("Adwoa Boateng, this reuses the approved fix from SM-001 for ticket SM-002. Keep the sale at the posted crate price. Please provide the chalkboard photo or quote slip.", guard), true);
  assert.equal(replyKeepsDecision("Adwoa Boateng, this reuses the approved fix from SM-0010. Keep the sale at the posted crate price. Please provide the chalkboard photo or quote slip.", guard), false);
});

const port = 4199;
const base = `http://127.0.0.1:${port}`;

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return response.json();
    } catch {
      // The server is still starting.
    }
    await delay(250);
  }
  throw new Error("Stall Memory did not start");
}

async function api(path, options) {
  const response = await fetch(`${base}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await response.json();
  assert.equal(response.ok, true, body.error || path);
  return body;
}

test("sample queue, memory reuse, and approval", async (t) => {
  const child = spawn("node", ["server/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      MEKO_DATAPACK_NAME: "stall-memory-test",
      LOCAL_MODEL: "off",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill("SIGTERM"));

  const health = await waitForHealth();
  assert.equal(health.ok, true);
  assert.ok(["meko", "demo"].includes(health.context.memory));

  await api("/api/demo/reset", { method: "POST", body: "{}" });
  const boot = await api("/api/bootstrap");
  assert.ok(boot.tickets.length >= 30);
  assert.ok(boot.tickets.every((ticket) => ticket.sample && ticket.label === "SAMPLE DATA"));
  assert.ok(boot.tickets.filter((ticket) => ticket.repeatOf).length >= 10);

  const first = await api("/api/tickets/SM-001/resolve", {
    method: "POST",
    body: JSON.stringify({ agentId: "kwame-desk" }),
  });
  assert.equal(first.run.reused, false);
  assert.equal(first.run.status, "awaiting-approval");
  assert.ok(first.run.steps.some((step) => step.id === "search"));

  const saved = await api("/api/tickets/SM-001/approve", {
    method: "POST",
    body: JSON.stringify({ save: true }),
  });
  assert.equal(saved.run.status, "remembered");
  assert.equal(saved.run.saved, true);

  const memories = await api("/api/memories");
  assert.ok(memories.memories.length >= 1);
  assert.ok(memories.memories.some((memory) => memory.text.includes("SM-001")));

  const second = await api("/api/tickets/SM-002/resolve", {
    method: "POST",
    body: JSON.stringify({ agentId: "abena-night" }),
  });
  assert.equal(second.run.reused, true);
  assert.equal(second.run.reusedFrom.ticket, "SM-001");
  assert.ok(second.run.steps.some((step) => step.id === "reuse"));
  assert.ok(second.run.stepCount < first.run.stepCount);

  const metrics = await api("/api/metrics");
  assert.ok(metrics.ticketCount >= 30);
  assert.equal(metrics.remembered >= 1, true);
  assert.equal(first.run.withoutMemory.steps, 4);
  assert.equal(second.run.withMemory.from, "SM-001");
});

test("short-weight dispute and a custom ticket reuse saved memory", async (t) => {
  const child = spawn("node", ["server/index.js"], {
    env: {
      ...process.env,
      PORT: "4198",
      MEKO_DATAPACK_NAME: "stall-memory-custom-test",
      LOCAL_MODEL: "off",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill("SIGTERM"));

  const customBase = "http://127.0.0.1:4198";
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`${customBase}/api/health`);
      if (response.ok) break;
    } catch {
      // The server is still starting.
    }
    await delay(250);
  }

  async function customApi(path, options) {
    const response = await fetch(`${customBase}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const body = await response.json();
    assert.equal(response.ok, true, body.error || path);
    return body;
  }

  await customApi("/api/demo/reset", { method: "POST", body: "{}" });
  const first = await customApi("/api/tickets/SM-004/resolve", {
    method: "POST",
    body: JSON.stringify({ agentId: "kwame-desk" }),
  });
  assert.equal(first.run.reused, false);
  assert.match(first.run.decision, /1 kg/);
  assert.equal(first.run.withMemory, null);

  await customApi("/api/tickets/SM-004/approve", {
    method: "POST",
    body: JSON.stringify({ save: true }),
  });

  const repeat = await customApi("/api/tickets/SM-014/resolve", {
    method: "POST",
    body: JSON.stringify({ agentId: "abena-night" }),
  });
  assert.equal(repeat.run.reused, true);
  assert.equal(repeat.run.reusedFrom.ticket, "SM-004");
  assert.ok(repeat.run.stepCount < first.run.stepCount);
  assert.match(repeat.run.withoutMemory.reply, /1 kg/);

  const created = await customApi("/api/tickets", {
    method: "POST",
    body: JSON.stringify({
      seller: "Akua Sarpong",
      stall: "Agbogbloshie, onion shed",
      issueFamily: "onion-short-weight",
      channel: "WhatsApp",
      body: "Akua's buyer says the onion bags are 2 kg short of the stall scale slip.",
    }),
  });
  assert.equal(created.ticket.id, "CU-001");
  assert.equal(created.ticket.label, "Entered on this desk");

  const custom = await customApi(`/api/tickets/${created.ticket.id}/resolve`, {
    method: "POST",
    body: JSON.stringify({ agentId: "abena-night" }),
  });
  assert.equal(custom.run.reused, true);
  assert.equal(custom.run.reusedFrom.ticket, "SM-004");

  await customApi("/api/tickets/SM-007/resolve", {
    method: "POST",
    body: JSON.stringify({ agentId: "kwame-desk" }),
  });
  await customApi("/api/tickets/SM-007/approve", {
    method: "POST",
    body: JSON.stringify({ save: true }),
  });
  const rice = await customApi("/api/tickets", {
    method: "POST",
    body: JSON.stringify({
      seller: "Efua Mensah",
      stall: "Tema Station, rice stall",
      issueFamily: "tomato-price-delivery",
      goods: "rice",
      channel: "Phone",
      posted: "480",
      claimed: "450",
      body: "Efua posted 480 cedis for a rice bag. The buyer says the quote was 450.",
    }),
  });
  assert.equal(rice.ticket.issueFamily, "rice-price-delivery");
  const riceRun = await customApi(`/api/tickets/${rice.ticket.id}/resolve`, {
    method: "POST",
    body: JSON.stringify({ agentId: "abena-night" }),
  });
  assert.equal(riceRun.run.reused, true);
  assert.equal(riceRun.run.reusedFrom.ticket, "SM-007");
  assert.doesNotMatch(riceRun.run.decision, /crate/);

  const maize = await customApi("/api/tickets", {
    method: "POST",
    body: JSON.stringify({
      seller: "Selasi Agbeko",
      stall: "Tema Station, maize stall",
      issueFamily: "tomato-price-delivery",
      goods: "maize",
      body: "Selasi posted 210 cedis for maize. The buyer says the quote was 190.",
    }),
  });
  const maizeRun = await customApi(`/api/tickets/${maize.ticket.id}/resolve`, {
    method: "POST",
    body: JSON.stringify({ agentId: "abena-night" }),
  });
  assert.equal(maizeRun.run.reused, false);
  assert.doesNotMatch(maizeRun.run.decision, /crate/);
});
