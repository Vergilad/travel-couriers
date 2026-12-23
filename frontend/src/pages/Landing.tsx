import { HowItWorks } from "@/components/Walkthrough"
import { Link, useLocation } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import {
  IconArrowLeft, IconArrowRight, IconArrowUp, IconShieldCheck,
} from "@tabler/icons-react"

import { PortamiPage, RouteRow, RouteSearch } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { searchListings } from "@/lib/browse"
import "./Landing.css"

const trips = { kind: "carry" } as const

function OpenTrips() {
  const { t } = useTranslation()
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ["listings", "browse", trips],
    queryFn: ({ signal }) => searchListings(trips, signal),
  })
  return (
    <section className="route-wrap home-trips">
      <div className="home-row">
        <h2>{t("home.trips")}</h2>
        <Link className="portami-link" to="/browse" search={trips}>{t("home.all")} <IconArrowRight size={20} /></Link>
      </div>
      {isPending && <p role="status">{t("browse.loading")}</p>}
      {isError && <p role="alert">{t("browse.failed")} <button className="portami-link" onClick={() => refetch()}>{t("browse.retry")}</button></p>}
      {data && !isError && data.rows.slice(0, 3).map(row => <RouteRow key={row.id} row={row} filters={trips} />)}
      <div className="route-alternative">
        {data?.rows.length === 0 ? t("home.empty") : t("browse.noRoute")}
        <Link to="/need/new">{t("browse.postRequest")} <IconArrowRight size={18} /></Link>
      </div>
    </section>
  )
}

export function LandingPage() {
  const { t } = useTranslation()
  return (
    <PortamiPage page="home">
      <title>{`Portami · ${t("home.find")}`}</title>
      <main>
        <div className="route-hero">
          <div className="route-wrap">
            <div className="home-intro">
              <h1>{t("home.title")}<br />{t("home.second")}</h1>
              <div className="home-art" aria-hidden>
                <svg viewBox="0 0 426 284">
                  <path d="M51 213 C61 181 278 175 366 205 C411 220 403 247 365 259 C332 269 315 282 265 279 C214 275 188 277 132 265 C92 256 37 243 51 213 Z" />
                  <path d="M58 217 C94 190 266 196 376 212 C378 235 347 249 327 261 C298 280 277 279 238 274 L193 268 Q161 277 132 258 C86 248 57 234 58 217 Z" />
                </svg>
                <img src="/images/weekender.webp" width="600" height="400" alt="" />
              </div>
              <p>{t("home.subtitle")}</p>
            </div>
            <RouteSearch filters={trips} home />
          </div>
        </div>
        <OpenTrips />
        <HowItWorks />
        <section className="home-safe route-wrap">
          <IconShieldCheck size={44} />
          <h2>{t("home.before")}</h2>
          <p>{t("home.beforeText")}</p>
          <Link className="portami-link" to="/safety">{t("guide.title")} <IconArrowRight size={20} /></Link>
        </section>
      </main>
    </PortamiPage>
  )
}

const topics = ["role", "borders", "carrying", "sending", "receiving", "concerns"]

export function SafetyPage() {
  const { t } = useTranslation()
  const active = useLocation({ select: location => location.hash })
  return (
    <PortamiPage page="safety">
      <title>{`${t("guide.title")} · Portami`}</title>
      <main>
        <div className="route-hero">
          <div className="route-wrap guide-lead">
            <Link to="/" className="portami-link"><IconArrowLeft size={20} /> {t("guide.back")}</Link>
            <h1>{t("guide.title")}</h1>
            <p>{t("guide.intro")}</p>
            <img src="/images/safety-tag.webp" width="768" height="512" alt="" />
          </div>
        </div>
        <div className="route-wrap guide-layout">
          <nav aria-label={t("guide.topics")}>
            {topics.map(key => (
              <Link to="/safety" hash={key} key={key} aria-current={active === key ? "location" : undefined}
                activeOptions={{ includeHash: true }}>
                {t("guide." + key)}
              </Link>
            ))}
          </nav>
          <article>
            {topics.map(key => <section id={key} key={key}>
              <h2>{t("guide." + key)}</h2>
              <p>{t("guide." + key + "Text")}</p>
            </section>)}
            <a className="portami-link" href="#top">{t("home.top")} <IconArrowUp size={18} /></a>
          </article>
        </div>
      </main>
    </PortamiPage>
  )
}
