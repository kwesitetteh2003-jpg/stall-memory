import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const scope = (config.datapackName || "stall-memory").replace(/[^a-zA-Z0-9_-]/g, "");
const file = path.join(config.root, "data/runtime", `${scope}-desk-state.json`);

const blank = () => ({
  tickets: {},
  runs: [],
  proof: null,
  customTickets: [],
});

export function readState() {
  if (!fs.existsSync(file)) return blank();
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function writeState(state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
}

export function resetState() {
  writeState(blank());
}
