import { useEffect, useMemo, useRef, useState } from "react";

const NAV = [
  { id: "home", label: "Stall" },
  { id: "desk", label: "Desk" },
  { id: "new", label: "New dispute" },
  { id: "memory", label: "Memory" },
  { id: "proof", label: "Proof" },
  { id: "notes", label: "Notes" },
];

const FRESH_FLOW = [
  { id: "search", label: "Search memory" },
  { id: "resolve", label: "First resolution" },
  { id: "approve", label: "Approve the fix" },
  { id: "reuse", label: "Next desk reuses it" },
];

const REUSE_FLOW = [
  { id: "search", label: "Search memory" },
  { id: "resolve", label: "Saved fix found" },
  { id: "reuse", label: "Reuse saved fix" },
  { id: "approve", label: "Close the ticket" },
];

const GOODS = ["tomatoes", "rice", "maize", "onions", "yam", "plantain", "garden eggs", "pepper", "fish", "other"];

const EMPTY_FORM = {
  seller: "",
  stall: "",
  channel: "WhatsApp",
  issueFamily: "tomato-price-delivery",
  goods: "tomatoes",
  body: "",
  posted: "",
  claimed: "",
};

const FILTERS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "repeat", label: "Repeat" },
  { id: "entered", label: "Entered" },
];

async function api(path, options) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Request failed");
  return body;
}

function StatusPills({ context, reasoner }) {
  const isMeko = context?.memory === "meko";
  const detail = [context?.memoryLabel, reasoner?.label].filter(Boolean).join(" · ");
  return (
    <div className="pills">
      <span className={`pill ${isMeko ? "good" : "mode"}`} title={detail || "Checking context"}>
        <span className="dot" aria-hidden="true" />
        {isMeko ? "Meko live" : "Demo preview"}
      </span>
      <span className="pill sample">Sample data</span>
    </div>
  );
}

function NoteBody({ text }) {
  return (
    <div className="note-body">
      {String(text || "").split("\n").map((line, index) => {
        if (line.startsWith("# ")) {
          return <h3 key={index}>{line.slice(2).replace(/^SAMPLE DATA\s*[—-]\s*/i, "")}</h3>;
        }
        if (line.startsWith("## ")) return <h4 key={index}>{line.slice(3)}</h4>;
        if (line.startsWith("- ")) return <p key={index} className="note-item">{line.slice(2)}</p>;
        if (!line.trim()) return null;
        return <p key={index}>{line}</p>;
      })}
    </div>
  );
}

function parseMemory(text) {
  const field = (name) => {
    const match = String(text || "").match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
    return match ? match[1].trim() : "";
  };
  return {
    ticket: field("ticket"),
    seller: field("seller"),
    stall: field("stall"),
    family: field("family").replaceAll("-", " "),
    learnedBy: field("learned_by"),
    decision: field("decision"),
  };
}

function priceDispute(ticket) {
  const body = String(ticket?.body || "");
  const posted = body.match(/posted\s+(\d+)\s+cedis/i) || body.match(/(\d+)\s+cedis a crate/i);
  const claimed = body.match(/(?:says|quote was|quoted)\s+(\d+)/i);
  if (!posted || !claimed) return null;
  return { posted: posted[1], claimed: claimed[1] };
}

function familyLabel(family) {
  return String(family || "").replaceAll("-", " ");
}

function PriceDispute({ ticket }) {
  const prices = priceDispute(ticket);
  if (!prices) return null;
  return (
    <div className="ticket-prices" aria-label="Posted price and buyer claim">
      <div>
        <span>Posted</span>
        <strong>{prices.posted}</strong>
        <small>cedis</small>
      </div>
      <div className="claim">
        <span>Buyer says</span>
        <strong>{prices.claimed}</strong>
        <small>cedis</small>
      </div>
    </div>
  );
}

function TicketCard({ ticket, active, onOpen }) {
  return (
    <button className={`ticket ${active ? "active" : ""}`} onClick={() => onOpen(ticket.id)}>
      <div className="ticket-top">
        <span className="mono">{ticket.id}</span>
        <span className={`status ${ticket.status}`}>{ticket.status.replace("-", " ")}</span>
      </div>
      <strong>{ticket.seller}</strong>
      <p>{ticket.title}</p>
      <small>{ticket.stall}</small>
    </button>
  );
}

