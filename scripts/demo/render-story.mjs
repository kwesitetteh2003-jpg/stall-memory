import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = "/tmp/stall-demo";
const fps = 30;
const scenes = [
  ["dispute", 22],
  ["save", 10],
  ["transfer", 8],
  ["close", 8],
];

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(new URL("./story.html", import.meta.url).href);
await page.evaluate(() => window.fontsReady);

const previewOnly = process.argv.includes("--preview");

for (const [scene, seconds] of scenes) {
  const frameDir = path.join(outDir, `frames-${scene}`);
  fs.rmSync(frameDir, { recursive: true, force: true });
  fs.mkdirSync(frameDir, { recursive: true });
  const frames = previewOnly ? 1 : Math.round(seconds * fps);
  const times = previewOnly
    ? [scene === "dispute" ? 4 : scene === "save" ? 4 : scene === "transfer" ? 4.5 : 3]
    : Array.from({ length: frames }, (_, i) => i / fps);

  for (let i = 0; i < times.length; i++) {
    const data = await page.evaluate(([name, time]) => {
      window.renderScene(name, time);
      return document.getElementById("stage").toDataURL("image/jpeg", 0.9);
    }, [scene, times[i]]);
    const file = previewOnly
      ? path.join(outDir, `preview-${scene}.jpg`)
      : path.join(frameDir, `f${String(i).padStart(4, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(data.split(",")[1], "base64"));
  }

  if (!previewOnly) {
    const mp4 = path.join(outDir, `${scene}.mp4`);
    execFileSync("ffmpeg", [
      "-y", "-framerate", String(fps), "-i", path.join(frameDir, "f%04d.jpg"),
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium", mp4,
    ], { stdio: "inherit" });
    console.log(scene, seconds);
  } else {
    console.log("preview", scene);
  }
}

await browser.close();
