"use client";

import { MessageSquare, RefreshCw, Send } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import api from "@/lib/api";
import { getApiError } from "@/lib/api-error";
import { formatDateTime } from "@/lib/utils";

interface Message {
  id: string;
  author: string | null;
  author_name: string;
  text: string;
  mention_names: string[];
  created_at: string;
}

interface Person {
  id: string;
  name: string;
  role: string;
}

/** Bold the @names a message tags, so a reader sees who was called. */
function withTags(text: string, names: string[]) {
  if (!names.length) return text;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(@(?:${escaped.join("|")}))`, "g"));
  return parts.map((part, i) =>
    i % 2 === 1 ? <span key={i} className="font-semibold text-primary">{part}</span> : <Fragment key={i}>{part}</Fragment>,
  );
}

/**
 * A record's chat: an installation (CR 23-Dec-2026 ref 2), a maintenance job
 * or a project (CR 31-Dec-2026). Type @ and a name to tag somebody; they are
 * notified with a link that opens this chat.
 */
export function RecordChat({ endpoint, parentKey, parentId, focus = false, currentUserId }: {
  /** The record's message list, e.g. "/teams/messages/". */
  endpoint: string;
  /** The field naming the record, e.g. "project". */
  parentKey: string;
  parentId: string;
  /** Opened from a notification: bring the chat into view. */
  focus?: boolean;
  currentUserId?: string;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [text, setText] = useState("");
  const [tagged, setTagged] = useState<Person[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.get(endpoint, { params: { [parentKey]: parentId, page_size: 500 } })
      .then(({ data }) => setMessages(data.results ?? data))
      .catch(() => {});
  }, [endpoint, parentKey, parentId]);
  useEffect(load, [load]);
  useEffect(() => {
    api.get("/chat/people/")
      .then(({ data }) => setPeople((data.results ?? data).map((u: { id: string; full_name?: string; username: string; role_label?: string }) => ({
        id: u.id, name: u.full_name || u.username, role: u.role_label ?? "",
      }))))
      .catch(() => {});
  }, []);
  // Opened from a tag: bring the chat into view once its lines are in and
  // the panels above it have settled.
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || focused.current) return;
    const t = setTimeout(() => {
      focused.current = true;
      box.current?.scrollIntoView({ block: "center" });
      input.current?.focus({ preventScroll: true });
    }, 600);
    return () => clearTimeout(t);
  }, [focus, messages]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages]);

  function onType(value: string) {
    setText(value);
    // "@" then letters at the caret opens the list of people.
    const caret = input.current?.selectionStart ?? value.length;
    const m = /(^|\s)@([\w .'-]{0,30})$/.exec(value.slice(0, caret));
    setQuery(m ? m[2].toLowerCase() : null);
  }

  function tag(person: Person) {
    const caret = input.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([\w .'-]{0,30})$/, `@${person.name} `);
    setText(before + text.slice(caret));
    setTagged((t) => (t.some((p) => p.id === person.id) ? t : [...t, person]));
    setQuery(null);
    input.current?.focus();
  }

  async function send() {
    if (!text.trim()) return;
    setSending(true);
    try {
      // Only the tags still in the text count.
      const mentions = tagged.filter((p) => text.includes(`@${p.name}`)).map((p) => p.id);
      await api.post(endpoint, { [parentKey]: parentId, text, mentions });
      setText("");
      setTagged([]);
      load();
    } catch (err) {
      toast.error(getApiError(err, "Could not send it"));
    } finally {
      setSending(false);
    }
  }

  const matches = query === null ? [] : people.filter((p) => p.id !== currentUserId && p.name.toLowerCase().includes(query)).slice(0, 6);

  return (
    <section ref={box} id={`${parentKey}-chat`} aria-label="Chat" className="rounded-xl border border-border bg-card p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <MessageSquare className="h-4 w-4 text-primary" /> Chat
          {messages.length > 0 && (
            <span className="rounded-full bg-secondary px-2 py-0.5 text-2xs font-medium text-muted-foreground ring-1 ring-border">{messages.length}</span>
          )}
        </h3>
        <button type="button" onClick={load} aria-label="Refresh chat" title="Refresh" className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div ref={list} className="max-h-80 space-y-3 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <p className="text-xs text-muted-foreground">No messages yet. Type @ and a name to tag somebody.</p>
        ) : messages.map((m) => (
          <div key={m.id} className={`rounded-lg px-3 py-2 ${m.author === currentUserId ? "bg-primary/5" : "bg-secondary/60"}`}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-2xs text-muted-foreground">
              <span className="font-semibold text-foreground">{m.author_name || "Someone"}</span>
              <time dateTime={m.created_at}>{formatDateTime(m.created_at)}</time>
            </p>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-foreground">{withTags(m.text, m.mention_names)}</p>
          </div>
        ))}
      </div>
      <div className="relative mt-3">
        {matches.length > 0 && (
          <ul role="listbox" aria-label="People to tag" className="absolute bottom-full left-0 z-20 mb-1 w-full overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            {matches.map((p) => (
              <li key={p.id}>
                <button type="button" role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); tag(p); }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-secondary">
                  <span className="font-medium text-foreground">{p.name}</span>
                  <span className="text-2xs text-muted-foreground">{p.role}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor={`${parentKey}-chat-text`} className="sr-only">Message</label>
        <textarea
          ref={input}
          id={`${parentKey}-chat-text`}
          rows={2}
          value={text}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery(null);
            if (e.key === "Enter" && !e.shiftKey && !matches.length) { e.preventDefault(); send(); }
          }}
          placeholder="Write a message. Type @ to tag somebody."
          className="w-full resize-none rounded-lg border border-border bg-card px-3 py-2 pr-11 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30"
        />
        <button type="button" onClick={send} disabled={sending || !text.trim()} aria-label="Send"
          className="absolute bottom-3 right-2 flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white disabled:opacity-40">
          <Send className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