function flowState(run) {
  if (!run) return { search: "current", resolve: "todo", approve: "todo", reuse: "todo" };
  if (run.reused) {
    return {
      search: "done",
      resolve: "done",
      reuse: "done",
      approve: run.status === "awaiting-approval" ? "current" : "done",
    };
  }
  if (run.status === "remembered" || run.status === "resolved") {
    return { search: "done", resolve: "done", approve: "done", reuse: "current" };
  }
  return { search: "done", resolve: "done", approve: "current", reuse: "todo" };
}

function deskName(agents, id) {
  return agents?.find((agent) => agent.id === id)?.name || id || "the earlier desk";
}

function resultHeading(run) {
  if (run.status === "remembered") return "Approved and remembered";
  if (run.status === "resolved") return "Ticket closed";
  if (run.reused) return "Memory reused";
  return "Waiting for approval";
}

function pathCopy(run, agents) {
  if (run.reused && run.status !== "awaiting-approval") {
    return {
      kicker: "Memory reuse",
      title: "Closed with the saved fix.",
      body: `This desk did not start over. The approved fix from ${run.reusedFrom.ticket} stayed in place.`,
    };
  }
  if (run.reused) {
    return {
      kicker: "Memory reuse",
      title: "This desk did not solve the ticket from scratch.",
      body: `It reused the approved fix from ${run.reusedFrom.ticket}, saved earlier by ${deskName(agents, run.reusedFrom.learnedBy)}.`,
    };
  }
  if (run.status === "remembered") {
    return {
      kicker: "Approved and remembered",
      title: "The fix is saved for the next desk.",
      body: "A person approved it. Stall Memory stored it in Meko, and a matching ticket can reuse it.",
    };
  }
  if (run.status === "resolved") {
    return {
      kicker: "Resolved without saving",
      title: "This fix was not added to memory.",
      body: "The ticket is closed. The next desk will not find this decision.",
    };
  }
  return {
    kicker: "First resolution",
    title: "No saved fix matched this dispute.",
    body: "The desk searched memory, read the stall notes, and wrote a new decision. It is not saved until a person approves it.",
  };
}

function matchingTicket(tickets, ticket) {
  if (!ticket) return null;
  const key = ticket.reuseKey || ticket.issueFamily;
  const open = (item) => item.id !== ticket.id && item.status === "open";
  return tickets.find((item) => open(item) && item.repeatOf === ticket.id && item.issueFamily === ticket.issueFamily)
    || tickets.find((item) => open(item) && item.issueFamily === ticket.issueFamily)
    || tickets.find((item) => open(item) && item.repeatOf === ticket.id && (item.reuseKey || item.issueFamily) === key)
    || tickets.find((item) => open(item) && (item.reuseKey || item.issueFamily) === key)
    || null;
}

function FlowRail({ run, memoryReady, repeat }) {
  const waitingRepeat = !run && memoryReady && repeat;
  const state = waitingRepeat
    ? { search: "current", resolve: "todo", reuse: "todo", approve: "todo" }
    : flowState(run);
  const reusePath = Boolean(run?.reused || waitingRepeat);
  const steps = reusePath ? REUSE_FLOW : FRESH_FLOW;
  return (
    <ol className={`flow ${reusePath ? "reuse-path" : "fresh-path"}`} aria-label="Resolution path">
      {steps.map((step, index) => (
        <li key={step.id} className={state[step.id]}>
          <span>{state[step.id] === "done" ? "✓" : index + 1}</span>
          <strong>{step.label}</strong>
          <small>
            {state[step.id] === "done" && (reusePath && step.id === "resolve" ? "Already saved" : "Done")}
            {state[step.id] === "current" && "Now"}
            {state[step.id] === "todo" && "Next"}
          </small>
        </li>
      ))}
    </ol>
  );
}

