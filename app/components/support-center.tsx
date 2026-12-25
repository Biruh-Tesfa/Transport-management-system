"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { catalogTerminalName, useRouteCatalog } from "@/lib/route-catalog";

export type SupportMessageView = {
  messageId: string;
  senderRole: string;
  senderName: string;
  body: string;
  createdAt: string;
};

export type SupportThreadView = {
  threadId: string;
  subject: string;
  status: "OPEN" | "CLOSED";
  requesterName: string;
  requesterPhone?: string | null;
  createdAt: string;
  updatedAt: string;
  messages: SupportMessageView[];
};

type SupportCenterProps = {
  mode: "PASSENGER" | "SUPER_ADMIN";
  terminalId: string;
  actorLabel?: string;
  onThreadsChange?: (threads: SupportThreadView[]) => void;
  lang?: "EN" | "አማ";
};

function messageTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function roleLabel(role: string) {
  if (role === "SUPER_ADMIN") return "Super admin";
  if (role === "ADMIN") return "Admin";
  return "Passenger";
}

function MessageList({ messages }: { messages: SupportMessageView[] }) {
  return (
    <div style={{ display: "grid", gap: 10, maxHeight: 320, overflowY: "auto" }}>
      {messages.map((message) => (
        <article key={message.messageId} style={{ padding: 12, borderRadius: 9, background: "#f7f8fa" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <strong style={{ fontSize: 12 }}>
              {message.senderName} · {roleLabel(message.senderRole)}
            </strong>
            <time style={{ fontSize: 10, color: "#778096" }}>{messageTime(message.createdAt)}</time>
          </div>
          <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", fontSize: 13 }}>{message.body}</p>
        </article>
      ))}
    </div>
  );
}

export default function SupportCenter({ mode, terminalId, actorLabel, onThreadsChange, lang = "EN" }: SupportCenterProps) {
  const { terminals } = useRouteCatalog();

  const [threads, setThreads] = useState<SupportThreadView[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  const [complaintTerminalId, setComplaintTerminalId] = useState(terminalId);
  const [requesterName, setRequesterName] = useState("");
  const [requesterContact, setRequesterContact] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [activeLookupCode, setActiveLookupCode] = useState("");
  const [passengerThread, setPassengerThread] = useState<SupportThreadView | null>(null);
  const [reply, setReply] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const terminalLabel = catalogTerminalName(terminalId);
  const complaintTerminalOptions = terminals.some(
    (terminal) => terminal.code === complaintTerminalId
  )
    ? terminals
    : [
        {
          code: complaintTerminalId,
          name: catalogTerminalName(complaintTerminalId),
          nameAm: catalogTerminalName(complaintTerminalId),
        },
        ...terminals,
      ];

  useEffect(() => {
    setComplaintTerminalId(terminalId);
  }, [terminalId]);

  // Translations
  const t = {
    helpComplaints: lang === "አማ" ? "እርዳታ እና ቅሬቶች" : "Help & complaints",
    terminalSupport: lang === "አማ" ? "የተርሚናል ድጋፍ" : "Terminal support",
    closeSupport: lang === "አማ" ? "ድጋፍን ዝጋ" : "Close support",
    terminal: lang === "አማ" ? "ተርሚናል" : "terminal",
    yourName: lang === "አማ" ? "ስምዎ" : "Your name",
    phoneNumber: lang === "አማ" ? "ስልክ ቁጥር" : "Phone number",
    subject: lang === "አማ" ? "ጉዳይ" : "Subject",
    subjectPlaceholder: lang === "አማ" ? "ቅሬት ወይም ጥያቄ" : "Complaint or question",
    message: lang === "አማ" ? "መልእክት" : "Message",
    sendToSuperAdmin: lang === "አማ" ? "ወደ ሱፐር አድሚን ላክ" : "Send to terminal super-admin",
    sending: lang === "አማ" ? "በመላክ ላይ…" : "Sending…",
    yourComplaintCode: lang === "አማ" ? "የቅሬት ኮድዎ" : "Your complaint code",
    checkComplaint: lang === "አማ" ? "ቅሬት አረጋግግ" : "Check a complaint",
    openComplaint: lang === "አማ" ? "ቅሬት ክፈት" : "Open complaint",
    addMessage: lang === "አማ" ? "መልእክት ጨምር" : "Add a message",
    send: lang === "አማ" ? "ላክ" : "Send",
    saveCodeNotice: lang === "አማ" ? "የቅሬት ኮድዎን ያስቀምጡ — ይህንን ውይይት ለማየት ያስፈልጋል።" : "Save your complaint code — you need it to view this conversation later.",
    passengerComplaints: lang === "አማ" ? "የተሳፋሪ ቅሬቶች" : "Passenger complaints",
    savedToDatabase: lang === "አማ" ? "በዳታቤዝ የተቀመጠ" : "saved to the database",
    noComplaints: lang === "አማ" ? "ለዚህ ተርሚናል የተሳፋሪ ቅሬት ገንዘብ የለም።" : "No passenger complaints for this terminal yet.",
    replyToPassenger: lang === "አማ" ? "ለተሳፋሪው ምላኽ" : "Reply to passenger",
    sendReply: lang === "አማ" ? "ምላኽ ላክ" : "Send reply",
    close: lang === "አማ" ? "ዝጋ" : "Close",
    reopen: lang === "አማ" ? "እንደገና ክፈት" : "Reopen",
    passenger: lang === "አማ" ? "ተሳፋሪ" : "Passenger",
  };

  const loadThreads = useCallback(async () => {
    if (mode !== "SUPER_ADMIN") return;
    try {
      const response = await fetch(`/api/super-admin/support?terminalId=${encodeURIComponent(terminalId)}`, {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as { threads?: SupportThreadView[]; error?: string } | null;
      if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
      const list = data?.threads ?? [];
      setThreads(list);
      onThreadsChange?.(list);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load complaints.");
    }
  }, [mode, onThreadsChange, terminalId]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const activeThread =
    mode === "SUPER_ADMIN"
      ? threads.find((thread) => thread.threadId === selectedThreadId) ?? threads[0] ?? null
      : passengerThread;

  const createComplaint = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/support/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          terminalId: complaintTerminalId,
          requesterName,
          requesterPhone: requesterContact,
          subject,
          message,
        }),
      });
      const data = (await response.json().catch(() => null)) as { lookupCode?: string; error?: string } | null;
      if (!response.ok || !data?.lookupCode) {
        throw new Error(data?.error ?? `Request failed (${response.status}).`);
      }
      setLookupCode(data.lookupCode);
      setActiveLookupCode(data.lookupCode);
      setSubject("");
      setMessage("");
      await openThreadByCode(data.lookupCode);
      setNotice("Save your complaint code — you need it to view this conversation later.");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not send your complaint.");
    } finally {
      setBusy(false);
    }
  };

  const openThreadByCode = async (code: string) => {
    const response = await fetch(`/api/support/threads?code=${encodeURIComponent(code.trim())}`, { cache: "no-store" });
    const data = (await response.json().catch(() => null)) as { thread?: SupportThreadView; error?: string } | null;
    if (!response.ok || !data?.thread) {
      throw new Error(data?.error ?? `Request failed (${response.status}).`);
    }
    setPassengerThread(data.thread);
    setActiveLookupCode(code.trim());
  };

  const sendPassengerReply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeLookupCode || !reply.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/support/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: activeLookupCode, body: reply }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
      setReply("");
      await openThreadByCode(activeLookupCode);
    } catch (replyError) {
      setError(replyError instanceof Error ? replyError.message : "Could not send your message.");
    } finally {
      setBusy(false);
    }
  };

  const sendSuperAdminReply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeThread || !reply.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/super-admin/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          terminalId,
          threadId: activeThread.threadId,
          actorLabel: actorLabel ?? "Super admin",
          body: reply,
        }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
      setReply("");
      await loadThreads();
    } catch (replyError) {
      setError(replyError instanceof Error ? replyError.message : "Could not send the reply.");
    } finally {
      setBusy(false);
    }
  };

  const setThreadStatus = async (status: "OPEN" | "CLOSED") => {
    if (!activeThread) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/super-admin/support", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terminalId, threadId: activeThread.threadId, status }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
      await loadThreads();
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Could not update the complaint.");
    } finally {
      setBusy(false);
    }
  };

  const openPassengerByCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await openThreadByCode(lookupCode);
    } catch (lookupError) {
      setPassengerThread(null);
      setError(lookupError instanceof Error ? lookupError.message : "Could not open the complaint.");
    }
  };

  const sortedThreads = useMemo(
    () => [...threads].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    [threads]
  );

  if (mode === "PASSENGER") {
    return (
      <>
        <button className="primary-small" type="button" onClick={() => setIsOpen(true)}>
          {t.helpComplaints}
        </button>
        {isOpen ? (
          <div className="booking-overlay" role="dialog" aria-modal="true" aria-label={t.terminalSupport}>
            <button
              className="overlay-backdrop"
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label={t.closeSupport}
            />
            <aside className="booking-panel" style={{ maxWidth: 560 }}>
              <div className="panel-head" style={{ marginBottom: 16 }}>
                <div>
                  <p className="eyebrow dark" style={{ marginBottom: 4 }}>
                    {terminalLabel} {t.terminal}
                  </p>
                  <h2 style={{ margin: 0 }}>{t.helpComplaints}</h2>
                </div>
                <button className="close-button" type="button" onClick={() => setIsOpen(false)} aria-label="Close">
                  ×
                </button>
              </div>

              {notice ? <p role="status" className="status-pill green">{notice}</p> : null}
              {error ? <p role="alert" className="login-error">{error}</p> : null}

              <form className="form-fields" onSubmit={createComplaint}>
                <label>
                  <span>{t.terminal}</span>
                  <select
                    required
                    value={complaintTerminalId}
                    onChange={(event) => setComplaintTerminalId(event.target.value)}
                  >
                    {complaintTerminalOptions.map((terminal) => (
                      <option key={terminal.code} value={terminal.code}>
                        {lang === "አማ" ? terminal.nameAm : terminal.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{t.yourName}</span>
                  <input
                    required
                    maxLength={120}
                    value={requesterName}
                    onChange={(event) => setRequesterName(event.target.value)}
                  />
                </label>
                <label>
                  <span>{t.phoneNumber}</span>
                  <input
                    required
                    maxLength={30}
                    inputMode="tel"
                    value={requesterContact}
                    onChange={(event) => setRequesterContact(event.target.value)}
                  />
                </label>
                <label>
                  <span>{t.subject}</span>
                  <input
                    required
                    maxLength={120}
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    placeholder={t.subjectPlaceholder}
                  />
                </label>
                <label>
                  <span>{t.message}</span>
                  <textarea
                    required
                    maxLength={2000}
                    rows={3}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                  />
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? t.sending : t.sendToSuperAdmin}
                </button>
              </form>

              {lookupCode ? (
                <div style={{ marginTop: 16, padding: 12, background: "#eef4ff", borderRadius: 8 }}>
                  {t.yourComplaintCode}: <strong>{lookupCode}</strong>
                </div>
              ) : null}

              <form
                className="form-fields"
                style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #e5e7eb" }}
                onSubmit={openPassengerByCode}
              >
                <label>
                  <span>{t.checkComplaint}</span>
                  <input
                    required
                    value={lookupCode}
                    onChange={(event) => setLookupCode(event.target.value)}
                    placeholder="CMP-XXXXXXXX"
                  />
                </label>
                <button className="checkin-button" type="submit" disabled={busy}>
                  {t.openComplaint}
                </button>
              </form>

              {passengerThread ? (
                <section style={{ marginTop: 18 }}>
                  <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>{passengerThread.subject}</h3>
                  <MessageList messages={passengerThread.messages} />
                  <form className="form-fields" style={{ marginTop: 12 }} onSubmit={sendPassengerReply}>
                    <label>
                      <span>{t.addMessage}</span>
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={reply}
                        onChange={(event) => setReply(event.target.value)}
                      />
                    </label>
                    <button className="primary-small" type="submit" disabled={busy || !reply.trim()}>
                      {t.send}
                    </button>
                  </form>
                </section>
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
            {terminalLabel} · saved to the database
          </span>
        </div>
      </div>
      {error ? <p role="alert" className="login-error">{error}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 14, marginTop: 14 }}>
        <div style={{ display: "grid", alignContent: "start", gap: 6 }}>
          {sortedThreads.length ? (
            sortedThreads.map((thread) => (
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
                <span style={{ color: "#778096", fontSize: 10 }}>
                  Passenger · {thread.requesterName} · {thread.status}
                </span>
              </button>
            ))
          ) : (
            <p style={{ color: "#778096", fontSize: 12 }}>No passenger complaints for this terminal yet.</p>
          )}
        </div>

        {activeThread ? (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
              <div>
                <strong style={{ fontSize: 13 }}>{activeThread.subject}</strong>
                <div style={{ color: "#778096", fontSize: 10, marginTop: 3 }}>
                  Passenger · {activeThread.requesterName}
                  {activeThread.requesterPhone ? ` · ${activeThread.requesterPhone}` : ""}
                </div>
              </div>
              <span className="status-pill">{activeThread.status}</span>
            </div>
            <MessageList messages={activeThread.messages} />
            <form className="form-fields" style={{ marginTop: 12 }} onSubmit={sendSuperAdminReply}>
              <label>
                <span>Reply to passenger</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                />
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="primary-small" type="submit" disabled={busy || !reply.trim()}>
                  Send reply
                </button>
                <button
                  className="checkin-button"
                  type="button"
                  disabled={busy}
                  onClick={() => setThreadStatus(activeThread.status === "OPEN" ? "CLOSED" : "OPEN")}
                >
                  {activeThread.status === "OPEN" ? "Close" : "Reopen"}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>
    </section>
  );
}
