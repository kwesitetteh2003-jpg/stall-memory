# Stall Memory — ContextCon Submission Write-up

## Links

- **Live Demo (Preview Mode):** https://stall-memory-pastorrufus5858-5739s-projects.vercel.app/
- **Public GitHub Repository (MIT):** https://github.com/kwesitetteh2003-jpg/stall-memory
- **Architecture Notes:** [docs/ARCHITECTURE.md](ARCHITECTURE.md)
- **HTML Presentation:** [docs/presentation.html](presentation.html)

## One-line summary

Stall Memory is an agentic support desk for Ghanaian market sellers powered by Meko shared memory datapacks: one desk settles a dispute and, after human approval, promotes the fix so every later shift reuses it automatically.

## Theme

Agentic Support — ContextCon: Remember Everything (Meko / YugabyteDB).

## The problem

Market seller support teams repeatedly handle the same operational disputes: a buyer disputes the posted crate price after delivery, onion bags arrive short of the scale slip, produce spoils in transit, Mobile Money payments do not match, or a rider arrives late. A single desk can settle one ticket, but if that resolution stays trapped in a single chat thread, the next shift starts from zero and risks giving sellers inconsistent answers.

## Solution & walkthrough

1. Start from an empty memory on **Kwame's Desk** (day shift).
2. Open a sample ticket (`SM-001`, Ama Mensah at Makola tomato row, Stall 14: buyer disputes a GHS 220 posted crate price claiming GHS 180 over a late rider) or log a new custom dispute.
3. The desk calls Meko `context_search` across memory, policy notes, and past conversations before solving, and displays the answer without saved memory beside the answer with saved memory.
4. A person approves the fix (uphold the posted crate price with slip/chalkboard proof; credit late delivery separately). Only on approval does Stall Memory call `memory_add` and `memory_promote` into collective memory.
5. **Abena's Night Desk** opens a matching repeat ticket (`SM-002`, Adwoa Boateng at Stall 22) and reuses `SM-001` automatically in 3 steps instead of 4, keeping both shifts consistent.

The sample queue includes 36 labeled `SAMPLE DATA` tickets across 6 dispute families (price after delivery, short weight, spoilage on arrival, MoMo underpayment, MoMo paid twice, and late delivery only).

## Approach & Meko integration

Stall Memory integrates Meko as its shared context layer (`server/meko.js`):

- `datapack_create`, `datapack_delete` for datapack lifecycle and clean resets.
- `knowledgebase_upload_file` (local) / `knowledgebase_upload_document` (Meko Cloud) for stall policy notes.
- `conversation_create` and `conversation_add_message` to persist desk turns.
- `context_search` before every ticket across memory, knowledge, and earlier conversations.
- `memory_add`, `memory_promote`, and `memory_get_all` strictly behind a human approval gate so unverified drafts cannot poison shared policy.
- `datapack_metrics` surfaced on the Proof view.

## Implementation & safety guardrails

- **Stack:** React + Vite frontend, Node.js server (`npm start`) for local live-Meko runs, and Vercel serverless routes (`/api/bootstrap`, `/api/health`) for zero-setup online review.
- **Reply pipeline:** Tries local Ollama, then a configured `LLM_API_KEY`, then the free local Transformers.js model `Qwen2.5-1.5B-Instruct` cached in `data/models`.
- **Deterministic policy check:** Every model draft must preserve the seller name and approved stall decision. If a draft drifts, the labeled fallback writes the reply and keeps the unused model draft visible for inspection.

## Proof & automated verification

- The **Proof** tab runs 5 first-time tickets on Kwame's Desk, approves each fix, then runs 5 matching repeats on Abena's Night Desk, reporting steps (4 vs. 3), latency, token counts, and Meko datapack metrics.
- `npm test` (`tests/flow.test.js`) passes 3/3 automated tests covering empty reset, tomato price and onion short-weight reuse, and custom dispute reuse.

## Honest operating modes

- All sample sellers, stalls, tickets, and policy notes are labeled `SAMPLE DATA`.
- The hosted Vercel URL runs in clearly labeled **Demo preview / Demo memory** mode so judges can test the full workflow with zero setup. Running locally with Meko (`meko start` + `npm start`) or setting `MEKO_API_KEY` connects live Meko (`Meko connected`).
- Fallback modes (`Demo memory`, `Demo reasoning`) are always labeled in the UI and never disguised as Meko or an LLM.
