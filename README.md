# Stall Memory

**Live Demo (Meko Cloud Live):** https://stall-memory-pastorrufus5858-5739s-projects.vercel.app/  
**Demo Video:** [Watch the demo](https://youtu.be/NqMh3BPovOQ)  
**Hackathon:** [ContextCon: Remember Everything](https://www.hackerearth.com/community/challenges/hackathon/contextcon-remember-everything/) (Meko / YugabyteDB)

> **Live Meko Cloud Integration:** The hosted Vercel deployment is connected live to **Meko Cloud** (`mcp.mekodata.ai/mcp`, datapack `stall-memory`). Every ticket search, human-approved fix promotion, cross-desk recall, and knowledge-base lookup runs against Meko Cloud over MCP (`context_search`, `memory_add`, `memory_promote`, `memory_get_all`, `conversation_create`, `conversation_add_message`, `knowledgebase_upload_document`, `datapack_describe`). On the hosted app, seller replies are written live by **Groq** (`openai/gpt-oss-120b` with `openai/gpt-oss-20b` fallback via the OpenAI-compatible API, with identical-request caching and a clearly labeled deterministic fallback if rate-limited). Running locally uses Ollama or the local Transformers.js model.


Stall Memory is a support desk for Ghanaian market sellers. One desk settles a customer dispute and saves the approved fix in Meko. The next desk searches that memory before solving a matching ticket again.

The sample queue covers price fights, short weight, spoilage, MoMo mismatches, and late delivery. A seller can also enter a new dispute on the desk. Every sample seller, stall, ticket, and policy note is **sample data**.

## What it shows

- The desk searches Meko before solving a price, weight, spoilage, payment, or delivery dispute.
- The result shows the answer without saved memory beside the answer with saved memory.
- A person approves the fix. Only then is it saved and promoted to collective memory.
- Abena’s Night Desk opens a matching ticket and reuses the saved fix.
- The Proof page compares first-time and repeat resolution.

## Free local setup

You need Node.js 20 or newer. Meko’s local install is free and does not need an account.

Install Meko (local open-source engine or free Meko Cloud account at [cloud.mekodata.ai](https://cloud.mekodata.ai)) following the official [Meko Documentation](https://docs.mekodata.ai/).

If the installer cannot create a login service, finish with:

```sh
meko install --no-service
meko start
```

Wait until `meko status` shows the context engine ready.

Then, in this repository:

```sh
npm install
npm run build
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173).

For development with live reload:

```sh
npm run dev
```

The UI is then at [http://127.0.0.1:5173](http://127.0.0.1:5173).

## Memory and reply modes

The header always says which mode is active.

| Mode | When it is used | What the header says |
| --- | --- | --- |
| Meko | Local Meko is running, or `MEKO_API_KEY` is set for Meko Cloud | `Meko Cloud connected` / `Meko connected` (`Meko live` pill) |
| Demo memory | Meko is not reachable | `Demo memory — Meko is not connected` |
| Local or hosted model | Ollama has a model, `LLM_API_KEY` is set, or the free local Transformers.js model can load | The model name |
| Demo reasoning | No model answered, or the local draft failed the stall-decision check | `Demo reasoning — no model key`, or a label that the model draft was not used |

The default local model is `onnx-community/Qwen2.5-1.5B-Instruct`. It runs on this machine through Transformers.js, downloads on the first ticket into `data/models`, and needs no account. A smaller `Qwen2.5-0.5B-Instruct` cache can be selected with `LOCAL_MODEL`. An in-browser copy of the same model would download the weights again, so the desk keeps the model on the server. A seller reply uses the model only when the draft keeps the seller name and the stall decision. Otherwise the labeled fallback writes the reply and the unused draft stays visible. Set `LOCAL_MODEL=off` to skip the download.

Demo memory and demo reasoning are labeled fallbacks. They are not Meko and they are not a language model.

To use Meko Cloud later, set `MEKO_MCP_URL=https://mcp.mekodata.ai/mcp`, `MEKO_API_KEY`, and `MEKO_DATAPACK_ID`. To use a free hosted model, set `LLM_API_KEY` and, if needed, `LLM_BASE_URL` and `LLM_MODEL`. See `.env.example`.

## Test

Start Meko, then:

```sh
npm test
```

The test resets the sample desk, resolves a tomato price ticket and an onion short-weight ticket, approves each fix, and checks that the night desk reuses them. It also enters a custom short-weight dispute and checks that the saved fix is reused.

## Demo path

1. Choose **Start from an empty memory**.
2. Open Ama’s sample ticket, or choose **Enter a dispute** and add the seller, stall, and what happened.
3. Ask Kwame’s Desk to resolve it. Compare the answer without saved memory and with saved memory.
4. Approve and remember the fix.
5. Hand the matching ticket to Abena’s Night Desk.
6. Confirm the night desk shows **Memory reused**.

## Project notes

- Theme: Agentic support, ContextCon: Remember Everything.
- Context layer: Meko datapack `stall-memory`.
- License: MIT.
- Hackathon checklist: [HACKATHON.md](HACKATHON.md).
- Presentation: [docs/presentation.html](docs/presentation.html).
- Submission write-up: [docs/submission.md](docs/submission.md).
- Narration script: [docs/narration.md](docs/narration.md).

## Created by

**Rufus Worlanyo** is a software developer. He designed and built Stall Memory solo, from product design and interface to backend, API integration and deployment.
