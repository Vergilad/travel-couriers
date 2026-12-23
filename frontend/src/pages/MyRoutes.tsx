import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { IconArrowRight, IconChevronDown, IconPackage, IconRoute } from "@tabler/icons-react"
import { PortamiPage, RouteRow } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { authedFetch } from "@/lib/session"
import { isPastListing } from "@/lib/browse"
import { formatListingDate } from "@/lib/listings"
import type { Listing } from "@/types/listing"
import { OwnerActions } from "./ListingDetail"
import "./Workspace.css"

async function get<T>(path: string): Promise<T> {
  const res = await authedFetch("/api/listings/" + path)
  if (!res.ok) throw new Error("Unavailable")
  return res.json()
}

export function MyRoutes() {
  const { t, language } = useTranslation()
  const [past, setPast] = useState(false)
  const mine = useQuery({ queryKey: ["my-listings"], queryFn: () => get<Listing[]>("mine"), staleTime: 0 })
  const matches = useQuery({
    queryKey: ["matches"],
    queryFn: () => get<{ listing: Listing; matches: Listing[] }[]>("matches"),
    staleTime: 0,
  })
  const rows = mine.data || []
  const history = (row: Listing) => !!row.is_hidden || ["completed", "cancelled"].includes(row.status) || row.status === "open" && isPastListing(row)
  const visible = rows.filter(row => history(row) === past)
  const archived = rows.filter(history).length
  return <PortamiPage page="routes">
    <title>{t("myroutes.title") + " · Portami"}</title>
    <main className="work routes-page">
      <div className="work-head">
        <h1>{t("myroutes.title")}</h1>
        <div className="work-actions">
          <Link to="/need/new" className="work-outline">{t("browse.postRequest")}</Link>
          <Link to="/carry/new" className="browse-action">{t("browse.postTrip")}</Link>
        </div>
      </div>
      {mine.isPending && <p role="status">{t("profile.loading")}</p>}
      {mine.isError && <p role="alert">{t("profile.error")} <button onClick={() => mine.refetch()}>{t("browse.retry")}</button></p>}
      {mine.data && <>
        <div className="work-tabs">
          {[false,true].map(old => <button key={String(old)} aria-pressed={past === old} onClick={() => setPast(old)}>
            {t(old ? "post.history" : "post.active")} <span>{old ? archived : rows.length - archived}</span>
          </button>)}
        </div>
        {matches.isError && !past && <p role="alert">{t("post.matchError")} <button onClick={() => matches.refetch()}>{t("browse.retry")}</button></p>}
        {!visible.length && <div className="work-empty">
          <h2>{t(past ? "post.noHistory" : "profile.no_active_listings")}</h2>
          <p>{t(past ? "post.historyHelp" : "myroutes.sub")}</p>
          <Link className="portami-link" to="/browse">{t("browse.title")} <IconArrowRight size={19}/></Link>
        </div>}
        {visible.map(row => {
          const expired = row.status === "open" && isPastListing(row)
          const suggestions = matches.data?.find(g => g.listing.id === row.id)?.matches || []
          const day = row.depart_date || row.arrive_date
          return <article key={row.id} className="work-route">
            <div className="work-head">
              <Link disabled={!!row.is_hidden} className="work-main" to="/listings/$id" params={{ id: row.id }}>
                <div>
                  {row.kind === "carry" ? <IconRoute size={19}/> : <IconPackage size={19}/>}
                  {t(row.kind === "carry" ? "browse.trip" : "browse.request")} · {t(row.is_hidden ? "mod.hidden" : expired ? "chat.expired" : "detail." + row.status)}
                </div>
                <h2>{row.origin_city} <IconArrowRight size={22}/> {row.dest_city}</h2>
                <p>{day ? (row.kind === "need" ? t("browse.by") + " " : "") + formatListingDate(day, language) : t("browse.any")} · {row.title}</p>
              </Link>
              <OwnerActions listing={row} inline />
            </div>
            {row.status === "matched" && <Link className="portami-link" to="/messages">{t("navigation.messages")}</Link>}
            {!past && row.status === "open" && matches.data && (suggestions.length ?
              <details>
                <summary>{t("matches.title")} ({suggestions.length}) <IconChevronDown size={18}/></summary>
                {suggestions.map(item => <RouteRow key={item.id} row={item} filters={{}} />)}
              </details> : <small>{t("post.noMatch")}</small>)}
          </article>
        })}
      </>}
    </main>
  </PortamiPage>
}
