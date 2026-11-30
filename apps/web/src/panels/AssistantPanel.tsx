import { useEffect, useRef, useState } from "react";
import { useStudio } from "../store/store";
import { currentId } from "../history/history";
import { describeOps, diffLines } from "../assistant/proposals";
// [Diubah oleh Codex - 2026-11-29] Picker model per provider dan tampilan Markdown terbatas.
import { selectedAssistantModel, type ChatItem, type Include, type ProposalCard } from "../assistant/context";
import { AssistantMarkdown } from "../assistant/markdown";

const INCLUDE: { key: keyof Include; label: string }[] = [
  { key: "code", label: "Code" },
  { key: "circuit", label: "Circuit" },
  { key: "scene", label: "Scene" },
  { key: "serial", label: "Serial log" },
];
const DOMAIN_LABEL = { sketch: "Sketch", circuit: "Circuit", world: "World" } as const;

/**
 * Assistant (design screen f): a local agent CLI reads the project through the Rakit MCP server and
 * proposes changes as cards; nothing changes until the user presses Apply (one undoable step each).
 */
export function AssistantPanel() {
  const a = useStudio((s) => s.assistant);
  const loadProviders = useStudio((s) => s.loadProviders);
  const setAssistant = useStudio((s) => s.setAssistant);
  const ask = useStudio((s) => s.ask);
  const cancelAsk = useStudio((s) => s.cancelAsk);
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [a.chat.length, a.activity.length, a.running]);

  const provider = a.providers.find((p) => p.id === a.provider);
  const model = selectedAssistantModel(provider, a.models);
  const send = () => {
    if (!text.trim() || a.running) return;
    void ask(text);
    setText("");
  };

  return (
    <div className="assistant">
      <div className="assistant-head">
        <h2>Assistant</h2>
        <span className={`conn ${provider?.available ? "ok" : "bad"}`}>{provider?.available ? "Ready" : "Unavailable"}</span>
        <label className="assistant-provider">
          <span>Provider</span>
          <select aria-label="Assistant provider" value={a.provider ?? ""} disabled={a.running}
            onChange={(e) => setAssistant({ provider: e.target.value as typeof a.provider })}>
            {!a.providers.length && <option value="">No local CLI found</option>}
            {a.providers.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.available}>
                {p.label}{p.note ? ` — ${p.note}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="assistant-provider">
          <span>Model</span>
          <select aria-label="Assistant model" value={model ?? ""} disabled={a.running || !provider?.available}
            onChange={(e) => setAssistant({ model: e.target.value })}>
            {!provider?.models?.length && <option value="">—</option>}
            {provider?.models?.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <p className="muted small">Ask first: changes arrive as cards and only apply when you press Apply.</p>
      </div>

      <div className="assistant-log" ref={log} aria-live="polite">
        {a.chat.length === 0 && !a.running && (
          <p className="muted">Ask about this project, e.g. “why does the servo not move?” or “add a status LED on D13”.</p>
        )}
        {a.chat.map((m, i) => <Message key={i} m={m} />)}
        {a.running && (
          <div className="msg assistant working">
            <p className="eyebrow">Assistant</p>
            <p className="muted">Working… {a.activity.at(-1) ?? "starting the agent"}</p>
            <button className="btn ghost" onClick={() => void cancelAsk()}>Stop</button>
          </div>
        )}
      </div>

      <div className="assistant-input">
        <p className="muted small">Included context</p>
        <div className="chips" role="group" aria-label="Included context">
          {INCLUDE.map((c) => (
            <button key={c.key} className={a.include[c.key] ? "chip on" : "chip"} aria-pressed={a.include[c.key]}
              onClick={() => setAssistant({ include: { ...a.include, [c.key]: !a.include[c.key] } })}>
              {a.include[c.key] ? "✓ " : "+ "}{c.label}
            </button>
          ))}
        </div>
        <div className="composer">
          <textarea aria-label="Ask the assistant" placeholder="Ask about this project…" value={text} rows={3}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
            }} />
          <button className="btn primary" aria-label="Send" disabled={!text.trim() || a.running || !provider?.available} onClick={send}>➤</button>
        </div>
      </div>
    </div>
  );
}

function Message({ m }: { m: ChatItem }) {
  if (m.role === "user") return <div className="msg user"><p>{m.text}</p></div>;
  if (m.role === "error") return <div className="msg error" role="alert"><p>{m.text}</p></div>;
  return (
    <div className="msg assistant">
      <p className="eyebrow">Assistant</p>
      <AssistantMarkdown text={m.text} />
      {!!m.activity?.length && <p className="muted small">{m.activity.join(" · ")}</p>}
      {m.cards?.map((c) => <Card key={c.key} card={c} />)}
    </div>
  );
}

function Card({ card }: { card: ProposalCard }) {
  const doc = useStudio((s) => s.doc);
  const history = useStudio((s) => s.history);
  const applyCard = useStudio((s) => s.applyCard);
  const rejectCard = useStudio((s) => s.rejectCard);
  const undo = useStudio((s) => s.undo);
  const p = card.proposal;
  // Diff against the project as it is now while pending; frozen once applied/rejected.
  const [frozen] = useState(() => doc);
  const base = card.status === "pending" ? doc : frozen;
  const lines =
    p.domain === "sketch"
      ? diffLines(base.sketch, p.sketch).map((l) => ({ sign: l.kind, text: l.kind === "…" ? "…" : `${l.line ?? ""}`.padStart(4) + "  " + l.text }))
      : describeOps(base, p);
  const canUndo = card.status === "applied" && card.entryId !== undefined && currentId(history) === card.entryId;
  const undone = card.status === "applied" && !history.past.some((e) => e.id === card.entryId);
  const label = card.status === "pending" ? "Pending" : card.status === "rejected" ? "Rejected" : undone ? "Undone" : "Applied";

  return (
    <div className={`proposal ${undone ? "pending" : card.status}`} aria-label={`${DOMAIN_LABEL[p.domain]} proposal`}>
      <div className="proposal-head">
        <b>{DOMAIN_LABEL[p.domain]}</b>
        <span className="proposal-status">{label}</span>
      </div>
      <p className="small">{p.summary}</p>
      <pre className="proposal-diff">
        {lines.length === 0 ? <span className="muted">No change from the current project.</span> : lines.map((l, i) => (
          <span key={i} className={l.sign === "+" ? "add" : l.sign === "-" ? "del" : l.sign === "~" ? "chg" : "ctx"}>
            {l.sign === "…" ? "  …" : `${l.sign === " " ? " " : l.sign} ${l.text}`}{"\n"}
          </span>
        ))}
      </pre>
      {!!card.problems?.length && <p className="small danger-text">Skipped: {card.problems.join("; ")}</p>}
      {(card.status === "pending" || undone) && (
        <div className="proposal-actions">
          <button className="btn" onClick={() => applyCard(card.key)}>{undone ? "↻ Apply again" : "✓ Apply"}</button>
          <button className="link" onClick={() => rejectCard(card.key)}>Reject</button>
        </div>
      )}
      {canUndo && (
        <div className="proposal-actions"><button className="link" onClick={undo}>Undo</button></div>
      )}
    </div>
  );
}
