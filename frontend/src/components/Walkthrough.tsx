import { useLayoutEffect, useRef } from "react"
import { Link } from "@tanstack/react-router"
import {
  IconArrowRight, IconArrowsExchange2, IconCalendar, IconChecks, IconMessageCircle,
  IconPlayerPauseFilled, IconPlayerPlayFilled, IconRefresh, IconSearch,
} from "@tabler/icons-react"
import { useTranslation } from "@/i18n/I18nContext"
import { connectWalkthrough } from "./demoClock"
import "./Walkthrough.css"

export function HowItWorks() {
  const { t } = useTranslation()
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => connectWalkthrough(root.current!, t), [t])

  return (
    <section id="how" className="home-how" ref={root}>
      <div className="route-wrap">
        <div>
          <h2>{t("marketing.nav.how")}</h2>
          <nav aria-label={t("home.show")}>
            {[IconSearch, IconMessageCircle, IconChecks].map((Icon, i) =>
              <button key={i}>
                <span><Icon size={22} /></span>
                <span><strong><span>{t("home.step" + (i + 1))}</span><span>{t("demo.step" + i)}</span></strong><small>{t("home.help" + (i + 1))}</small></span>
              </button>
            )}
          </nav>
        </div>
        <div className="demo-player" role="group" aria-label={t("demo.title")}>
          <div className="screen" aria-hidden="true">
            <div className="surface">
              <div className="form">
                <div className="city"><i /><span className="fieldname">{t("browse.from")}</span></div>
                <div className="city"><span className="fieldname">{t("browse.to")}</span></div>
                <div className="date"><IconCalendar size={21} /><span className="fieldname">{t("browse.date")}</span></div>
                <span className="exchange"><IconArrowsExchange2 style={{ transform: "rotate(90deg)" }} /></span>
              </div>
              <span className="value" data-placeholder={t("browse.origin")} />
              <span className="value" data-placeholder={t("browse.destination")} />
              <span className="value" data-placeholder={t("browse.anyDate")} />
              <div className="button find"><IconSearch />{t("home.find")}</div>
              <div className="compact"><b>Guadalajara</b><IconArrowRight /><b>Chicago</b><b>{t("home.sampleDate")}</b></div>
              <div className="match">{t("demo.match")}</div>
              <div className="person">
                <span className="avatar">SM</span>
                <div><div className="name">Sofía M.</div><div className="fit">{t("demo.room")}</div></div>
              </div>
              <div className="button message"><IconMessageCircle />{t("demo.message")}</div>
              <div className="chat">
                <div className="bubble you">{t("home.question")}</div>
                <div className="bubble reply">{t("home.reply")}</div>
              </div>
              <div className="button confirm">{t("demo.confirm")}</div>
              <div className="status"><IconChecks />{t("demo.paired")}</div>
              <div className="recv">
                <div className="change">Chicago<i />{t("demo.arrival")}</div>
                <div className="handoff">
                  <div className="code-title">{t("home.handoff")}</div>
                  <div className="code">{Array.from({ length: 6 }, (_, i) => <i key={i}><b /></i>)}</div>
                </div>
                <div className="received">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m4 12 5 5L20 6" pathLength="1" strokeDasharray="1" /></svg>
                  <strong>{t("demo.received")}</strong>
                </div>
              </div>
            </div>
          </div>
          <div className="transport">
            <button className="toggle"><IconPlayerPlayFilled /><IconPlayerPauseFilled /></button>
            <div className="track">
              <span />
              <input type="range" min="0" max="7900" step="10" defaultValue="0" aria-label={t("demo.position")} />
            </div>
            <output aria-live="off" />
            <button className="again" aria-label={t("demo.replay")}><IconRefresh /></button>
          </div>
          <div className="manual" hidden>
            <button className="prev">{t("browse.previous")}</button>
            <span className="count" />
            <button className="next" />
          </div>
          <div className="sr-only narration" role="status" />
        </div>
        <p>{t("home.travel")} <Link className="portami-link" to="/browse" search={{ kind: "need" }}>{t("home.requests")} <IconArrowRight size={18} /></Link></p>
      </div>
    </section>
  )
}
