import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { IconDots, IconX } from "@tabler/icons-react"
import { useTranslation } from "@/i18n/I18nContext"
import { useAuth } from "@/lib/auth"
import { authedFetch } from "@/lib/session"
import "../pages/Workspace.css"
import "./Report.css"

export const reasons = ["Fraud or scam", "Dangerous or illegal items", "Harassment or threats",
  "No-show / didn't deliver", "Fake profile", "Other"]

export function useBlocked(target: string) {
  const { user } = useAuth()
  const list = useQuery({
    queryKey: ["blocks", user?.id], enabled: !!user && target !== user.id,
    queryFn: async () => {
      const res = await authedFetch("/api/reports/blocks")
      if (!res.ok) throw new Error()
      return res.json() as Promise<string[]>
    },
  })
  return { blocked: list.data?.includes(target), ready: list.isSuccess }
}

export function Report({ target, name, listing, thread }: {
  target: string; name: string; listing?: string; thread?: string
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const client = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const { blocked, ready } = useBlocked(target)
  const [done, setDone] = useState("")
  const title = t(listing ? "mod.listing" : thread ? "mod.chat" : "profile.report")
  const action = useMutation({
    mutationFn: async (fields?: FormData) => {
      const res = fields ? await authedFetch("/api/reports", {
        method: "POST", body: JSON.stringify({
          target_user_id: target, target_thread_id: thread, target_listing_id: listing,
          reason: fields.get("reason"), details: fields.get("details"),
        }),
      }) : await authedFetch("/api/reports/blocks/" + target, { method: blocked ? "DELETE" : "PUT" })
      if (!res.ok) throw new Error(String(res.status))
      return fields ? "profile.reported" : blocked ? "mod.unblocked" : "mod.blocked"
    },
    onSuccess: async key => {
      setDone(key)
      await Promise.all(["blocks", "conversation", "matches", "reports"].map(key => client.invalidateQueries({ queryKey: [key] })))
    },
  })
  if (!user || user.id === target) return null
  return <>
    <button className="report-trigger" aria-label={title} onClick={() => {
      setDone("")
      action.reset()
      dialog.current?.querySelector("form")?.reset()
      dialog.current?.showModal()
    }}>{thread ? <IconDots /> : title}</button>
    <dialog ref={dialog} className="work report-dialog" aria-label={title}>
      <div className="work-head">
        <h2>{listing ? title : t("mod.chat")}</h2>
        <button aria-label={t("marketing.nav.close")} onClick={() => dialog.current?.close()}><IconX/></button>
      </div>
      <p>{name}</p>
      {done && <p role="status">{t(done)}</p>}
      {action.isError && <p role="alert">{t(action.error.message === "429" ? "auth.limit" : "post.failed")}</p>}
      <form hidden={done === "profile.reported"} onSubmit={e => {
        e.preventDefault()
        action.mutate(new FormData(e.currentTarget))
      }}>
        <label>{t("profile.reason")}
          <select name="reason" required defaultValue="">
            <option value="" disabled>{t("profile.select_reason")}</option>
            {reasons.map((r,i) => <option key={r} value={r}>{t("profile.reasons." + i)}</option>)}
          </select>
        </label>
        <label>{t("profile.details_optional")}
          <textarea name="details" rows={3} maxLength={500} placeholder={t("profile.describe_what_happened")} />
        </label>
        <div><button className="browse-action" disabled={action.isPending}>{t("profile.submit_report")}</button></div>
      </form>
      <div className="report-block">
        <p>{t("mod.explain")}</p>
        <button className="portami-link" disabled={!ready || action.isPending} onClick={() => action.mutate(undefined)}>
          {t(blocked ? "mod.unblock" : "mod.block")}
        </button>
      </div>
    </dialog>
  </>
}
