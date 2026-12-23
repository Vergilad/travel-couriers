import { useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { PortamiPage } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { authedFetch } from "@/lib/session"
import "./Account.css"

export function Recovery({ reset = false }: { reset?: boolean }) {
  const { t, language } = useTranslation()
  const [token] = useState(() => window.location.hash.slice(1))
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const bad = reset && (!token || error === "prefs.invalid")
  const title = t(bad ? "prefs.invalid" : done ? reset ? "prefs.changed" : "prefs.check" : reset ? "prefs.new" : "prefs.reset")

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    if (reset && fields.password !== fields.repeat) return setError("settings.passwords_do_not_match")
    setBusy(true)
    setError("")
    try {
      const res = await authedFetch("/api/auth/" + (reset ? "reset-password" : "forgot-password"), {
        method: "POST", body: JSON.stringify(reset ? { token, password: fields.password } : { email: fields.email, language }),
      })
      if (res.ok) {
        if (reset) history.replaceState(history.state, "", location.pathname)
        setDone(true)
      } else setError(res.status === 503 ? "prefs.missing" : res.status === 429 ? "auth.limit" :
        reset ? "prefs.invalid" : "auth.check")
    } catch { setError("auth.something_went_wrong") }
    finally { setBusy(false) }
  }
  return <PortamiPage page="auth">
    <title>{title + " · Portami"}</title>
    <main className="account-entry">
      <form onSubmit={submit}>
        <h1>{title}</h1>
        {bad ? <Link to="/forgot-password">{t("prefs.send")}</Link> : done ?
          <p role="status">{t(reset ? "prefs.signAgain" : "prefs.sent")}</p> : <>
            <p>{t(reset ? "auth.hint" : "prefs.help")}</p>
            {reset ? <>
              <label>{t("settings.new_password")}<input type="password" autoComplete="new-password" name="password" minLength={8} maxLength={1024} required/></label>
              <label>{t("settings.confirm_new_password")}<input type="password" autoComplete="new-password" name="repeat" required/></label>
            </> : <label>{t("auth.email_label")}<input type="email" autoComplete="email" name="email" required maxLength={254}/></label>}
            {error && <p role="alert">{t(error)}</p>}
            <button className="browse-action" disabled={busy}>{t(reset ? "prefs.reset" : "prefs.send")}</button>
          </>}
        <p><a href="/auth?mode=signin">{t("auth.submit_signin")}</a></p>
      </form>
    </main>
  </PortamiPage>
}
