import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Link, useLocation, useRouter } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { IconArrowLeft, IconChevronRight, IconMessageCircle, IconSend } from "@tabler/icons-react"
import { Report } from "@/components/Report"
import { PortamiPage } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { authedFetch } from "@/lib/session"
import { useAuth } from "@/lib/auth"
import type { Listing } from "@/types/listing"
import "./Inbox.css"

declare module "@tanstack/react-router" {
  interface HistoryState { fromInbox?: boolean }
}

interface Person { id: string | null; display_name: string | null; avatar_url: string | null }
interface Message {
  id: string
  body: string
  sender_id: string | null
  is_system: boolean
  created_at: string
  read_at: string | null
}
export interface Summary {
  listing_id: string
  id: string
  other_participant: Person
  origin_city: string
  dest_city: string
  last_message: Message
  unread_count: number
}
interface Agreement {
  blocked: boolean
  stage: "none" | "waiting" | "proposed" | "in_transit" | "handed_over" | "completed" | "closed"
  plan_id: string | null
  plan: string | null
  is_me_courier: boolean
  handover_code: string | null
  code_locked: boolean
}
interface Thread {
  id: string
  other_participant: Person
  listing: Listing
  messages: Message[]
  match: Agreement
}

async function request<T>(path: string, body?: object, method = body ? "POST" : "GET", signal?: AbortSignal): Promise<T> {
  const res = await authedFetch("/api/" + path, { method, signal, body: body && JSON.stringify(body) })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

function Avatar({ person }: { person: Person }) {
  const { t } = useTranslation()
  return <span className="chat-avatar" aria-hidden>{person.avatar_url
    ? <img src={person.avatar_url} alt="" />
    : (person.display_name || t("profile.traveler_default")).slice(0, 1).toUpperCase()}</span>
}

function textOf(m: Message, t: (key: string) => string) {
  if (!m.is_system) return m.body
  if (m.body.startsWith("plan:")) return t("chat.proposal") + " · " + m.body.slice(5)
  return ["accepted", "handed", "withdrawn", "cancelled", "delivered"].includes(m.body)
    ? t("chat." + m.body) : m.body
}

function clock(iso: string, language: string) {
  const date = new Date(iso)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(language, { day: "numeric", month: "short" })
}

export function Inbox({ initialThreadId: selected }: { initialThreadId?: string }) {
  const { t, language } = useTranslation()
  const { user } = useAuth()
  const list = useQuery({
    queryKey: ["conversations", user?.id],
    queryFn: ({ signal }) => request<Summary[]>("threads", undefined, "GET", signal),
    refetchInterval: 10_000, staleTime: 0,
  })
  return <PortamiPage page="messages">
    <title>{t("navigation.messages") + " · Portami"}</title>
    <main className="chat-layout route-wrap" data-open={!!selected}>
      <nav aria-label={t("navigation.messages")} className="chat-list">
        <h1>{t("navigation.messages")}</h1>
        {list.isError && <button className="portami-link" onClick={() => list.refetch()}>{t("browse.retry")}</button>}
        {list.isLoading && <p>{t("profile.loading")}</p>}
        {list.data?.length === 0 && <p>{t("chat.empty")} <Link className="portami-link" to="/browse">{t("browse.title")}</Link></p>}
        {list.data?.map(row => <Link key={row.id} to="/messages/$threadId" params={{ threadId: row.id }} state={{ fromInbox: !selected }}
          className="chat-row" aria-current={row.id === selected ? "page" : undefined}>
          <Avatar person={row.other_participant} />
          <div>
            <strong>{row.other_participant.display_name || t("profile.traveler_default")}</strong>
            <span>{row.origin_city} → {row.dest_city}</span>
            <span>{textOf(row.last_message, t)}</span>
          </div>
          <div>
            <time>{clock(row.last_message.created_at, language)}</time>
            {row.unread_count > 0 && row.id !== selected && <b>{row.unread_count}</b>}
          </div>
        </Link>)}
      </nav>
      {selected ? <Conversation key={selected} id={selected} /> :
        <div className="chat-placeholder">
          <IconMessageCircle size={44} stroke={1.6} aria-hidden />
          <h2>{t(list.data?.length ? "chat.select" : "chat.start")}</h2>
          {!list.data?.length && <Link className="browse-action" to="/browse">{t("browse.title")}</Link>}
        </div>}
    </main>
  </PortamiPage>
}

function Conversation({ id }: { id: string }) {
  const { t, language } = useTranslation()
  const { user } = useAuth()
  const client = useQueryClient()
  const [draft, setDraft] = useState("")
  const log = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const query = useQuery({
    queryKey: ["conversation", id, user?.id],
    queryFn: ({ signal }) => request<Thread>("threads/" + encodeURIComponent(id), undefined, "GET", signal),
    refetchInterval: 5000, staleTime: 0, retry: false,
  })
  const thread = query.data
  const last = thread?.messages[thread.messages.length - 1]?.id
  useLayoutEffect(() => {
    if (log.current && pinned.current) log.current.scrollTop = log.current.scrollHeight
  }, [last, thread?.match.stage])

  const unread = thread?.messages.filter(m => m.sender_id && m.sender_id !== user?.id && !m.read_at).slice(-1)[0]?.id
  useEffect(() => {
    if (!unread || document.hidden) return
    request("messages/thread/" + id + "/read", {}, "PATCH").then(() => {
      void client.invalidateQueries({ queryKey: ["unread"] })
      void client.invalidateQueries({ queryKey: ["conversations"] })
    }).catch(() => {})
  }, [id, unread, client, query.dataUpdatedAt])

  const send = useMutation({
    mutationFn: (body: string) => request<Message>("messages", { thread_id: id, body }),
    onSuccess: async () => {
      setDraft("")
      void client.invalidateQueries({ queryKey: ["conversations"] })
      pinned.current = true
      await client.invalidateQueries({ queryKey: ["conversation", id] })
    },
  })
  const router = useRouter()
  const fromInbox = useLocation({ select: loc => loc.state.fromInbox })
  const back = fromInbox && router.history.canGoBack()
    ? <button className="chat-back" onClick={() => router.history.back()} aria-label={t("navigation.messages")}><IconArrowLeft /></button>
    : <Link className="chat-back" to="/messages" replace aria-label={t("navigation.messages")}><IconArrowLeft /></Link>
  if (!thread || query.error?.message === "403") return <div className="chat-load">{back}
    {query.isError ? <button onClick={() => query.refetch()}>{t("profile.error")} {t("browse.retry")}</button> : t("profile.loading")}
  </div>

  const { listing, other_participant: person, messages, match } = thread
  const name = person.display_name || t("profile.traveler_default")
  const submit = () => { if (draft.trim() && !send.isPending) send.mutate(draft.trim()) }
  return <section className="chat-room" aria-label={name}>
    <header>
      {back}
      {person.id ? <Link className="chat-person" to="/profile/$userId" params={{ userId: person.id }}>
        <Avatar person={person} /><strong>{name}</strong><IconChevronRight size={17} />
      </Link> : t("chat.gone")}
      {person.id && <Report target={person.id} name={name} thread={thread.id}/>}
    </header>
    <div className="chat-context">
      <Link to="/listings/$id" params={{ id: listing.id }} title={listing.title}>
        <strong>{listing.origin_city} → {listing.dest_city}</strong>
        <span>{listing.title}</span>
      </Link>
      <PlanActions key={match.stage + (match.plan_id || "")} thread={thread} />
    </div>
    <div role="log" aria-label={t("navigation.messages")} className="chat-log" ref={log}
      onScroll={e => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.clientHeight - el.scrollTop < 60
      }}>
      {!messages.length && <p>{t("chat.intro")}</p>}
      {messages.map((m, i) => {
        const mine = m.sender_id === user?.id
        const date = new Date(m.created_at)
        const day = i === 0 || new Date(messages[i-1].created_at).toDateString() !== date.toDateString()
        const event = m.is_system && !m.body.startsWith("plan:")
        return <div key={m.id}>
          {day && <p>{date.toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" })}</p>}
          {event ? <p>{textOf(m, t)}</p> :
            <div className="chat-message" data-mine={mine}>
              <div>{textOf(m, t)}</div>
              <time dateTime={m.created_at}>{date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}</time>
            </div>}
        </div>
      })}
    </div>
    {query.isError && <p role="alert">{t("chat.offline")}</p>}
    {send.isError && <p role="alert">{t("chat.failed")}</p>}
    {match.blocked ? <p className="chat-end">{t("mod.closed")}</p> : person.id && match.stage !== "completed" ? <form className="chat-composer" onSubmit={e => { e.preventDefault(); submit() }}>
      <textarea required rows={1} maxLength={1000} value={draft} readOnly={send.isPending}
        placeholder={t("chat.write")} aria-label={t("chat.write")} onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(pointer: coarse)").matches) {
            e.preventDefault()
            submit()
          }
        }} />
      <button className="browse-action" disabled={send.isPending || !draft.trim()} aria-label={t("chat.send")}><IconSend size={21} /></button>
    </form> : <p className="chat-end">{t("chat.archived")}</p>}
  </section>
}

