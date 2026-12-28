import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const work = "/tmp/stall-demo";
const outDir = path.join(work, "out");
const timeline = JSON.parse(fs.readFileSync(path.join(work, "app-timeline.json"), "utf8"));
const mark = Object.fromEntries(timeline.marks.map((item) => [item.name, item.t]));
const font = path.join(path.dirname(fileURLToPath(import.meta.url)), "fonts/Outfit.ttf");
const fade = 0.38;

function run(args) {
  execFileSync("ffmpeg", args, { stdio: "inherit" });
}

function duration(file) {
  return Number(execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file,
  ], { encoding: "utf8" }).trim());
}

function clip(name, input, start, length, camera, caption) {
  const file = path.join(work, `clip-${name}.mp4`);
  const source = duration(input);
  const safeStart = Math.max(0, Math.min(start, Math.max(0, source - 0.9)));
  const safeLength = Math.min(length, Math.max(0.9, source - safeStart));
  if (safeLength + 0.05 < length) {
    console.warn(`short source for ${name}: wanted ${length.toFixed(2)} got ${safeLength.toFixed(2)}`);
  }
  const filters = [];
  if (camera) {
    filters.push("scale=1968:1107");
    filters.push("crop=1920:1004:x='(in_w-1920)/2+6*sin(2*PI*t/8)':y='2+2*sin(2*PI*t/9)'");
    filters.push("pad=1920:1080:0:0:0x10241d");
  } else {
    filters.push("scale=1920:1080");
  }
  filters.push("fps=30", "setsar=1", "format=yuv420p");
  if (caption) {
    const safe = caption.replace(/'/g, "\u2019");
    filters.push(`drawtext=fontfile=${font}:text='${safe}':fontsize=32:fontcolor=0xf6efe4:x=(w-text_w)/2:y=h-48`);
  }
  run([
    "-y", "-ss", safeStart.toFixed(2), "-t", safeLength.toFixed(2), "-i", input,
    "-vf", filters.join(","),
    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-r", "30", file,
  ]);
  return file;
}

const app = path.join(work, "app.webm");
const appDur = duration(app);

// Narration beats from the Emma take. Picture cuts follow these times.
const beats = {
  disputeEnd: 21.76,
  openEnd: 25.70,
  searchEnd: 29.58,
  firstEnd: 44.45,
  approveEnd: 47.50,
  saveEnd: 56.34,
  nightEnd: 64.80,
  transferEnd: 71.70,
  reuseEnd: 75.82,
  closeEnd: 80.40,
};

const pieces = [
  clip("dispute", path.join(work, "dispute.mp4"), 0, beats.disputeEnd + fade, false),
  clip("open", app, Math.max(0.3, mark.ticket - 2.4), beats.openEnd - beats.disputeEnd + fade, true, "Stall Memory opens Ama\u2019s sample ticket."),
  clip("search", app, Math.max(0, mark.resolve - 0.25), beats.searchEnd - beats.openEnd + fade, true, "The desk searches shared memory first."),
  clip("first", app, Math.max(0, mark.first - 0.35), beats.firstEnd - beats.searchEnd + fade, true, "No saved fix. A person must approve."),
  clip("approve", app, Math.max(0, mark.approved - 1.8), beats.approveEnd - beats.firstEnd + fade, true, "Kwame approves the fix."),
  clip("save", path.join(work, "save.mp4"), 0, beats.saveEnd - beats.approveEnd + fade, false),
  clip("handoff", app, Math.max(0, mark.night - 1.1), beats.nightEnd - beats.saveEnd + fade, true, "Adwoa\u2019s matching ticket reaches the night desk."),
  clip("transfer", path.join(work, "transfer.mp4"), 0, beats.transferEnd - beats.nightEnd + fade, false),
  clip("reuse", app, Math.max(0, mark.reuse - 0.2), beats.reuseEnd - beats.transferEnd + fade, true, "The night desk reuses the saved fix."),
  clip("close", path.join(work, "close.mp4"), 0, beats.closeEnd - beats.reuseEnd, false),
];

let current = pieces[0];
for (let i = 1; i < pieces.length; i++) {
  const out = path.join(work, `xf-${String(i).padStart(2, "0")}.mp4`);
  const offset = Math.max(0.2, duration(current) - fade);
  run([
    "-y", "-i", current, "-i", pieces[i],
    "-filter_complex", `[0:v][1:v]xfade=transition=fade:duration=${fade}:offset=${offset.toFixed(2)},fps=30,format=yuv420p,setsar=1`,
    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out,
  ]);
  current = out;
}

const picture = path.join(work, "picture.mp4");
fs.copyFileSync(current, picture);

const voiceSeconds = duration(path.join(work, "narration.wav"));
const pictureSeconds = duration(picture);
const total = Math.min(90, Math.max(75, pictureSeconds, voiceSeconds + 1.05));

run([
  "-y", "-i", picture, "-i", path.join(work, "narration.wav"), "-i", path.join(work, "music.wav"),
  "-filter_complex",
  `[1:a]aresample=48000,aformat=channel_layouts=mono,adelay=80|80,volume=1.15,apad=whole_dur=${total.toFixed(2)}[voice];` +
  `[2:a]aresample=48000,volume=0.12,afade=t=in:st=0:d=1.1,afade=t=out:st=${(total - 2.0).toFixed(2)}:d=1.8,apad=whole_dur=${total.toFixed(2)}[bed];` +
  `[voice][bed]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.84:level=false[aout]`,
  "-map", "0:v", "-map", "[aout]",
  "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30",
  "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", total.toFixed(2), "-movflags", "+faststart",
  path.join(outDir, "stall_memory_demo_narrated_v15.mp4"),
]);

run([
  "-y", "-i", picture, "-i", path.join(work, "music.wav"),
  "-filter_complex", `[1:a]aresample=48000,volume=0.48,apad=whole_dur=${total.toFixed(2)},afade=t=out:st=${(total - 1.8).toFixed(2)}:d=1.6,alimiter=limit=0.84:level=false[aout]`,
  "-map", "0:v", "-map", "[aout]",
  "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-t", total.toFixed(2), "-movflags", "+faststart",
  path.join(outDir, "stall_memory_demo_clean_no_narration_v15.mp4"),
]);

const report = { pictureSeconds, voiceSeconds, total, appDur, marks: timeline.marks };
fs.writeFileSync(path.join(work, "compose-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
