import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { IconArrowRight, IconArrowsSort } from "@tabler/icons-react"
import { PortamiPage, RouteRow, RouteSearch } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { searchListings, type BrowseFilters } from "@/lib/browse"
import "./Browse.css"

export function Browse() {
  const { t } = useTranslation()
  const filters = useSearch({ from: "/browse" })
  const navigate = useNavigate()
  const page = filters.page ?? 1
  const filtered = Boolean(filters.origin_city || filters.dest_city || filters.date || filters.kind || filters.page)
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ["listings", "browse", filters],
    queryFn: ({ signal }) => searchListings(filters, signal),
  })

  function update(changes: BrowseFilters) {
    navigate({ to: "/browse", search: { ...filters, page: undefined, ...changes } })
  }

  return (
    <PortamiPage page="browse" filters={filters}>
      <title>{`${t("browse.title")} · Portami`}</title>
      <div className="route-hero">
        <div className="route-wrap">
          <h1 className="route-title">{t("browse.title")}</h1>
          <RouteSearch key={JSON.stringify([filters.origin_city, filters.dest_city, filters.date])} filters={filters} />
        </div>
      </div>
      <main className="route-wrap">
        <div className="route-tools">
          <div role="group" aria-label={t("listings.kind")}>
            {([undefined, "carry", "need"] as const).map(kind =>
              <button key={kind ?? "all"} aria-pressed={filters.kind === kind} onClick={() => update({ kind })}>
                {t("browse." + (kind ?? "all"))}
                {filters.kind === kind && !filtered && data && !isError && !data.more && page === 1 &&
                  <span aria-hidden>{data.rows.length}</span>}
              </button>
            )}
          </div>
          <label className="route-sort">
            <IconArrowsSort size={20} aria-hidden />
            <select aria-label={t("browse.sort")} value={filters.order_by ?? "created_at"}
              onChange={e => update({ order_by: e.target.value === "depart_date" ? "depart_date" : undefined })}>
              <option value="created_at">{t("browse.newest")}</option>
              <option value="depart_date">{t("browse.earliest")}</option>
            </select>
          </label>
        </div>
        <div className={`route-status${filtered || isError || isPending || data?.more ? "" : " sr-only"}`} role="status">
          {isPending ? t("browse.loading") : isError ? t("browse.failed") :
            <span>{t("browse.results")} {data.rows.length}
              {(page > 1 || data.more) && ` · ${t("browse.page")} ${page}`}
            </span>}
          {filtered && <Link to="/browse" search={{}}>{t("browse.clear")}</Link>}
        </div>
        {filters.date && <p className="route-note">{t("browse.dates")}</p>}
        {isError && <button className="browse-action" onClick={() => refetch()}>{t("browse.retry")}</button>}
        {data && !isError && <>
          {data.rows.length === 0 && <div className="route-empty">
            <h2>{t(filtered ? "browse.empty" : "browse.none")}</h2>
            {filtered && <p>{t("browse.suggest")}</p>}
          </div>}
          {data.rows.map(row => <RouteRow key={row.id} row={row} filters={filters} />)}
          {(data.more || page > 1) && <nav className="route-pages">
            {page > 1 && <Link to="/browse" search={{ ...filters, page: page === 2 ? undefined : page - 1 }}>{t("browse.previous")}</Link>}
            <span>{t("browse.page")} {page}</span>
            {data.more && <Link to="/browse" search={{ ...filters, page: page + 1 }}>{t("browse.next")}</Link>}
          </nav>}
          <div className="route-alternative">
            {t("browse.noRoute")}
            <Link to="/need/new" search={filters}>{t("browse.postRequest")} <IconArrowRight size={18} /></Link>
          </div>
        </>}
        <p className="route-note">{t("browse.contact")}</p>
      </main>
    </PortamiPage>
  )
}