function MemoryContrast({ run }) {
  if (!run?.withoutMemory) return null;
  return (
    <div className="contrast" aria-label="Response with and without saved memory">
      <article className={!run.reused ? "used" : ""}>
        <p className="sample-tag">Without saved memory</p>
        <strong>{run.withoutMemory.steps} steps</strong>
        <p>{run.withoutMemory.reply}</p>
        <small>The desk reads the stall notes and writes the decision again.</small>
      </article>
      <article className={run.reused ? "used" : ""}>
        <p className="sample-tag">With saved memory</p>
        {run.withMemory ? (
          <>
            <strong>{run.withMemory.steps} steps · from {run.withMemory.from}</strong>
            <p>{run.reply}</p>
            <small>The approved fix is already on file, so this desk does not start over.</small>
          </>
        ) : run.status === "remembered" ? (
          <>
            <strong>Saved for the next desk</strong>
            <p>This approved fix is now in memory. A matching ticket can reuse it in 3 steps.</p>
            <small>The next desk searches first, then reuses this decision instead of starting over.</small>
          </>
        ) : (
          <>
            <strong>Nothing saved yet</strong>
            <p>No approved fix matched this dispute. The answer on the left is the one waiting for approval.</p>
            <small>Approve it, and the next desk can take the shorter path.</small>
          </>
        )}
      </article>
    </div>
  );
}

function SearchProof({ run, agents }) {
  return (
    <>
      <ol className="steps">
        {run.steps.map((step) => (
          <li key={step.id}>
            <strong>{step.title}</strong>
            <span>{String(step.detail || "").replaceAll("kwame-desk", deskName(agents, "kwame-desk")).replaceAll("abena-night", deskName(agents, "abena-night"))}</span>
          </li>
        ))}
      </ol>
      {run.modelDraft && run.replySource !== "model" && (
        <details className="draft">
          <summary>Local model draft, not used</summary>
          <p>{run.modelDraft}</p>
          {run.modelNote && <p className="fine">{run.modelNote}</p>}
        </details>
      )}
      <div className="trace">
        <div>
          <h4>Saved fixes found</h4>
          {run.search.memory.length === 0 && run.search.knowledge.every((hit) => !hit.fromMemory) && (
            <p>No saved fix matched.</p>
          )}
          {run.search.memory.map((hit) => (
            <pre key={hit.id}>{hit.text}</pre>
          ))}
          {run.search.knowledge.filter((hit) => hit.fromMemory).map((hit) => (
            <pre key={`promoted-${hit.id}`}>{hit.text}</pre>
          ))}
        </div>
        <div>
          <h4>Policy notes</h4>
          {run.search.knowledge.filter((hit) => !hit.fromMemory).length === 0 && <p>No policy note matched.</p>}
          {run.search.knowledge.filter((hit) => !hit.fromMemory).map((hit) => (
            <pre key={hit.id}>{hit.text}</pre>
          ))}
        </div>
      </div>
      <p className="meta">
        {run.stepCount} steps · {run.ms} ms · {run.tokens} tokens ({run.tokenSource}) · {run.reasoner.label}
      </p>
    </>
  );
}

