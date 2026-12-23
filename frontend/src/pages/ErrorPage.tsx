import { Link } from "@tanstack/react-router";

import { useTranslation } from "@/i18n/I18nContext";
import { PortamiPage } from "@/components/Portami"
import "./Workspace.css"

function getStatus(error: unknown): number {
  if (error && typeof error === "object") {
    const value = error as { status?: unknown; statusCode?: unknown };
    if (typeof value.status === "number") return value.status;
    if (typeof value.statusCode === "number") return value.statusCode;
  }
  return error ? 500 : 404;
}

function errorCopy(status: number) {
  if (status === 400) return ["400_title", "400_body"] as const;
  if (status === 401) return ["401_title", "401_body"] as const;
  if (status === 403) return ["403_title", "403_body"] as const;
  if (status === 500) return ["500_title", "500_body"] as const;
  if (status === 404) return ["404_title", "404_body"] as const;
  return ["default_title", "default_body"] as const;
}

/** Shared error surface for router errors, unknown routes and failed requests. */
export function ErrorPage(props: { error?: unknown; reset?: () => void; [key: string]: unknown } = {}) {
  const { t } = useTranslation();
  const { error, reset } = props;
  const status = getStatus(error);
  const [titleKey, bodyKey] = errorCopy(status);

  return <PortamiPage page="error">
    <title>{t(`errors.${titleKey}`) + " · Portami"}</title>
    <main className="work form-page">
      <p>{status}</p>
      <h1>{t(`errors.${titleKey}`)}</h1>
      <p>{t(`errors.${bodyKey}`)}</p>
      <div className="work-actions" style={{ marginTop: 24 }}>
        {reset && <button className="browse-action" onClick={reset}>{t("errors.try_again")}</button>}
        <Link className={reset ? "" : "browse-action"} to="/">{t("errors.back_home")}</Link>
        <Link to="/browse">{t("browse.title")}</Link>
      </div>
    </main>
  </PortamiPage>
}
