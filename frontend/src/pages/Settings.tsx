import { useState, type FormEvent, type ChangeEvent } from "react"
import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { IconChevronDown } from "@tabler/icons-react"
import { PortamiPage } from "@/components/Portami"
import { authedFetch } from "@/lib/session"
import { compressAvatar } from "@/lib/images"
import { useAuth } from "@/lib/auth"
import { useTranslation } from "@/i18n/I18nContext"
import "./Workspace.css"

async function api<T>(path: string, method = "GET", data?: object) {
  const response = await authedFetch("/api/" + path, {
    method, body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json() as Promise<T>
}

interface Profile { display_name: string; bio: string; city: string; country: string }
interface Preferences { messages: boolean; plans: boolean; available: boolean }

export function SettingsPage() {
  const { user, refreshProfile, signOut } = useAuth()
  const { t, language } = useTranslation()
  const profile = useQuery({ queryKey: ["settings", user?.id], queryFn: () => api<Profile>("profiles/me") })
  const alerts = useQuery({ queryKey: ["preferences", user?.id], queryFn: () => api<Preferences>("auth/notifications") })
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState({ area: "", key: "", ok: false })

  async function run(area: string, fn: () => Promise<void>) {
    if (busy) return
    setBusy(area)
    setNotice({ area, key: "", ok: false })
    try {
      await fn()
      setNotice({ area, key: "prefs.saved", ok: true })
    } catch (e) {
      const code = e instanceof Error ? e.message : ""
      const key = code === "429" ? "auth.limit" : code === "409" ? "prefs.active" :
        area === "photo" ? "prefs.badPhoto" : code === "match" ? "settings.passwords_do_not_match" :
        code === "400" ? "prefs.wrong" : "post.failed"
      setNotice({ area, key, ok: false })
    } finally { setBusy("") }
  }

  function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    void run("photo", async () => {
      if (file.size > 10 * 1024 * 1024 || !["image/png","image/jpeg","image/webp"].includes(file.type)) throw new Error()
      const data = new FormData()
      data.append("file", await compressAvatar(file), "avatar.jpg")
      await api("files/avatars", "POST", data)
      await refreshProfile()
    })
  }

  function submit(area: string) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      const form = e.currentTarget
      const fields = Object.fromEntries(new FormData(form))
      void run(area, async () => {
        if (area === "profile") {
          await api("profiles/me", "PATCH", Object.fromEntries(Object.entries(fields).map(([k,v]) => [k, String(v).trim()])))
          await Promise.all([profile.refetch(), refreshProfile()])
        } else if (area === "alerts") {
          await api("auth/notifications", "PUT", { messages: !!fields.messages, plans: !!fields.plans, language })
          await alerts.refetch()
        } else if (area === "password") {
          if (fields.new_password !== fields.repeat) throw new Error("match")
          await api("auth/password", "PATCH", { old_password: fields.old_password, new_password: fields.new_password })
          form.reset()
        } else {
          await api("auth/account", "DELETE", fields)
          await signOut()
        }
      })
    }
  }
  const status = (area: string) => notice.area === area && notice.key &&
    <p role={notice.ok ? "status" : "alert"}>{t(notice.key)}</p>
  const save = (area: string) => <div className="work-actions">
    <button className="browse-action" disabled={!!busy}>{t(busy === area ? "post.saving" : "post.save")}</button>
    {status(area)}
  </div>
  const p = profile.data
  const a = alerts.data
  if (!user) return null
  return <PortamiPage page="settings">
    <title>{t("navigation.settings") + " · Portami"}</title>
    <main className="work form-page prefs">
      <div className="work-head">
        <h1>{t("navigation.settings")}</h1>
        <Link className="portami-link" to="/profile/$userId" params={{ userId: user.id }}>{t("prefs.view")}</Link>
      </div>
      <section>
        <h2>{t("prefs.public")}</h2>
        {profile.isError ? <button onClick={() => profile.refetch()}>{t("profile.error")} {t("browse.retry")}</button> : !p ?
          <p>{t("profile.loading")}</p> : <form onSubmit={submit("profile")}>
          <div className="work-actions">
            <span className="prefs-face">{user.avatarUrl ? <img alt="" src={user.avatarUrl}/> : user.displayName.slice(0,1).toUpperCase()}</span>
            <label className="work-outline">{t(busy === "photo" ? "settings.uploading" : "prefs.photo")}
              <input className="sr-only" disabled={!!busy} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload}/>
            </label>
            {status("photo")}
          </div>
          <label>{t("settings.display_name")}<input name="display_name" required pattern=".*\S.*" defaultValue={p.display_name || ""} maxLength={40}/></label>
          <div className="work-pair">
            <label>{t("prefs.city")}<input name="city" maxLength={100} defaultValue={p.city || ""}/></label>
            <label>{t("post.country")}<input name="country" maxLength={100} defaultValue={p.country || ""}/></label>
          </div>
          <label>{t("settings.bio_label")}<textarea name="bio" rows={3} maxLength={300} defaultValue={p.bio || ""} placeholder={t("prefs.bio")}/></label>
          {save("profile")}
        </form>}
      </section>
      <section>
        <h2>{t("prefs.alerts")}</h2>
        {alerts.isError ? <button onClick={() => alerts.refetch()}>{t("profile.error")} {t("browse.retry")}</button> :
          a ? <form onSubmit={submit("alerts")}>
            <p>{user.email}</p>
            {(["messages", "plans"] as const).map(key => <label className="work-check" key={key}>
              <input type="checkbox" name={key} defaultChecked={a[key]}/>{t("prefs." + key)}
            </label>)}
            {!a.available && <small>{t("prefs.offline")}</small>}
            {save("alerts")}
          </form> : <p>{t("profile.loading")}</p>}
      </section>
      <section>
        <h2>{t("prefs.account")}</h2>
        <details>
          <summary>{t("settings.change_password")} <IconChevronDown size={19}/></summary>
          <form onSubmit={submit("password")}>
            <label>{t("settings.current_password")}<input name="old_password" type="password" autoComplete="current-password" required/></label>
            <label>{t("settings.new_password")}<input name="new_password" type="password" minLength={8} maxLength={1024} autoComplete="new-password" required/></label>
            <label>{t("settings.confirm_new_password")}<input name="repeat" type="password" autoComplete="new-password" required/></label>
            {save("password")}
          </form>
        </details>
        <button className="prefs-exit" onClick={signOut}>{t("common.sign_out")}</button>
        <details className="prefs-delete">
          <summary>{t("prefs.delete")} <IconChevronDown size={19}/></summary>
          <form onSubmit={submit("delete")}>
            <p>{t("prefs.warning")}</p>
            <label>{t("settings.current_password")}<input name="password" type="password" autoComplete="current-password" required/></label>
            <label className="work-check"><input type="checkbox" required/>{t("prefs.consent")}</label>
            <div><button className="browse-action" disabled={!!busy}>{t("prefs.delete")}</button></div>
            {status("delete")}
          </form>
        </details>
      </section>
    </main>
  </PortamiPage>
}
