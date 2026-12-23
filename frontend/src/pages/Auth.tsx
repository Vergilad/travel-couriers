import { useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { IconEye, IconEyeOff } from "@tabler/icons-react"
import { PortamiPage } from "@/components/Portami"
import { authedFetch } from "@/lib/session"
import { useAuth } from "@/lib/auth"
import type { BrowseFilters } from "@/lib/browse"
import { useTranslation } from "@/i18n/I18nContext"
import "./Account.css"

interface AuthPageProps {
  mode: "signin" | "signup"
  redirect?: string
  filters: BrowseFilters
}

export function AuthPage({ mode, filters, redirect }: AuthPageProps) {
  const { t } = useTranslation()
  const { signedIn } = useAuth()
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const join = mode === "signup"
  const title = t(join ? "auth.headline_signup" : "auth.headline_signin")

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const body = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    setError("")
    try {
      const res = await authedFetch("/api/auth/" + mode, { method: "POST", body: JSON.stringify(body) })
      if (!res.ok) {
        setError(({ 401: "invalid", 409: "duplicate", 422: "check", 429: "limit" } as Record<number, string>)[res.status] || "something_went_wrong")
        return
      }
      signedIn(await res.json())
    } catch {
      setError("something_went_wrong")
    } finally {
      setBusy(false)
    }
  }

  return <PortamiPage page="auth" filters={filters}>
    <title>{title + " · Portami"}</title>
    <main className="account-entry">
      <form onSubmit={submit} aria-busy={busy}>
        <h1>{title}</h1>
        <p>{t(join ? "auth.sub_signup" : "auth.sub_signin")}</p>
        {join && <label>{t("auth.name")}
          <input name="display_name" autoComplete="nickname" maxLength={40} required pattern=".*\S.*" />
        </label>}
        <label>{t("auth.email_label")}
          <input type="email" name="email" autoComplete="username" maxLength={254} required />
        </label>
        <div>
          <label htmlFor="password">{t("auth.password_label")}</label>
          <div className="password-field">
            <input id="password" type={visible ? "text" : "password"} name="password"
              required minLength={join ? 8 : undefined} maxLength={1024}
              autoComplete={join ? "new-password" : "current-password"} aria-describedby={join ? "hint" : undefined} />
            <button type="button" onClick={() => setVisible(!visible)} aria-label={t(visible ? "auth.hide" : "auth.show")}>
              {visible ? <IconEyeOff size={21} /> : <IconEye size={21} />}
            </button>
          </div>
          {join ? <small id="hint">{t("auth.hint")}</small> : <small><Link to="/forgot-password">{t("prefs.forgot")}</Link></small>}
        </div>
        {error && <p role="alert">{t("auth." + error)}</p>}
        <button className="browse-action" disabled={busy}>
          {t(join ? busy ? "auth.joining" : "auth.submit_signup" : busy ? "auth.signing_in" : "auth.submit_signin")}
        </button>
        <p>{t(join ? "auth.switch_to_signin_q" : "auth.switch_to_signup_q")}{" "}
          <Link disabled={busy} to="/auth" search={{ ...filters, redirect, mode: join ? "signin" : "signup" }}>
            {t(join ? "auth.submit_signin" : "auth.submit_signup")}
          </Link>
        </p>
      </form>
    </main>
  </PortamiPage>
}
