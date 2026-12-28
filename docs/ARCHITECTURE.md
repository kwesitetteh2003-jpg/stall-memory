# Architecture

Stall Memory is a small web app with two desks and one shared Meko datapack.

## Flow

1. The desk opens a sample ticket.
2. The server creates a Meko conversation for that desk.
3. The desk calls `context_search` across memory, knowledge, and past conversations.
4. If an approved fix for the same issue family is found, the desk reuses it.
5. If not, the desk reads the policy notes and writes a fresh resolution.
6. The conversation turn is saved with `conversation_add_message`.
7. A person approves the fix. The server calls `memory_add`, then `memory_promote`.
8. The next desk searches the same datapack and finds the promoted fix.

## Meko tools used

- `datapack_create`, `datapack_delete`
- `conversation_create`, `conversation_add_message`
- `context_search`
- `knowledgebase_upload_file` locally, or `knowledgebase_upload_document` on Meko Cloud
- `memory_add`, `memory_promote`, `memory_get_all`
- `datapack_metrics`

## Fallback

If Meko cannot be reached, the app switches to a local demo store and says so in the header. Reply writing tries Ollama, then a hosted key, then the free local Transformers.js model `Qwen2.5-1.5B-Instruct`. A model draft is used only when it keeps the seller name and the stall decision. Otherwise the labeled demo reasoning path writes the reply, and the unused draft is shown as unused. Neither fallback is presented as Meko or as a model.
