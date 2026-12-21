"use client";

import { useMemo, useState, type FormEvent } from "react";
import { catalogTerminalName, useRouteCatalog } from "@/lib/route-catalog";
import { useStore, type SupportThread } from "@/lib/store";

type SupportCenterProps = {
  mode: "PASSENGER" | "SUPER_ADMIN";
  terminalId: string;
};

function messageTime(value: string) {
  return new Date(value).toLocaleString();
}

function threadLabel(thread: SupportThread) {
  return `Passenger · ${thread.requesterName}`;
}

function MessageList({ thread }: { thread: SupportThread }) {
  return (
    <div style={{ display: "grid", gap: 10, maxHeight: 320, overflowY: "auto" }}>
      {thread.messages.map((message) => (
        <article
          key={message.messageId}
          style={{
            padding: 12,
            borderRadius: 9,
            background: "#f7f8fa",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <strong style={{ fontSize: 12 }}>
              {message.senderName} · {message.senderRole.replace("_", " ")}
            </strong>
            <time style={{ fontSize: 10, color: "#778096" }}>
              {messageTime(message.createdAt)}
            </time>
          </div>
          <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", fontSize: 13 }}>
            {message.body}
          </p>
        </article>
      ))}
    </div>
  );
}

export default function SupportCenter({
  mode,
  terminalId,
}: SupportCenterProps) {
  const { supportThreads, createSupportThread } = useStore();
  useRouteCatalog();
  const [isOpen, setIsOpen] = useState(false);
  const [requesterName, setRequesterName] = useState("");
  const [requesterContact, setRequesterContact] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [activeLookupCode, setActiveLookupCode] = useState("");
  const [selectedThreadId, setSelectedThreadId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const terminalThreads = useMemo(
    () =>
      supportThreads.filter(
        (thread) =>
          thread.terminalId === terminalId &&
          thread.requesterRole === "PASSENGER"
      ),
    [supportThreads, terminalId]
  );
  const activeThread =
    mode === "PASSENGER"
      ? terminalThreads.find(
          (thread) =>
            thread.lookupCode?.toUpperCase() === activeLookupCode.toUpperCase()
        ) ?? null
      : terminalThreads.find((thread) => thread.threadId === selectedThreadId) ??
        terminalThreads[0] ??
        null;

  const startConversation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const result = createSupportThread({
      terminalId,
      requesterRole: "PASSENGER",
      requesterName,
      requesterContact,
      subject,
      firstMessage: message,
    });
    if ("error" in result) {
      setError(result.error);
      return;
    }

    setMessage("");
    setSubject("");
    setLookupCode(result.thread.lookupCode ?? "");
    setActiveLookupCode(result.thread.lookupCode ?? "");
    setNotice("Save your demo conversation code to view your complaint later.");
  };

  if (mode === "PASSENGER") {
    return (
      <>
        <button
          className="primary-small"
          type="button"
          onClick={() => setIsOpen(true)}
        >
          Help &amp; complaints
        </button>
        {isOpen ? (
          <div className="booking-overlay" role="dialog" aria-modal="true" aria-label="Terminal support">
            <button
              className="overlay-backdrop"
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close support"
            />
            <aside className="booking-panel" style={{ maxWidth: 560 }}>
              <div className="panel-head" style={{ marginBottom: 16 }}>
                <div>
                  <p className="eyebrow dark" style={{ marginBottom: 4 }}>
                    {catalogTerminalName(terminalId)} terminal
                  </p>
                  <h2 style={{ margin: 0 }}>Help &amp; complaints</h2>
                </div>
                <button className="close-button" type="button" onClick={() => setIsOpen(false)} aria-label="Close">
                  ×
                </button>
              </div>
              <p style={{ fontSize: 12, color: "#697188" }}>
                Demo only: messages are saved in this browser, and the conversation code is not secure authentication.
              </p>
              {notice ? <p role="status" className="status-pill green">{notice}</p> : null}
              {error ? <p role="alert" className="login-error">{error}</p> : null}

              <form className="form-fields" onSubmit={startConversation}>
                <label>
                  <span>Your name</span>
                  <input required maxLength={120} value={requesterName} onChange={(event) => setRequesterName(event.target.value)} />
                </label>
                <label>
                  <span>Phone number</span>
                  <input required maxLength={30} inputMode="tel" value={requesterContact} onChange={(event) => setRequesterContact(event.target.value)} />
                </label>
                <label>
                  <span>Subject</span>
                  <input required maxLength={120} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Complaint or question" />
                </label>
                <label>
                  <span>Message</span>
                  <textarea required maxLength={2000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} />
                </label>
                <button className="primary-button" type="submit">Send to terminal super-admin</button>
              </form>

              {lookupCode ? (
                <div style={{ marginTop: 16, padding: 12, background: "#eef4ff", borderRadius: 8 }}>
                  Your demo conversation code: <strong>{lookupCode}</strong>
                </div>
              ) : null}

              <form
                className="form-fields"
                style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #e5e7eb" }}
                onSubmit={(event) => {
                  event.preventDefault();
                  setActiveLookupCode(lookupCode.trim());
                  setError("");
                }}
              >
                <label>
                  <span>Check a conversation</span>
                  <input required value={lookupCode} onChange={(event) => setLookupCode(event.target.value)} placeholder="DEMO-XXXXXX or BDR-DEMO-27Q8" />
                </label>
                <button className="checkin-button" type="submit">Open conversation</button>
              </form>

              {activeThread ? (
                <section style={{ marginTop: 18 }}>
                  <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>{activeThread.subject}</h3>
                  <MessageList thread={activeThread} />
                </section>
              ) : activeLookupCode ? (
                <p role="status" style={{ fontSize: 12 }}>No conversation matches that code for this terminal.</p>
              ) : null}
            </aside>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <section className="panel" style={{ marginTop: 12 }}>
      <div className="panel-head-row">
        <div>
          <h2 style={{ marginBottom: 4 }}>Passenger complaints</h2>
          <span style={{ fontSize: 11, color: "#778096" }}>
            {catalogTerminalName(terminalId)} · demo messages stored in this browser
          </span>
        </div>
      </div>
      {notice ? <p role="status" style={{ color: "#1f6947", fontSize: 12 }}>{notice}</p> : null}
      {error ? <p role="alert" className="login-error">{error}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 14, marginTop: 14 }}>
        <div style={{ display: "grid", alignContent: "start", gap: 6 }}>
          {terminalThreads.length ? terminalThreads.map((thread) => (
            <button
              key={thread.threadId}
              type="button"
              onClick={() => setSelectedThreadId(thread.threadId)}
              style={{
                textAlign: "left",
                padding: 10,
                border: `1px solid ${activeThread?.threadId === thread.threadId ? "#7186bd" : "#e1e5ed"}`,
                borderRadius: 8,
                background: activeThread?.threadId === thread.threadId ? "#f1f5ff" : "#fff",
                cursor: "pointer",
              }}
            >
              <strong style={{ display: "block", fontSize: 12 }}>{thread.subject}</strong>
              <span style={{ color: "#778096", fontSize: 10 }}>{threadLabel(thread)}</span>
            </button>
          )) : (
            <p style={{ color: "#778096", fontSize: 12 }}>
              No passenger complaints for this terminal yet.
            </p>
          )}
        </div>
        {activeThread ? (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
              <div>
                <strong style={{ fontSize: 13 }}>{activeThread.subject}</strong>
                <div style={{ color: "#778096", fontSize: 10, marginTop: 3 }}>
                  {threadLabel(activeThread)}
                  {activeThread.requesterContact ? ` · ${activeThread.requesterContact}` : ""}
                  {activeThread.lookupCode ? ` · Code ${activeThread.lookupCode}` : ""}
                </div>
              </div>
              <span className="status-pill">{activeThread.status}</span>
            </div>
            <MessageList thread={activeThread} />
          </div>
        ) : null}
      </div>
    </section>
  );
}
