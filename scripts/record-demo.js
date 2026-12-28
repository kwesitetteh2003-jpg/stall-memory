import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const outDir = path.join("/tmp", "stall-memory-demo-out");
const videoDir = "/tmp/stall-memory-video";
const timelinePath = "/tmp/stall-memory-timeline.json";
fs.rmSync(videoDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(videoDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } },
});
const page = await context.newPage();
const started = Date.now();
const marks = [];

function mark(name) {
  marks.push({ name, t: (Date.now() - started) / 1000 });
}

async function hold(ms) {
  await page.waitForTimeout(ms);
}

async function shot(name) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, name), fullPage: false });
}

await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Start from an empty memory" }).click();
await page.getByText("Memory is empty again").waitFor({ timeout: 30000 });
await hold(900);
mark("home");
await shot("stall_memory_home_ama_problem_v12.png");
await hold(9000);

mark("open");
await page.getByRole("button", { name: /Open Ama/ }).click();
await page.getByRole("heading", { name: /Buyer disputes the tomato crate price/ }).waitFor();
await shot("stall_memory_desk_ama_ticket_v12.png");
await hold(7000);

mark("resolve");
await page.getByRole("button", { name: /Ask Kwame/ }).click();
await page.getByText("No saved fix matched this dispute.").waitFor({ timeout: 180000 });
await page.getByText("Written by Local model").waitFor({ timeout: 8000 });
await hold(700);
mark("first");
await shot("stall_memory_first_resolution_v12.png");
await hold(12000);

mark("approve");
await page.getByRole("button", { name: "Approve and remember this fix" }).click();
await page.getByText("The fix is saved for the next desk.").waitFor({ timeout: 20000 });
await page.getByRole("button", { name: "Hand a matching ticket to Abena" }).waitFor();
await hold(700);
await shot("stall_memory_fix_approved_v12.png");
await hold(8500);

mark("handoff");
await page.getByRole("button", { name: "Hand a matching ticket to Abena" }).click();
await page.getByRole("heading", { name: /Same tomato crate price fight/ }).waitFor();
await shot("stall_memory_night_desk_ticket_v12.png");
await hold(7000);

mark("reuse-click");
await page.getByRole("button", { name: /Ask Abena/ }).click();
await page.getByText("This desk did not solve the ticket from scratch.").waitFor({ timeout: 180000 });
await page.getByText("Written by Local model").waitFor({ timeout: 8000 });
await hold(700);
mark("reuse");
await shot("stall_memory_night_desk_reuse_v12.png");
await hold(12000);

mark("memory");
await page.getByRole("button", { name: "Memory", exact: true }).click();
await page.getByText("SM-001 · Ama Mensah").waitFor();
await hold(700);
await shot("stall_memory_memory_wall_v12.png");
await hold(6500);

mark("end");
await context.close();
await browser.close();

const recorded = fs.readdirSync(videoDir).find((name) => name.endsWith(".webm"));
if (!recorded) throw new Error("Playwright did not write a video");
fs.copyFileSync(path.join(videoDir, recorded), "/tmp/stall-memory-raw.webm");
fs.writeFileSync(timelinePath, JSON.stringify({ marks, rawPath: "/tmp/stall-memory-raw.webm" }, null, 2));
console.log(JSON.stringify({ marks }, null, 2));
