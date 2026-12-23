import { IconChevronDown } from "@tabler/icons-react"
import { PortamiPage } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import "./Workspace.css"

export function FAQ() {
  const { t } = useTranslation()
  return <PortamiPage page="faq">
    <title>{t("faq.heading") + " · Portami"}</title>
    <main className="work form-page prefs">
      <h1 className="work-head">{t("faq.heading")}</h1>
      {["find", "agree", "pay", "expire", "code"].map(key =>
        <details key={key}>
          <summary>{t("faq." + key)} <IconChevronDown size={19}/></summary>
          <p>{t("faq." + key + "Text")}</p>
        </details>
      )}
    </main>
  </PortamiPage>
}
