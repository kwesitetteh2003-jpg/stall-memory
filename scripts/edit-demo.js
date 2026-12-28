import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = path.join("/tmp", "stall-memory-demo-out");
const work = "/tmp/stall-memory-edit";
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const timeline = JSON.parse(fs.readFileSync("/tmp/stall-memory-timeline.json", "utf8"));
const mark = Object.fromEntries(timeline.marks.map((item) => [item.name, item.t]));
const raw = "/tmp/stall-memory-raw.webm";
const font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const piper = "/tmp/piper/piper/piper";
const voice = "/home/ubuntu/piper-voices/en_US-lessac-medium.onnx";
const frameW = 1280;
const frameH = 900;

function run(command, args) {
  execFileSync(command, args, { stdio: "inherit" });
}

function duration(file) {
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { encoding: "utf8" });
  return Number(out.trim());
}

const lines = [
  { at: "home", text: "Ama Mensah sells tomatoes on Makola row, stall 14. She posted 220 cedis a crate. After delivery to Osu, the buyer says the price was 180." },
  { at: "open", text: "Stall Memory opens her sample ticket. Kwame's day desk searches memory before solving it." },
  { at: "first", text: "No saved fix matched, so this is the first resolution. The local model wrote the seller reply. Nothing is saved until someone approves it." },
  { at: "approve", text: "Kwame approves the fix. Only then does Stall Memory save it in Meko." },
  { at: "handoff", text: "A matching ticket goes to Abena's night desk. Adwoa Boateng has the same crate price fight." },
  { at: "reuse", text: "The night desk finds the saved fix from Ama's ticket and reuses it. It does not start over." },
  { at: "memory", text: "One desk learns. The next desk remembers." },
];

const captions = [
  { from: "home", to: "open", text: "1   Ama posted 220 cedis. The buyer says 180." },
  { from: "open", to: "resolve", text: "2   Stall Memory opens her sample ticket." },
  { from: "resolve", to: "first", text: "3   The day desk searches memory first." },
  { from: "first", to: "approve", text: "4   First resolution. Approve before it is saved." },
  { from: "approve", to: "handoff", text: "5   Approved. Meko remembers the fix." },
  { from: "handoff", to: "reuse-click", text: "6   A matching ticket reaches the night desk." },
  { from: "reuse-click", to: "reuse", text: "7   The night desk searches saved memory." },
  { from: "reuse", to: "memory", text: "8   Memory reused from SM-001." },
  { from: "memory", to: "end", text: "9   The approved fix is shared memory." },
];

const start = mark.home;
function editedAt(name) {
  return Math.max(0, mark[name] - start);
}

function clip(name, from, to, zoom) {
  const file = path.join(work, `${name}.mp4`);
  const picture = zoom
    ? "fps=30,scale=1312:820,crop=1280:800:16:0,format=yuv420p"
    : "fps=30,scale=1280:800,format=yuv420p";
  run("ffmpeg", [
    "-y", "-ss", from.toFixed(2), "-to", to.toFixed(2), "-i", raw,
    "-vf", `${picture},pad=${frameW}:${frameH}:0:0:color=0x10241d`,
    "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
    file,
  ]);
  return file;
}

const search1End = Math.min(mark.resolve + 5.2, mark.first);
const search2End = Math.min(mark["reuse-click"] + 5.0, mark.reuse);
const cut1 = Math.max(0, mark.first - search1End);
const cut2 = Math.max(0, mark.reuse - search2End);
function editedAtCut(name) {
  let t = editedAt(name);
  if (mark[name] >= mark.first) t -= cut1;
  if (mark[name] >= mark.reuse) t -= cut2;
  return Math.max(0, t);
}

const firstZoom = Math.min(mark.first + 3.4, mark.approve);
const approveZoom = Math.min(mark.approve + 2.6, mark.handoff);
const reuseZoom = Math.min(mark.reuse + 3.4, mark.memory);
const pieces = [
  clip("home", mark.home, mark.open, false),
  clip("open", mark.open, mark.resolve, false),
  clip("search1", mark.resolve, search1End, false),
  clip("first", mark.first, firstZoom, false),
  clip("first-zoom", firstZoom, mark.approve, true),
  clip("approve", mark.approve, approveZoom, false),
  clip("approve-zoom", approveZoom, mark.handoff, true),
  clip("handoff", mark.handoff, mark["reuse-click"], false),
  clip("search2", mark["reuse-click"], search2End, false),
  clip("reuse", mark.reuse, reuseZoom, false),
  clip("reuse-zoom", reuseZoom, mark.memory, true),
  clip("memory", mark.memory, mark.end, false),
];
const bodyList = path.join(work, "body.txt");
fs.writeFileSync(bodyList, pieces.map((file) => `file '${file}'`).join("\n"));
const body = path.join(work, "body.mp4");
run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", bodyList, "-c", "copy", body]);

