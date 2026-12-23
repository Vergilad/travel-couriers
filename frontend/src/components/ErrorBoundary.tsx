import * as React from "react"
import { useTranslation } from "@/i18n/I18nContext"

function Fallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return <div className="portami">
    <main className="work form-page">
      <h1>{t("errors.500_title")}</h1>
      <p>{t("errors.500_body")}</p>
      <div className="work-actions" style={{ marginTop: 20 }}>
        <button type="button" onClick={onRetry} className="browse-action">{t("errors.try_again")}</button>
        <a href="/browse">{t("browse.title")}</a>
      </div>
    </main>
  </div>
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
    console.error("Portami render crash:", error)
  }

  render(): React.ReactNode {
    if (this.state.crashed) {
      return <Fallback onRetry={() => this.setState({ crashed: false })} />
    }
    return this.props.children
  }
}
