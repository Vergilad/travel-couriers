import * as React from "react"
import { useTranslation } from "@/i18n/I18nContext"

/** Viactor crash page: sharp manifest box, two ways out. */
function Fallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="manifest">
      <section className="manifest-field" style={{ textAlign: "left" }}>
        <h2 className="field-caption" style={{ margin: 0, color: "var(--destructive)" }}>
          {t("error_boundary.title")}
        </h2>
        <p className="copy ink-dim" style={{ marginTop: 12, maxWidth: "62ch" }}>
          {t("error_boundary.message")}
        </p>
        <div style={{ display: "flex", gap: 12, marginTop: 20, flexWrap: "wrap" }}>
          <button type="button" onClick={onRetry} className="btn btn--plain press">
            {t("error_boundary.retry")}
          </button>
          <button
            type="button"
            onClick={() => { window.location.href = "/browse" }}
            className="btn btn--primary press"
          >
            {t("error_boundary.browse")}
          </button>
        </div>
      </section>
    </div>
  )
}

interface BoundaryState {
  crashed: boolean
}

/**
 * Catches render crashes below it and shows the Fallback instead of a blank
 * page. Class component on purpose: function components cannot be error
 * boundaries. Mounted inside I18nProvider so the fallback speaks the
 * user's language. Browse uses a full reload: guaranteed fresh state.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { crashed: false }

  static getDerivedStateFromError(): BoundaryState {
    return { crashed: true }
  }

  componentDidCatch(error: unknown): void {
    console.error("Viactor render crash:", error)
  }

  render(): React.ReactNode {
    if (this.state.crashed) {
      return <Fallback onRetry={() => this.setState({ crashed: false })} />
    }
    return this.props.children
  }
}
