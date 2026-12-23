import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useAuth } from "@/lib/auth"
import { authedFetch } from "@/lib/session"
import { useTranslation } from "@/i18n/I18nContext"
import { reasons } from "@/components/Report"

interface Case {
  id: string; status: string; created_at: string; reason: string; details: string
  reporter_name: string; target_name: string; target_user_id: string | null
  listing_title: string; target_listing_id: string | null; target_thread_id: string | null
  is_hidden: boolean; is_banned: boolean
}

export function AdminPage() {
  const { user } = useAuth()
  const { t, language } = useTranslation()
  const client = useQueryClient()
  const [history, setHistory] = useState(false)
  const [notice, setNotice] = useState("")
  const reports = useQuery({
    queryKey: ["reports", user?.id], enabled: !!user?.isAdmin, staleTime: 0,
    queryFn: async () => {
      const response = await authedFetch("/api/reports")
      if (!response.ok) throw new Error()
      return response.json() as Promise<Case[]>
    },
  })
  const update = useMutation({
    mutationFn: async ({ id, status, action }: { id: string; status: string; action?: string }) => {
      const res = await authedFetch("/api/reports/" + id, { method: "PATCH", body: JSON.stringify({ status, action }) })
      if (!res.ok) throw new Error()
    },
    onSuccess: async () => {
      await client.invalidateQueries()
      setNotice(t("mod.updated"))
    },
  })
  if (!user?.isAdmin) return <h1>{t("errors.403_title")}</h1>
  const rows = reports.data ?? []
  const open = rows.filter(row => row.status === "open").length
  const visible = rows.filter(row => (row.status !== "open") === history)
  return <>
    <title>{t("mod.title") + " · Portami"}</title>
    <h1>{t("mod.title")}</h1>
    <div className="work-tabs">
      {[false,true].map(past => <button key={String(past)} aria-pressed={history === past}
        onClick={() => { setHistory(past); setNotice("") }}>
        {t(past ? "post.history" : "mod.open")} <span>{past ? rows.length - open : open}</span>
      </button>)}
    </div>
    {notice && <p role="status">{notice}</p>}
    {update.isError && <p role="alert">{t("post.failed")}</p>}
    {reports.isError ? <button onClick={() => reports.refetch()}>{t("browse.retry")}</button> :
      reports.isPending ? <p>{t("profile.loading")}</p> : !visible.length && <p className="work-empty">{t("mod.empty")}</p>}
    {visible.map(row => {
      const reason = reasons.indexOf(row.reason)
      const act = (key: string, status = "reviewed", action?: string) =>
        <button className={action ? "portami-link" : ""} disabled={update.isPending} onClick={() => {
          if (action && !window.confirm(t("mod." + key) + " · " + (action === "hide" || action === "restore" ? row.listing_title : row.target_name) + "?")) return
          setNotice("")
          update.mutate({ id: row.id, status, action })
        }}>{t("mod." + key)}</button>
      const listing = row.is_hidden ? "restore" : "hide"
      const account = row.is_banned ? "reinstate" : "suspend"
      return <article className="mod-case" key={row.id}>
        <small>{new Date(row.created_at).toLocaleDateString(language)} · {row.reporter_name} · {t(row.status === "open" ? "mod.new" : "mod." + row.status)}</small>
        <h2>{reason < 0 ? row.reason : t("profile.reasons." + reason)}</h2>
        <p>{row.target_thread_id && t("mod.conversation") + " · "}
          {row.target_user_id && !row.is_banned ? <Link className="portami-link" to="/profile/$userId" params={{ userId: row.target_user_id }}>{row.target_name}</Link> : row.target_name || t("chat.gone")}
          {row.target_listing_id && <> · {row.is_hidden || row.is_banned ? row.listing_title :
            <Link className="portami-link" to="/listings/$id" params={{ id: row.target_listing_id }}>{row.listing_title}</Link>}</>}
        </p>
        {row.details && <blockquote>{row.details}</blockquote>}
        <div className="work-actions">
          {history ? act("reopen","open") : <>{act("review")}{act("dismiss","dismissed")}</>}
          {row.target_listing_id && act(listing, "reviewed", listing)}
          {row.target_user_id && row.target_user_id !== user.id && act(account, "reviewed", account)}
        </div>
      </article>
    })}
  </>
}