function ActionButtons({ run, busy, onApprove }) {
  if (!run || run.status !== "awaiting-approval") return null;
  if (run.reused) {
    return (
      <div className="approve">
        <button className="primary" onClick={() => onApprove(false)} disabled={Boolean(busy)}>
          Close this ticket with the reused fix
        </button>
      </div>
    );
  }
  return (
    <div className="approve">
      <button className="primary" onClick={() => onApprove(true)} disabled={Boolean(busy)}>
        Approve and remember this fix
      </button>
      <button className="ghost" onClick={() => onApprove(false)} disabled={Boolean(busy)}>
        Resolve without saving
      </button>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState("home");
  const [boot, setBoot] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [selectedId, setSelectedId] = useState("SM-001");
  const [agentId, setAgentId] = useState("kwame-desk");
  const [run, setRun] = useState(null);
  const [memories, setMemories] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hideDemoNote, setHideDemoNote] = useState(false);
  const [filter, setFilter] = useState("all");
  const [form, setForm] = useState(EMPTY_FORM);
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 860px)").matches);
  const stageRef = useRef(null);
  const workspaceRef = useRef(null);

  const selected = tickets.find((ticket) => ticket.id === selectedId) || tickets[0];
  const activeRun = run && selected && run.ticketId === selected.id ? run : null;
  const nextMatch = matchingTicket(tickets, selected);

  async function refresh() {
    const data = await api("/api/bootstrap");
    setBoot(data);
    setTickets(data.tickets);
    const memoryData = await api("/api/memories");
    setMemories(memoryData.memories);
    setMetrics(await api("/api/metrics"));
  }

  useEffect(() => {
    refresh().catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 860px)");
    const sync = () => setCompact(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    stageRef.current?.scrollTo({ top: 0 });
    workspaceRef.current?.scrollTo({ top: 0 });
  }, [view, selectedId]);

  useEffect(() => {
    if (view !== "desk" || run) return;
    const ticket = tickets.find((item) => item.id === selectedId);
    if (ticket?.lastRun) setRun(ticket.lastRun);
  }, [view, selectedId, tickets, run]);

  const visibleTickets = useMemo(() => {
    if (filter === "repeat") return tickets.filter((ticket) => ticket.repeatOf);
    if (filter === "open") return tickets.filter((ticket) => ticket.status === "open");
    if (filter === "entered") return tickets.filter((ticket) => !ticket.sample);
    return tickets;
  }, [tickets, filter]);

  async function resolve() {
    setBusy("resolve");
    setError("");
    setNotice("");
    try {
      const data = await api(`/api/tickets/${selected.id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ agentId }),
      });
      setRun(data.run);
      await refresh();
      setView("desk");
      workspaceRef.current?.scrollTo({ top: 0 });
      stageRef.current?.scrollTo({ top: 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function approve(save) {
    setBusy("approve");
    setError("");
    try {
      const data = await api(`/api/tickets/${selected.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ save }),
      });
      setRun(data.run);
      await refresh();
      workspaceRef.current?.scrollTo({ top: 0 });
      stageRef.current?.scrollTo({ top: 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function resetDemo() {
    setBusy("reset");
    setError("");
    try {
      await api("/api/demo/reset", { method: "POST", body: "{}" });
      setRun(null);
      setSelectedId("SM-001");
      setAgentId("kwame-desk");
      setForm(EMPTY_FORM);
      await refresh();
      setNotice("Memory is empty again. The sample queue is ready for a fresh start.");
      setView("home");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function runProof() {
    setBusy("proof");
    setError("");
    try {
      await api("/api/proof", { method: "POST", body: "{}" });
      await refresh();
      setView("proof");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function submitDispute(event) {
    event.preventDefault();
    setBusy("create");
    setError("");
    try {
      const data = await api("/api/tickets", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setForm(EMPTY_FORM);
      await refresh();
      setSelectedId(data.ticket.id);
      setRun(null);
      setAgentId("kwame-desk");
      setNotice(`${data.ticket.id} is on the desk. Search memory before solving it.`);
      setView("desk");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  function openTicket(id, nextAgent) {
    setNotice("");
    setSelectedId(id);
    if (nextAgent) setAgentId(nextAgent);
    const ticket = tickets.find((item) => item.id === id);
    setRun(ticket?.lastRun || null);
    setView("desk");
  }

  if (!boot) {
    return (
      <main className="boot">
        <p>Opening the stall desk…</p>
        {error && <p className="error">{error}</p>}
      </main>
    );
  }

  const priceForm = form.issueFamily.includes("price");

  return (
    <div className={`shell ${view === "desk" && selected && activeRun?.status !== "resolved" ? "has-dock" : ""} ${view === "desk" && activeRun ? "has-result" : ""}`}>
      <header className="mast">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <p className="eyebrow">Makola · Agbogbloshie · Kaneshie</p>
            <h1>Stall Memory</h1>
          </div>
        </div>
        <StatusPills context={boot.context} reasoner={boot.reasoner} />
        <nav className="nav" aria-label="Desk sections">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={view === item.id ? "on" : ""}
              onClick={() => {
                setNotice("");
                if (item.id === "desk") {
                  const ticket = tickets.find((entry) => entry.id === selectedId) || tickets[0];
                  setRun(ticket?.lastRun || null);
                }
                setView(item.id);
              }}
            >
              {compact && item.id === "new" ? "New" : item.label}
            </button>
          ))}
        </nav>
      </header>

      <div className={`stage ${view === "desk" ? "desk-stage" : ""}`} ref={stageRef}>
        {!hideDemoNote && (boot.context.memory !== "meko" || !boot.reasoner.real) && (
          <div className="demo-strip" role="status">
            <span>
              <strong>Preview mode:</strong>{" "}
              {boot.context.memory !== "meko"
                ? "Using local fallback memory & replies (not live Meko). Run locally with Meko for live shared context."
                : "Meko is connected; replies use the labeled fallback writer."}
            </span>
            <button type="button" className="demo-close" onClick={() => setHideDemoNote(true)} aria-label="Dismiss preview notice">
              ×
            </button>
          </div>
        )}
        {boot.reasoner.mode === "local-transformers" && (
          <div className="banner note">
            Local model drafts each reply. If a draft changes the stall decision, the labeled fallback writes the seller reply.
          </div>
        )}
        {error && <div className="banner bad">{error}</div>}
        {notice && <div className="banner good">{notice}</div>}

        {view === "home" && (
          <section className="home">
            <article className="hero">
              <div className="hero-copy">
                <p className="sample-tag">SAMPLE DATA · market support desk</p>
                <h2>One stall settles it. Every later desk remembers.</h2>
                <p>
                  Sellers bring price fights, short weights, spoiled loads, MoMo mismatches, and late riders.
                  The desk searches Meko before it answers, saves only an approved fix, and lets the next agent reuse it.
                </p>
                <div className="hero-actions">
                  <button className="primary" onClick={() => openTicket("SM-001", "kwame-desk")}>
                    Try Ama’s sample ticket
                  </button>
                  <button className="ghost" onClick={() => setView("new")}>
                    Enter a new dispute
                  </button>
                </div>
                <div className="hero-stats" aria-label="Desk snapshot">
                  <div>
                    <strong>{tickets.length || 30}</strong>
                    <span>Sample tickets</span>
                  </div>
                  <div>
                    <strong>{memories.length}</strong>
                    <span>Saved fixes</span>
                  </div>
                  <div>
                    <strong>2 desks</strong>
                    <span>Day &amp; Night handoff</span>
                  </div>
                </div>
                <div className="hero-reset">
                  <button type="button" className="text-link" onClick={resetDemo} disabled={Boolean(busy)}>
                    {busy === "reset" ? "Clearing memory…" : "Reset to empty memory"}
                  </button>
                </div>
              </div>
              <aside className="lane-card" aria-label="Dispute types on this desk">
                <div className="lane-head">
                  <p className="sample-tag">Quick-start dispute</p>
                  <span className="lane-sub">Pick a type to log</span>
                </div>
                {(boot.disputeTypes || []).map((type) => (
                  <button
                    key={type.id}
                    className="lane"
                    onClick={() => {
                      setForm({ ...EMPTY_FORM, issueFamily: type.id });
                      setView("new");
                    }}
                  >
                    <div className="lane-copy">
                      <strong>{type.label}</strong>
                      <span>{type.hint}</span>
                    </div>
                    <span className="lane-arrow" aria-hidden="true">→</span>
                  </button>
                ))}
              </aside>
            </article>

            <div className="market-strip" aria-label="Sample markets">
              <span>Makola tomato row</span>
              <span>Agbogbloshie onion shed</span>
              <span>Kaneshie plantain lane</span>
              <span>Madina fish stall</span>
            </div>

            <p className="path-kicker">The desk path</p>
            <FlowRail run={null} memoryReady={memories.length > 0} repeat={false} />

            <div className="story">
              <article>
                <span>1</span>
                <h3>Search first</h3>
                <p>The desk asks Stall Memory before solving. On a fresh desk, nothing comes back.</p>
              </article>
              <article>
                <span>2</span>
                <h3>A person approves</h3>
                <p>Only an approved fix is saved. Meko keeps it for every later desk.</p>
              </article>
              <article>
                <span>3</span>
                <h3>The next desk reuses it</h3>
                <p>A matching ticket, from another seller or a new dispute, finds the earlier fix.</p>
              </article>
            </div>
          </section>
        )}

        {view === "new" && (
          <section className="panel">
            <p className="sample-tag">Entered on this desk</p>
            <h2>Open a customer dispute</h2>
            <p>Use this for a seller who is not already in the sample queue. The ticket stays on this local desk.</p>
            <form className="dispute-form" onSubmit={submitDispute}>
              <label>
                Dispute type
                <select
                  value={form.issueFamily}
                  onChange={(event) => setForm({ ...form, issueFamily: event.target.value })}
                >
                  {(boot.disputeTypes || []).map((type) => (
                    <option key={type.id} value={type.id}>{type.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Goods
                <select
                  value={form.goods}
                  onChange={(event) => setForm({ ...form, goods: event.target.value })}
                >
                  {GOODS.map((goods) => (
                    <option key={goods} value={goods}>{goods}</option>
                  ))}
                </select>
              </label>
              <label>
                Seller
                <input value={form.seller} onChange={(event) => setForm({ ...form, seller: event.target.value })} placeholder="Akua Sarpong" required />
              </label>
              <label>
                Stall
                <input value={form.stall} onChange={(event) => setForm({ ...form, stall: event.target.value })} placeholder="Makola, tomato row, stall 8" required />
              </label>
              <label>
                Channel
                <select value={form.channel} onChange={(event) => setForm({ ...form, channel: event.target.value })}>
                  <option>WhatsApp</option>
                  <option>Phone</option>
                  <option>In person</option>
                </select>
              </label>
              {priceForm && (
                <>
                  <label>
                    Posted cedis
                    <input value={form.posted} onChange={(event) => setForm({ ...form, posted: event.target.value })} inputMode="numeric" placeholder="Posted amount" />
                  </label>
                  <label>
                    Buyer says
                    <input value={form.claimed} onChange={(event) => setForm({ ...form, claimed: event.target.value })} inputMode="numeric" placeholder="Amount the buyer claims" />
                  </label>
                </>
              )}
              <label className="wide">
                What happened
                <textarea
                  value={form.body}
                  onChange={(event) => setForm({ ...form, body: event.target.value })}
                  placeholder="Say what the seller posted, what the buyer claims, and what arrived."
                  rows={4}
                  required
                />
              </label>
              <button className="primary" type="submit" disabled={Boolean(busy)}>
                {busy === "create" ? "Opening the ticket…" : "Put this dispute on the desk"}
              </button>
            </form>
          </section>
        )}

        {view === "desk" && selected && (
          <section className="desk">
            <aside className="queue">
              <div className="queue-head">
                <h2>Ticket queue</h2>
                <div className="filters">
                  {FILTERS.map((item) => (
                    <button key={item.id} className={filter === item.id ? "on" : ""} onClick={() => setFilter(item.id)}>
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ticket-list">
                {visibleTickets.map((ticket) => (
                  <TicketCard
                    key={ticket.id}
                    ticket={ticket}
                    active={ticket.id === selected.id}
                    onOpen={(id) => openTicket(id)}
                  />
                ))}
              </div>
            </aside>

            <div className="workspace" ref={workspaceRef}>
              <FlowRail
                run={activeRun}
                memoryReady={memories.length > 0 || tickets.some((ticket) => ticket.status === "remembered")}
                repeat={Boolean(selected.repeatOf)}
              />

              <div className="agent-switch">
                {boot.agents.map((agent) => (
                  <button
                    key={agent.id}
                    className={agentId === agent.id ? "on" : ""}
                    onClick={() => setAgentId(agent.id)}
                  >
                    <strong>{agent.name}</strong>
                    <small>{agent.shift}</small>
                  </button>
                ))}
              </div>

              {compact && (
                <div className={`mobile-queue ${activeRun ? "slim" : ""}`}>
                  {!activeRun && (
                    <div className="filters" aria-label="Ticket filters">
                      {FILTERS.map((item) => (
                        <button key={item.id} className={filter === item.id ? "on" : ""} onClick={() => setFilter(item.id)}>
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="ticket-strip" aria-label="Tickets">
                    {visibleTickets.slice(0, 16).map((ticket) => (
                      <button
                        key={ticket.id}
                        className={ticket.id === selected.id ? "on" : ""}
                        onClick={() => openTicket(ticket.id)}
                      >
                        <strong>{ticket.id}</strong>
                        {!activeRun && <span>{ticket.seller.split(" ")[0]}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!activeRun && (
                <article className="case">
                  <p className="sample-tag">{selected.label} · {selected.id}</p>
                  {selected.repeatOf ? (
                    <p className="path-note reuse">
                      Memory reuse path. Repeats {selected.repeatOf}. Search for the approved fix first.
                    </p>
                  ) : (
                    <p className="path-note fresh">
                      First resolution. Search memory, then approve before this fix is saved.
                    </p>
                  )}
                  <h2>{selected.title}</h2>
                  <p className="seller-line">
                    {selected.seller} · {selected.stall} · {selected.channel}
                  </p>
                  <p className="family-chip">{familyLabel(selected.issueFamily)}</p>
                  <PriceDispute ticket={selected} />
                  <p>{selected.body}</p>
                  <button className="primary" onClick={resolve} disabled={Boolean(busy)}>
                    {busy === "resolve" ? "Searching memory…" : `Ask ${boot.agents.find((agent) => agent.id === agentId)?.name} to resolve`}
                  </button>
                </article>
              )}

              {activeRun && (
                <article className={`result ${activeRun.reused ? "reused" : "fresh"}`}>
                  <div className="path-banner">
                    <p className="sample-tag">{pathCopy(activeRun, boot.agents).kicker}</p>
                    <strong>{pathCopy(activeRun, boot.agents).title}</strong>
                    <p>{pathCopy(activeRun, boot.agents).body}</p>
                  </div>
                  <div className="result-head">
                    <h3>{resultHeading(activeRun)}</h3>
                    <span>{activeRun.agentName}</span>
                  </div>
                  <p className="fix-line">
                    <span>{activeRun.reused ? `Reused decision from ${activeRun.reusedFrom.ticket}` : "New decision"}</span>
                    {activeRun.decision}
                  </p>
                  <MemoryContrast run={activeRun} />
                  <div className="decision">
                    <p className="eyebrow">Seller reply</p>
                    <p className="decision-text">{activeRun.reply}</p>
                    <p className="fine">
                      {activeRun.replySource === "model"
                        ? `Written by ${activeRun.reasoner.label}.`
                        : "Written by the labeled fallback. This reply is not presented as model output."}
                    </p>
                  </div>
                  <ActionButtons run={activeRun} busy={busy} onApprove={approve} />
                  {activeRun.status === "remembered" && nextMatch && (
                    <div className="saved">
                      <p>Approved fix saved. The next desk can reuse it.</p>
                      <button className="primary" onClick={() => openTicket(nextMatch.id, "abena-night")}>
                        Hand {nextMatch.id} to Abena
                      </button>
                    </div>
                  )}
                  <details className="proof-fold">
                    <summary>Show how the desk searched</summary>
                    <SearchProof run={activeRun} agents={boot.agents} />
                  </details>
                </article>
              )}

              {activeRun && (
                <article className="case settled">
                  <p className="sample-tag">{selected.label} · {selected.id}</p>
                  <h2>{selected.title}</h2>
                  <p className="seller-line">
                    {selected.seller} · {selected.stall} · {selected.channel}
                  </p>
                  <PriceDispute ticket={selected} />
                  <p>{selected.body}</p>
                  {selected.repeatOf && <p className="repeat-note">This sample ticket repeats the issue in {selected.repeatOf}.</p>}
                  <button className="ghost" onClick={resolve} disabled={Boolean(busy)}>
                    {busy === "resolve" ? "Searching memory…" : `Ask ${boot.agents.find((agent) => agent.id === agentId)?.name} to resolve again`}
                  </button>
                </article>
              )}
            </div>
          </section>
        )}

        {view === "memory" && (
          <section className="panel">
            <h2>What the desks remember</h2>
            <p>
              Approved fixes live in {boot.context.memory === "meko" ? "the Meko datapack" : "the labeled demo store"}.
              The next desk searches this memory before solving a matching ticket.
            </p>
            <div className="memory-grid">
              {memories.length === 0 && <p className="empty">No approved fix has been saved yet.</p>}
              {memories.map((memory) => {
                const parsed = parseMemory(memory.text);
                return (
                  <article key={memory.id} className="memory-card">
                    <p className="sample-tag">{memory.promoted ? "Collective memory" : "Saved memory"}</p>
                    <h3>{parsed.ticket || "Approved fix"} · {parsed.seller || "Seller"}</h3>
                    <p className="seller-line">{parsed.stall} · {parsed.family}</p>
                    <p className="decision-text">{parsed.decision || memory.text}</p>
                    <small>Saved by {deskName(boot.agents, parsed.learnedBy || memory.agentId)}</small>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {view === "proof" && (
          <section className="panel">
            <h2>First time versus repeat</h2>
            <p>
              The support brief asks for a comparison of first-time and repeat resolution. This run uses the sample tickets.
            </p>
            <button className="primary" onClick={runProof} disabled={Boolean(busy)}>
              {busy === "proof" ? "Running the comparison…" : "Run the comparison"}
            </button>
            {metrics?.proof && (
              <div className="compare">
                <article>
                  <h3>First time</h3>
                  <p>{metrics.proof.firstTime.avgSteps} steps</p>
                  <p>{metrics.proof.firstTime.avgMs} ms</p>
                  <p>{metrics.proof.firstTime.avgTokens} tokens</p>
                </article>
                <article className="reused">
                  <h3>Repeat, night desk</h3>
                  <p>{metrics.proof.repeat.avgSteps} steps</p>
                  <p>{metrics.proof.repeat.avgMs} ms</p>
                  <p>{metrics.proof.repeat.avgTokens} tokens</p>
                  <p>{metrics.proof.repeat.reused} of {metrics.proof.repeat.tickets.length} reused a saved fix</p>
                </article>
              </div>
            )}
            {metrics?.mekoMetrics && !metrics.mekoMetrics.error && (
              <div className="meko-metrics">
                <h3>Meko datapack</h3>
                <p>Context size: {metrics.mekoMetrics.context_size?.tokens ?? "—"} tokens</p>
                <p>Search savings: {metrics.mekoMetrics.context_efficiency?.saved_pct ?? "—"}%</p>
                <p>Searches recorded: {metrics.mekoMetrics.searches ?? "—"}</p>
              </div>
            )}
            <p className="fine">
              {metrics?.ticketCount} tickets on the desk, including {metrics?.repeatTickets} sample repeats. Token counts are marked estimated when the reply writer does not report usage.
            </p>
          </section>
        )}

        {view === "notes" && (
          <section className="panel">
            <h2>Stall desk notes</h2>
            <p>These policy notes are sample data uploaded into the knowledge base.</p>
            <div className="notes">
              {boot.knowledge.map((note) => (
                <article key={note.filename}>
                  <p className="sample-tag">{note.label}</p>
                  <NoteBody text={note.text} />
                </article>
              ))}
            </div>
          </section>
        )}
      </div>

      {view === "desk" && activeRun?.status === "awaiting-approval" && (
        <div className="action-dock">
          <p>{activeRun.reused ? "The saved fix is ready to close." : "Nothing is saved until you approve."}</p>
          <ActionButtons run={activeRun} busy={busy} onApprove={approve} />
        </div>
      )}
      {view === "desk" && activeRun?.status === "remembered" && nextMatch && (
        <div className="action-dock">
          <p>Approved fix saved. The next desk can reuse it.</p>
          <button className="primary" onClick={() => openTicket(nextMatch.id, "abena-night")}>
            Hand {nextMatch.id} to Abena
          </button>
        </div>
      )}
      {view === "desk" && selected && !activeRun && (
        <div className="action-dock">
          <p>{selected.repeatOf ? "Search memory before solving this repeat." : "Search memory, then write the first fix."}</p>
          <button className="primary" onClick={resolve} disabled={Boolean(busy)}>
            {busy === "resolve" ? "Searching memory…" : `Ask ${boot.agents.find((agent) => agent.id === agentId)?.name} to resolve`}
          </button>
        </div>
      )}
    </div>
  );
}
