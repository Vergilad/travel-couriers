import { useRef, useState, type ReactNode } from "react"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import {
  IconChevronDown, IconArrowRight, IconArrowsExchange, IconCalendar, IconChevronRight, IconMenu2,
  IconMoon, IconPackage, IconRoute, IconSearch, IconSun, IconX,
} from "@tabler/icons-react"
import { CityAutocomplete } from "@/components/CityAutocomplete"
import { AccountMenu } from "@/components/AccountMenu"
import { useColorMode } from "@/hooks/use-color-mode"
import { useTranslation } from "@/i18n/I18nContext"
import { useAuth } from "@/lib/auth"
import { isPastListing, type BrowseFilters } from "@/lib/browse"
import { formatListingDate, formatPrice } from "@/lib/listings"
import type { Listing } from "@/types/listing"
import "./Portami.css"

export function Wordmark() {
  return (
    <Link to="/" className="route-logo" onClick={() => window.scrollTo(0, 0)}>
      <svg viewBox="0 0 28 32" width="27" height="31" aria-hidden>
        <path d="M4 29V13a10 10 0 1 1 10 10h-3V13a3.3 3.3 0 1 1 3.3 3.3" fill="none" stroke="currentColor" strokeWidth="3.1" strokeLinecap="round" />
      </svg>portami
    </Link>
  )
}

