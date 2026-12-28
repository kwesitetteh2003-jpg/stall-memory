import { spawn } from "node:child_process";

const kids = [
  spawn("node", ["server/index.js"], { stdio: "inherit", env: { ...process.env, STALL_DEV: "1" } }),
  spawn("npx", ["vite", "--host", "127.0.0.1", "--port", "5173"], { stdio: "inherit" }),
];

function shutdown() {
  for (const kid of kids) kid.kill("SIGTERM");
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
for (const kid of kids) {
  kid.on("exit", (code) => {
    if (code) process.exit(code);
  });
}
