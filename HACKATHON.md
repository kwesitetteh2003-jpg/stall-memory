# Hackathon checklist

Event: [ContextCon: Remember Everything](https://www.hackerearth.com/community/challenges/hackathon/contextcon-remember-everything/)

Theme chosen: **Agentic support**

Official deadline on the event page: 17 January 2027, 11:59 PM Pacific Time, which is 18 January 2027, 07:59 UTC. A discussion on the same page also mentions 11:00 PM Asia/Kolkata. Confirm the deadline on the event page before submitting.

This project was built without registering, submitting, creating accounts, or publishing the repository.

## Required for every entry

| Requirement | Status | Notes |
| --- | --- | --- |
| Use Meko as the context layer | Complete | Local Meko datapack `stall-memory`. Cloud credentials are supported if added later. |
| Address one official theme | Complete | Agentic support. |
| Working demo | Complete | `npm start` serves the app at `http://127.0.0.1:4173`. |
| Demo video under 5 minutes | Draft complete | A local clean recording of the working desk flow is saved with this run, along with the earlier edited demos. None have been uploaded. The hackathon asks for a video URL. |
| Presentation | Draft complete | [docs/presentation.html](docs/presentation.html) |
| Public or open-source repository with setup instructions | Partial | MIT license and README are in the repo. The repository is still private, as requested. |
| Live demo link | Remaining | No public deployment was created. |
| Register and submit on HackerEarth | Remaining | Not done, as requested. |

## Agentic support brief

| Requirement | Status | Notes |
| --- | --- | --- |
| Support agent system connected to Meko | Complete | Kwame’s Desk and Abena’s Night Desk share one datapack. |
| Search before solving | Complete | Every resolution starts with `context_search`. |
| Save resolved outcomes as shared memory | Complete | Approval calls `memory_add` and `memory_promote`. |
| Knowledge base of policies | Complete | Five sample policy notes are uploaded to Meko. |
| Conversations stored | Complete | Each resolution saves the ticket turn. |
| 30 or more synthetic tickets, including repeats | Complete | 36 sample tickets, 23 marked as repeats. |
| First-time vs repeat comparison | Complete | Proof run on 26 Dec 2026: first-time average 4 steps, 274 ms, and 447 estimated tokens; repeat average 3 steps, 278 ms, and 263 estimated tokens; 5 of 5 repeat tickets reused a saved fix. Time stayed about the same because local search dominates this small run. |
| Demo of one agent reusing a fix another agent learned | Complete | Night desk reuses the day desk’s approved fix for a matching dispute, including short weight and a newly entered ticket. |
| Human approval before a fix is saved | Complete | The desk can resolve without saving, or approve and remember. |
| Token counts | Partial | Counts are estimated when the reply writer does not report usage. A free local Qwen2.5-1.5B model drafts each reply. When that draft changes the stall decision, the seller reply uses the labeled fallback and the unused draft stays visible. |

## Judging criteria

| Criterion | Weight | Status |
| --- | --- | --- |
| Use of Meko | 30% | Memory, knowledge, conversations, promotion, and datapack metrics are wired. Self-learning tools were not required for this theme and are not used. |
| Impact and usefulness | 25% | Built around several market-seller disputes, including custom intake. The sellers and rules are sample data, not a live market deployment. |
| Technical execution | 20% | The local flow works with Meko. A hosted model is optional. |
| Innovation | 15% | Shared stall memory across day and night desks, with approval before a fix becomes collective memory. |
| Presentation | 10% | Presentation draft and local demo recording are ready. Public links are still needed for submission. |

## Still needed from the entrant

1. Confirm eligibility and register on HackerEarth if entering.
2. Make the repository public, or publish it, before submission. The hackathon asks for a public or open-source repository.
3. Upload the demo video and add its URL.
4. Upload the presentation.
5. Add a live demo link, or confirm with the organizers whether a recording is enough.
6. Optionally add Ollama or a free model key if a stronger reply writer is wanted. The built-in local model is real, and any unused draft is labeled.
7. Submit before the confirmed deadline.