export function PortamiPage({ children, page, filters = {} }: {
  children: ReactNode
  page: "home" | "browse" | "safety" | "listing" | "auth" | "profile" | "messages" | "routes" | "post" | "settings" | "admin" | "error" | "faq"
  filters?: BrowseFilters
}) {
  const { language, setLanguage, t } = useTranslation()
  const { mode, toggle } = useColorMode()
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLButtonElement>(null)
  const redirect = useLocation({ select: location => location.pathname })

  return (
    <div className="portami" data-mode={mode} lang={language} id="top">
      <div className="route-mast">
        <header className="route-wrap" onKeyDown={e => {
          if (e.key === "Escape" && open) { setOpen(false); menu.current?.focus() }
        }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
          <Wordmark />
          <button type="button" className="route-theme" onClick={toggle}
            aria-label={t(mode === "dark" ? "marketing.nav.mode_light" : "marketing.nav.mode_dark")}>
            {mode === "dark" ? <IconSun size={22} /> : <IconMoon size={22} />}
          </button>
          {user && <AccountMenu />}
          <Link to="/carry/new" search={filters} className="browse-action" aria-label={t("browse.postTrip")}>
            <span className="post-label">{t("browse.postTrip")}</span>
            <span className="post-short">+ {t("home.postShort")}</span>
          </Link>
          <button className="route-menu" ref={menu} aria-label={t(open ? "marketing.nav.close" : "marketing.nav.menu")}
            aria-expanded={open} aria-controls="portami-menu" onClick={() => setOpen(!open)}>
            {open ? <IconX /> : <IconMenu2 />}
          </button>
          <nav id="portami-menu" data-open={open} onClick={() => setOpen(false)}>
            {page === "browse" || page === "listing" ? <Link to="/need/new" search={filters}>{t("browse.postRequest")}</Link>
              : <Link to="/browse" search={{ kind: "need" }}>{t("home.requests")}</Link>}
            <Link to="/" hash="how">{t("marketing.nav.how")}</Link>
            {page !== "safety" ? <Link to="/safety">{t("marketing.nav.trust")}</Link>
              : <Link to="/browse">{t("browse.title")}</Link>}
            <button onClick={() => setLanguage(language === "en" ? "ru" : "en")} aria-label={t("browse.toggle")}>
              {language === "en" ? "RU" : "EN"}
            </button>
            <button className="menu-theme" onClick={toggle}>
              {mode === "dark" ? <IconSun size={21} /> : <IconMoon size={21} />}
              {t(mode === "dark" ? "marketing.nav.mode_light" : "marketing.nav.mode_dark")}
            </button>
            {!user && page !== "auth" && <Link to="/auth" search={{ ...filters, mode: "signin", redirect }}>{t("browse.login")}</Link>}
          </nav>
        </header>
      </div>
      {children}
      {page !== "messages" && <footer className="route-footer route-wrap">
        <Wordmark />
        <Link to="/browse">{t("browse.title")}</Link>
        <Link to="/" hash="how">{t("marketing.nav.how")}</Link>
        <Link to="/safety">{t("marketing.nav.trust")}</Link>
        <Link to="/faq">{t("faq.title")}</Link>
        <a href="#top">{t("home.top")}</a>
      </footer>}
    </div>
  )
}

export function RouteSearch({ filters, home = false }: { filters: BrowseFilters; home?: boolean }) {
  const { language, t } = useTranslation()
  const navigate = useNavigate()
  const [origin, setOrigin] = useState(filters.origin_city ?? "")
  const [dest, setDest] = useState(filters.dest_city ?? "")
  const [day, setDay] = useState(filters.date ?? "")

  return (
    <form className="route-search" role="search" aria-label={t("browse.title")} onSubmit={event => {
      event.preventDefault()
      navigate({ to: "/browse", search: {
        ...filters, page: undefined, origin_city: origin.trim() || undefined,
        dest_city: dest.trim() || undefined, date: day || undefined,
      } })
    }}>
      <div className="route-fields">
        <div className="route-city">
          <CityAutocomplete label={t("browse.from")} placeholder={t("browse.origin")}
            value={origin} onChange={setOrigin} onSelect={setOrigin} strict={false} />
        </div>
        <button type="button" className="swap" aria-label={t("browse.swap")}
          onClick={() => { setDest(origin); setOrigin(dest) }}>
          <IconArrowsExchange />
        </button>
        <div className="route-city">
          <CityAutocomplete label={t("browse.to")} placeholder={t("browse.destination")}
            value={dest} onChange={setDest} onSelect={setDest} strict={false} />
        </div>
        <label className="route-day">
          <IconCalendar aria-hidden size={21} />
          {t("browse.date")}
          <span className="route-calendar">
            <input type="date" value={day} min="0001-01-01" max="9999-12-31"
              onClick={event => {
                if (!day && event.currentTarget.showPicker) event.currentTarget.showPicker()
              }}
              onChange={event => setDay(event.target.value)} />
            <span aria-hidden>{day ? formatListingDate(day, language) : t("browse.anyDate")}</span>
            <IconChevronDown aria-hidden size={17} />
          </span>
        </label>
      </div>
      <button className="browse-action" type="submit">{!home && <IconSearch size={21} />}{t(home ? "home.find" : "browse.search")}</button>
    </form>
  )
}

export function RouteRow({ row, filters }: { row: Listing; filters: BrowseFilters }) {
  const { t, language } = useTranslation()
  const date = row.depart_date || row.arrive_date
  const flex = row.date_flexibility
  const dateNote = [
    row.depart_date && flex && flex !== "exact" && t("browse." + flex),
    isPastListing(row) && t("browse.older"),
  ].filter(Boolean).join(" · ")
  const price = row.price == null ? t("browse.discuss") : row.price === 0
    ? t("browse.free") : formatPrice(row.price, row.currency)
  const name = row.owner_display_name?.trim()
  const isTrip = row.kind === "carry"
  return (
    <Link to="/listings/$id" params={{ id: row.id }} search={filters} className="route-row">
      <span className="route-when">
        {date ? <time dateTime={date}>
          {!isTrip && !row.depart_date && t("browse.by") + " "}
          {formatListingDate(date, language)}
        </time> : t("browse.any")}
        {dateNote && <small>{dateNote}</small>}
      </span>
      <span className="route-summary">
        <strong>{row.origin_city} <IconArrowRight aria-hidden size={24} /> {row.dest_city}</strong>
        <span className="route-description">
          <span className="route-kind" data-kind={row.kind}>
            {isTrip ? <IconRoute size={18} aria-hidden /> : <IconPackage size={18} aria-hidden />}
            {t(isTrip ? "browse.trip" : "browse.request")}
          </span>
          <span>{Boolean(row.needs_purchase) && t("browse.buy") + " · "}{row.title}</span>
        </span>
      </span>
      <span className="route-owner">{name && <><span aria-hidden>{name[0].toUpperCase()}</span>{name}</>}</span>
      <span className="route-price">{price}</span>
      <IconChevronRight className="route-open" size={20} aria-hidden />
    </Link>
  )
}