const captionFilters = captions.map((caption) => {
  const from = editedAtCut(caption.from).toFixed(2);
  const to = editedAtCut(caption.to).toFixed(2);
  const text = caption.text.replaceAll(":", "\\:").replaceAll("'", "\\'");
  return `drawtext=fontfile=${font}:text='${text}':fontsize=34:fontcolor=0xf6efe4:x=(w-text_w)/2:y=h-58:enable='between(t,${from},${to})'`;
}).join(",");

const captioned = path.join(work, "captioned.mp4");
run("ffmpeg", [
  "-y", "-i", body,
  "-vf", captionFilters,
  "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-an",
  captioned,
]);

const title = path.join(work, "title.mp4");
run("ffmpeg", [
  "-y", "-f", "lavfi", "-i", `color=c=0x10241d:s=${frameW}x${frameH}:d=8`,
  "-vf",
  [
    `drawtext=fontfile=${font}:text='Stall Memory':fontsize=72:fontcolor=0xf6efe4:x=(w-text_w)/2:y=320`,
    `drawtext=fontfile=${font}:text='One desk learns. The next desk remembers.':fontsize=32:fontcolor=0xe2b15a:x=(w-text_w)/2:y=420`,
    `drawtext=fontfile=${font}:text='Sample data    Meko shared memory    ContextCon':fontsize=24:fontcolor=0xd9c7a4:x=(w-text_w)/2:y=490`,
  ].join(","),
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
  title,
]);

const cleanList = path.join(work, "clean.txt");
fs.writeFileSync(cleanList, `file '${captioned}'\nfile '${title}'\n`);
const clean = path.join(outDir, "stall_memory_demo_clean_no_narration_v13.mp4");
run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", cleanList, "-c", "copy", clean]);

const narratedParts = [];
for (const [index, line] of lines.entries()) {
  const wav = path.join(work, `line-${index}.wav`);
  execFileSync(piper, ["--model", voice, "--output_file", wav], { input: line.text });
  narratedParts.push({ ...line, wav, seconds: duration(wav) });
}

const bodySeconds = duration(captioned);
const titleSeconds = duration(title);
const total = bodySeconds + titleSeconds;
const audioInputs = [];
const filters = [];
narratedParts.forEach((part, index) => {
  audioInputs.push("-i", part.wav);
  const delay = Math.max(0, Math.round((editedAtCut(part.at) + 0.2) * 1000));
  filters.push(`[${index + 1}:a]volume=0.78,adelay=${delay}|${delay},apad=whole_dur=${total.toFixed(2)}[a${index}]`);
});
const mixInputs = narratedParts.map((_, index) => `[a${index}]`).join("");
filters.push(`${mixInputs}amix=inputs=${narratedParts.length}:normalize=0,alimiter=limit=0.89[aout]`);

const picture = path.join(work, "picture.mp4");
run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", cleanList, "-c", "copy", picture]);

const narrated = path.join(outDir, "stall_memory_demo_narrated_v13.mp4");
run("ffmpeg", [
  "-y", "-i", picture, ...audioInputs,
  "-filter_complex", filters.join(";"),
  "-map", "0:v", "-map", "[aout]",
  "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
  "-t", total.toFixed(2),
  narrated,
]);

const report = {
  clean,
  narrated,
  cleanSeconds: duration(clean),
  narratedSeconds: duration(narrated),
  openAt: editedAtCut("open"),
  cuts: { cut1, cut2 },
  lines: narratedParts.map((part) => ({ at: part.at, seconds: part.seconds, text: part.text })),
};
fs.writeFileSync(path.join(work, "report.json"), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(outDir, "stall_memory_narration_script_v13.md"), [
  "# Stall Memory narration script",
  "",
  "The hackathon asks for a demo video under 5 minutes and does not forbid narration.",
  "A narrated cut and a clean cut without narration are saved with this run.",
  "",
  ...lines.map((line, index) => `${index + 1}. ${line.text}`),
  "",
  "Sample data only. A local model draft is used only when it keeps the stall decision. Otherwise the seller reply is the labeled fallback.",
  "",
].join("\n"));
console.log(JSON.stringify(report, null, 2));
