# Stall Memory — submission draft

This is a draft write-up for ContextCon: Remember Everything. It has not been submitted.

## One line

Stall Memory is a support desk for Ghanaian market sellers. One agent settles a dispute and, after a person approves it, saves the fix in Meko. The next agent reuses that fix instead of starting over.

## Theme

Agentic support. Every project in this hackathon uses Meko as the context layer.

## The problem

Market sellers hear the same customer fights again and again: a buyer disputes the posted price after delivery, bags arrive short of the scale slip, produce spoils on the road, a MoMo payment does not match, or a rider is late. A desk can settle one ticket. If that fix stays in a single conversation, the night desk works it out again, and the seller hears a different answer.

## What the demo shows

1. Start from an empty memory.
2. Open a sample ticket, or enter a new dispute with the seller, stall, and what happened.
3. The desk searches Meko before solving.
4. The result shows the answer without saved memory beside the answer with saved memory.
5. A person approves the fix. Only then does Meko store it and promote it to collective memory.
6. Abena’s Night Desk opens a matching ticket and reuses the saved fix in fewer steps.

The sample queue includes tomato price disputes, onion short weight, plantain spoilage, MoMo mismatches, and late delivery. Every sample seller, stall, ticket, and policy note is labeled sample data.

## Meko

- `context_search` before every ticket, across memory, knowledge, and earlier conversations.
- Policy notes in the knowledge base.
- Ticket conversations stored with `conversation_add_message`.
- `memory_add` and `memory_promote` only after human approval.
- Datapack metrics on the Proof page.

## Proof

The Proof page runs five first-time sample tickets on Kwame’s Desk, saves each approved fix, then runs five matching tickets on Abena’s Night Desk. It reports steps, time, and tokens. Repeat tickets should reuse a saved fix and take fewer steps. Token counts are estimated when the reply writer does not report usage.

## Honest limits

- The sellers and market rules are sample data, not a live market deployment.
- If Meko is not running, the header says demo memory. That fallback is not Meko.
- A free local Qwen2.5-1.5B model can draft the seller reply. If the draft changes the stall decision, the labeled fallback writes the reply and the unused draft stays visible.
- The repository is still private, there is no public live demo, and nothing has been registered or submitted.
- A local clean recording of the working desk flow was saved for review. It has not been uploaded, and the hackathon still asks for a video URL.

## Still needed before submission

1. Confirm eligibility and register on HackerEarth if entering.
2. Make the repository public, or publish it.
3. Upload the demo video and add its URL.
4. Upload the presentation.
5. Add a live demo link, or confirm with the organizers whether a recording is enough.
6. Submit before the confirmed deadline on the event page.
