import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const outDir = "/tmp/stall-demo";
const videoDir = path.join(outDir, "app-video");
fs.rmSync(videoDir, { recursive: true, force: true });
fs.mkdirSync(videoDir, { recursive: true });

await fetch("http://127.0.0.1:4173/api/demo/reset", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{}",
});

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: videoDir, size: { width: 1920, height: 1080 } },
});
const page = await context.newPage();
await page.addInitScript(() => {
  const install = () => {
    if (document.getElementById("demo-cursor")) return;
    const cursor = document.createElement("div");
    cursor.id = "demo-cursor";
    cursor.style.cssText = [
      "position:fixed",
      "left:0",
      "top:0",
      "width:34px",
      "height:42px",
      "pointer-events:none",
      "z-index:2147483647",
      "filter:drop-shadow(0 4px 8px rgba(0,0,0,.35))",
      "transform:translate(-40px,-40px)",
    ].join(";");
    cursor.innerHTML = '<svg width="34" height="42" viewBox="0 0 34 42" fill="none"><path d="M3 2.5L3 33.5L11.2 26.2L16.4 38.5L21.2 36.4L16 24.2L28.5 24.2L3 2.5Z" fill="#f6efe4" stroke="#10241d" stroke-width="2.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(cursor);
    window.addEventListener("mousemove", (event) => {
      cursor.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
    }, true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
});

const started = Date.now();
const marks = [];
const mark = (name) => marks.push({ name, t: (Date.now() - started) / 1000 });

async function glide(locator, steps = 56) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Missing target for cursor move");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
}

async function click(locator) {
  await glide(locator);
  await page.waitForTimeout(280);
  await locator.click();
}

async function drift(x, y, steps = 36) {
  await page.mouse.move(x, y, { steps });
}

await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
await drift(420, 260, 18);
await page.waitForTimeout(900);
await drift(760, 430, 40);
await page.waitForTimeout(700);
mark("home");

await click(page.getByRole("button", { name: /Open Ama/ }));
await page.getByRole("heading", { name: /Buyer disputes the tomato crate price/ }).waitFor();
mark("ticket");
await drift(1180, 430, 42);
await page.waitForTimeout(900);
await drift(980, 620, 36);
await page.waitForTimeout(1100);

await click(page.getByRole("button", { name: /Ask Kwame/ }));
mark("resolve");
await page.getByText("Searching memory").waitFor({ timeout: 8000 }).catch(() => {});
await drift(1040, 560, 28);
await page.getByText("No saved fix matched this dispute.").waitFor({ timeout: 180000 });
await page.getByText("Written by Local model").waitFor({ timeout: 8000 });
mark("first");
await drift(860, 700, 40);
await page.waitForTimeout(2200);
await drift(980, 640, 42);
await page.waitForTimeout(2200);
await drift(760, 860, 40);
await page.waitForTimeout(2400);
await drift(700, 780, 36);
await page.waitForTimeout(2200);
await drift(820, 900, 32);
await page.waitForTimeout(1800);

await click(page.getByRole("button", { name: "Approve and remember this fix" }));
await page.getByText("Approved fix saved. The next desk can reuse it.").first().waitFor({ timeout: 20000 });
mark("approved");
await drift(900, 640, 32);
await page.waitForTimeout(1400);
await drift(820, 780, 28);
await page.waitForTimeout(900);

await click(page.getByRole("button", { name: "Hand a matching ticket to Abena" }));
await page.getByRole("heading", { name: /Same tomato crate price fight/ }).waitFor();
mark("night");
await drift(1160, 450, 40);
await page.waitForTimeout(900);
await drift(940, 640, 32);
await page.waitForTimeout(900);

await click(page.getByRole("button", { name: /Ask Abena/ }));
mark("reuse-click");
await page.getByText("Searching memory").waitFor({ timeout: 8000 }).catch(() => {});
await drift(1020, 540, 26);
await page.getByText("This desk did not solve the ticket from scratch.").waitFor({ timeout: 180000 });
await page.getByText("Written by Local model").waitFor({ timeout: 8000 });
mark("reuse");
await drift(840, 680, 38);
await page.waitForTimeout(1800);
await drift(980, 620, 40);
await page.waitForTimeout(1800);
await drift(760, 820, 36);
await page.waitForTimeout(1800);
await drift(880, 740, 32);
await page.waitForTimeout(1400);

await click(page.getByRole("button", { name: "Memory", exact: true }));
await page.getByText("SM-001 · Ama Mensah").waitFor();
mark("memory");
await drift(900, 480, 36);
await page.waitForTimeout(1200);
await drift(780, 620, 30);
await page.waitForTimeout(1400);
mark("end");

await context.close();
await browser.close();

const recorded = fs.readdirSync(videoDir).find((name) => name.endsWith(".webm"));
if (!recorded) throw new Error("No app recording");
fs.copyFileSync(path.join(videoDir, recorded), path.join(outDir, "app.webm"));
fs.writeFileSync(path.join(outDir, "app-timeline.json"), JSON.stringify({ marks }, null, 2));
console.log(JSON.stringify({ marks }, null, 2));