function PlanActions({ thread }: { thread: Thread }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { match, id, other_participant } = thread
  const { stage, plan, plan_id, code_locked, is_me_courier: traveler } = match
  const [open, setOpen] = useState(stage === "in_transit")
  const [text, setText] = useState("")
  const [code, setCode] = useState("")
  const [reveal, setReveal] = useState(false)
  const [confirm, setConfirm] = useState<"cancel" | "handover" | null>(null)
  const action = useMutation({
    mutationFn: (verb: string) => {
      const params = new URLSearchParams({ thread_id: id, stage })
      if (plan_id) params.set("plan_id", plan_id)
      if (verb === "complete-with-code") return request("matches/" + verb, { thread_id: id, code })
      return request("matches/" + verb + "?" + params, verb === "propose" ? { text } : {})
    },
    onSuccess: () => { setConfirm(null); setCode("") },
    onSettled: async () => {
      for (const key of ["conversations", "matches", "listing", "listings", "my-listings", "profile-listings", "review-eligible"]) {
        void client.invalidateQueries({ queryKey: [key] })
      }
      await client.invalidateQueries({ queryKey: ["conversation", id] })
    },
  })
  const busy = action.isPending
  const toggle = () => { setOpen(!open); setConfirm(null); action.reset() }
  const button = (verb: string, label: string, primary = false) =>
    <button className={primary ? "browse-action" : "chat-link"} disabled={busy} onClick={() => action.mutate(verb)}>{t("chat." + label)}</button>

  if (stage === "closed") return <span>{t("chat.closed")}</span>
  if (stage === "completed") return <div className="chat-buttons">
    <strong>{t("chat.delivered")}</strong>
    {other_participant.id && <Link className="chat-link" to="/profile/$userId" params={{ userId: other_participant.id }}>{t("chat.reviews")}</Link>}
  </div>
  const safety = <p className="chat-safety">{t("chat.safety")}{" "}
    <Link to="/safety" target="_blank" rel="noopener" className="portami-link">{t("marketing.nav.trust")}</Link>
  </p>
  const show = open || stage === "proposed" || stage === "handed_over"
  return <>
    {stage !== "proposed" && stage !== "handed_over" &&
      <button className="chat-link" onClick={toggle} aria-expanded={open}>{t(open ? "chat.hide" : "chat." + stage)}</button>}
    {show && <div className="chat-plan">
      {stage === "none" ? <>
        <label>{t("chat.describe")}
          <textarea autoFocus maxLength={500} value={text} readOnly={busy} onChange={e => setText(e.target.value)} rows={2} placeholder={t("chat.example")} />
        </label>
        {safety}
        <button className="browse-action" disabled={!text.trim() || busy} onClick={() => action.mutate("propose")}>{t("chat.offer")}</button>
      </> : <>
        {stage !== "handed_over" && <p>{plan || t("chat.legacy")}</p>}
        {stage === "proposed" && safety}
        <div className="chat-buttons">
          {stage === "waiting" && button("cancel", "withdraw")}
          {stage === "proposed" && <>{button("confirm", "accept", true)}{button("cancel", "decline")}</>}
          {stage === "in_transit" && (confirm ? <>
            <p>{t(confirm === "cancel" ? "chat.cancelQuestion" : "chat.handoffQuestion")}</p>
            {button(confirm, "yes", true)}
            <button className="chat-link" onClick={() => setConfirm(null)}>{t("chat.back")}</button>
          </> : <>
            {traveler ? <button className="browse-action" onClick={() => setConfirm("handover")}>{t("chat.handoff")}</button> : <p>{t("chat.await")}</p>}
            <button className="chat-link" onClick={() => setConfirm("cancel")}>{t("chat.cancel")}</button>
          </>)}
          {stage === "handed_over" && (traveler ? code_locked ? <p>{t("chat.locked")}</p> :
            <form onSubmit={e => { e.preventDefault(); if (code.length === 6 && !busy) action.mutate("complete-with-code") }}>
              <label>{t("chat.enter")}<input inputMode="numeric" autoComplete="off" maxLength={6} value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, ""))} placeholder="000000" /></label>
              <button className="browse-action" disabled={code.length !== 6 || busy}>{t("chat.finish")}</button>
            </form> : <>
              <p>{t("chat.share")}</p>
              {code_locked ? <strong>{t("chat.reset")}</strong> :
                <button className="chat-link" onClick={() => setReveal(!reveal)}>{reveal ? <b>{match.handover_code}</b> : t("chat.reveal")}</button>}
              {button("regenerate-code", "newCode")}
            </>)}
        </div>
      </>}
      {action.isError && <p role="alert">{t(action.variables === "complete-with-code" && action.error.message === "400" ? "chat.wrong" : "chat.failed")}</p>}
    </div>}
  </>
}
