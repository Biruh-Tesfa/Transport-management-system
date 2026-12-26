"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Headphones, X } from "lucide-react";
import { catalogTerminalName, useRouteCatalog } from "@/lib/route-catalog";
import { useDialogA11y } from "@/app/components/use-dialog-a11y";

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
    <div className="grid max-h-80 gap-3 overflow-y-auto">
      {messages.map((message) => (
        <article key={message.messageId} className="rounded-xl bg-secondary p-3">
          <div className="flex justify-between gap-3">
            <strong className="text-xs font-semibold">
              {message.senderName} · {roleLabel(message.senderRole)}
            </strong>
            <time className="text-[10px] text-muted-foreground">{messageTime(message.createdAt)}</time>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-[13px]">{message.body}</p>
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

  const closeSupport = useCallback(() => setIsOpen(false), []);
  const supportDialog = useDialogA11y<HTMLDivElement>(mode === "PASSENGER" && isOpen, closeSupport);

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
    helpComplaints: lang === "አማ" ? "ቅሬታ" : "Complaint",
    terminalSupport: lang === "አማ" ? "የተርሚናል ድጋፍ" : "Terminal support",
    closeSupport: lang === "አማ" ? "ድጋፉን ዝጋ" : "Close support",
    terminal: lang === "አማ" ? "ተርሚናል" : "terminal",
    yourName: lang === "አማ" ? "ስምዎ" : "Your name",
    phoneNumber: lang === "አማ" ? "ስልክ ቁጥር" : "Phone number",
    subject: lang === "አማ" ? "ጉዳይ" : "Subject",
    subjectPlaceholder: lang === "አማ" ? "ቅሬታ ወይም ጥያቄ" : "Complaint or question",
    message: lang === "አማ" ? "መልእክት" : "Message",
    sendToSuperAdmin: lang === "አማ" ? "ወደ ሱፐር አድሚን ላክ" : "Send to terminal super-admin",
    sending: lang === "አማ" ? "በመላክ ላይ…" : "Sending…",
    yourComplaintCode: lang === "አማ" ? "የቅሬታ ኮድዎ" : "Your complaint code",
    checkComplaint: lang === "አማ" ? "ቅሬታ አረጋግግ" : "Check a complaint",
    openComplaint: lang === "አማ" ? "ቅሬታ ክፈት" : "Open complaint",
    addMessage: lang === "አማ" ? "መልእክት ጨምር" : "Add a message",
    send: lang === "አማ" ? "ላክ" : "Send",
    saveCodeNotice: lang === "አማ" ? "የቅሬታ ኮድዎን ያስቀምጡ — ይህንን ውይይት ለማየት ያስፈልጋል።" : "Save your complaint code — you need it to view this conversation later.",
    passengerComplaints: lang === "አማ" ? "የተሳፋሪ ቅሬቶች" : "Passenger complaints",
    savedToDatabase: lang === "አማ" ? "በዳታቤዝ የተቀመጠ" : "saved to the database",
    noComplaints: lang === "አማ" ? "ለዚህ ተርሚናል የተሳፋሪ ቅሬታ ገንዘብ የለም።" : "No passenger complaints for this terminal yet.",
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

  const openThreadByCode = async (code: string) => {
    const response = await fetch(`/api/support/threads?code=${encodeURIComponent(code.trim())}`, { cache: "no-store" });
    const data = (await response.json().catch(() => null)) as { thread?: SupportThreadView; error?: string } | null;
    if (!response.ok || !data?.thread) {
      throw new Error(data?.error ?? `Request failed (${response.status}).`);
    }
    setPassengerThread(data.thread);
    setActiveLookupCode(code.trim());
  };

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
        <button
          className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-secondary sm:min-h-10 sm:gap-2 sm:px-4 sm:py-2 sm:text-xs"
          type="button"
          aria-haspopup="dialog"
          onClick={() => setIsOpen(true)}
        >
          <Headphones className="size-3.5 sm:size-4" size={16} aria-hidden="true" />
          {t.helpComplaints}
        </button>
        {isOpen ? (
          <div
            ref={supportDialog.ref}
            className="fixed inset-0 z-40"
            role="dialog"
            aria-modal="true"
            aria-label={t.terminalSupport}
          >
            <button
              className="absolute inset-0 h-full w-full border-0 bg-overlay backdrop-blur-sm"
              type="button"
              onClick={closeSupport}
              aria-label={t.closeSupport}
            />
            <aside className="absolute inset-y-0 right-0 w-full max-w-[480px] overflow-y-auto bg-card p-6 text-foreground shadow-(--shadow-lift) sm:p-8">
              <div className="panel-head mb-7 flex items-start justify-between gap-4">
                <div>
                  <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                    {terminalLabel} {t.terminal}
                  </p>
                  <h2>{t.helpComplaints}</h2>
                </div>
                <button
                  className="close-button"
                  type="button"
                  data-autofocus
                  onClick={closeSupport}
                  aria-label="Close"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {notice ? (
                <p role="status" className="mb-4 rounded-xl border border-border bg-success-soft p-4 text-sm leading-relaxed text-success">
                  {notice}
                </p>
              ) : null}
              {error ? <p role="alert" className="login-error mb-4">{error}</p> : null}

              <form className="form-fields flex flex-col gap-5" onSubmit={createComplaint}>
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
                <div className="mt-4 rounded-xl border border-border bg-secondary p-4 text-sm">
                  {t.yourComplaintCode}: <strong>{lookupCode}</strong>
                </div>
              ) : null}

              <form
                className="form-fields mt-6 flex flex-col gap-5 border-t border-border pt-6"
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
                <button
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                  type="submit"
                  disabled={busy}
                >
                  {t.openComplaint}
                </button>
              </form>

              {passengerThread ? (
                <section className="mt-6">
                  <h3 className="mb-3 text-sm font-semibold">{passengerThread.subject}</h3>
                  <MessageList messages={passengerThread.messages} />
                  <form className="form-fields mt-3 flex flex-col gap-4" onSubmit={sendPassengerReply}>
                    <label>
                      <span>{t.addMessage}</span>
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={reply}
                        onChange={(event) => setReply(event.target.value)}
                      />
                    </label>
                    <button className="primary-button" type="submit" disabled={busy || !reply.trim()}>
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
          <span className="text-[11px] text-muted-foreground">
            {terminalLabel} · saved to the database
          </span>
        </div>
      </div>
      {error ? <p role="alert" className="login-error">{error}</p> : null}

      <div
        className="mt-3.5 grid gap-3.5"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}
      >
        <div className="grid content-start gap-1.5">
          {sortedThreads.length ? (
            sortedThreads.map((thread) => (
              <button
                key={thread.threadId}
                type="button"
                onClick={() => setSelectedThreadId(thread.threadId)}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  activeThread?.threadId === thread.threadId
                    ? "border-primary bg-secondary"
                    : "border-border bg-card hover:bg-secondary"
                }`}
              >
                <strong className="block text-xs">{thread.subject}</strong>
                <span className="text-[10px] text-muted-foreground">
                  Passenger · {thread.requesterName} · {thread.status}
                </span>
              </button>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">{t.noComplaints}</p>
          )}
        </div>

        {activeThread ? (
          <div>
            <div className="mb-2.5 flex justify-between gap-2.5">
              <div>
                <strong className="text-[13px]">{activeThread.subject}</strong>
                <div className="mt-1 text-[10px] text-muted-foreground">
                  Passenger · {activeThread.requesterName}
                  {activeThread.requesterPhone ? ` · ${activeThread.requesterPhone}` : ""}
                </div>
              </div>
              <span className="status-pill">{activeThread.status}</span>
            </div>
            <MessageList messages={activeThread.messages} />
            <form className="form-fields mt-3 flex flex-col gap-4" onSubmit={sendSuperAdminReply}>
              <label>
                <span>Reply to passenger</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                />
              </label>
              <div className="flex gap-2">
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
