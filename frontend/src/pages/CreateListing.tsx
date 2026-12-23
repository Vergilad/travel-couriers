import { useState, type FormEvent } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { IconArrowLeft, IconArrowsExchange } from "@tabler/icons-react"
import { CityAutocomplete } from "@/components/CityAutocomplete"
import { PortamiPage } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { authedFetch } from "@/lib/session"
import { useAuth } from "@/lib/auth"
import { browseFilters, isPastListing } from "@/lib/browse"
import type { Listing, ListingKind } from "@/types/listing"
import "./Workspace.css"

export function CreateListing({ kind, id }: { kind?: ListingKind; id?: string }) {
  const { user } = useAuth()
  const { t } = useTranslation()
  const filters = browseFilters(useSearch({ strict: false }))
  const query = useQuery({
    queryKey: ["listing", id], enabled: !!id, staleTime: 0,
    queryFn: async () => {
      const res = await authedFetch("/api/listings/" + encodeURIComponent(id!))
      if (!res.ok) throw new Error("Missing")
      return res.json() as Promise<Listing>
    },
  })
  const row = query.data
  return <PortamiPage page="post" filters={filters}>
    <main className="work form-page">
      <Link to="/my-listings" className="work-back"><IconArrowLeft size={18}/>{t("myroutes.title")}</Link>
      {id && query.isPending ? <p>{t("profile.loading")}</p> :
        id && (!row || row.owner_id !== user?.id || row.status !== "open") ?
          <p role="alert">{t("post.unavailable")}</p> :
          <Editor key={id || kind} kind={row?.kind || kind!} row={row} />}
    </main>
  </PortamiPage>
}

function Editor({ kind, row }: { kind: ListingKind; row?: Listing }) {
  const trip = kind === "carry"
  const filters = browseFilters(useSearch({ strict: false }))
  const { t } = useTranslation()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [from, setFrom] = useState({ city: row?.origin_city ?? filters.origin_city ?? "", country: row?.origin_country ?? "" })
  const [to, setTo] = useState({ city: row?.dest_city ?? filters.dest_city ?? "", country: row?.dest_country ?? "" })
  const [depart, setDepart] = useState(row?.depart_date || (!row && trip && filters.date) || "")
  const [arrival, setArrival] = useState(row?.arrive_date || (!row && !trip && filters.date) || "")
  const [flex, setFlex] = useState(row?.date_flexibility || "exact")
  const [reward, setReward] = useState(row?.price == null ? "" : String(row.price))
  const [error, setError] = useState("")
  const title = t(row ? "post.edit" : trip ? "browse.postTrip" : "browse.postRequest")

  const save = useMutation({
    mutationFn: async (body: object) => {
      const res = await authedFetch("/api/listings" + (row ? "/" + row.id : ""), {
        method: row ? "PATCH" : "POST", body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error(String(res.status))
      return res.json() as Promise<Listing>
    },
    onSuccess: async listing => {
      for (const key of ["matches", "my-listings", "listings", "profile-listings", "conversations", "conversation"]) {
        void client.invalidateQueries({ queryKey: [key] })
      }
      client.removeQueries({ queryKey: ["listing", listing.id], type: "inactive" })
      await client.invalidateQueries({ queryKey: ["listing", listing.id] })
      await navigate({ to: "/listings/$id", params: { id: listing.id }, search: filters, replace: true })
    },
    onError: e => setError(e.message === "409" ? "post.locked" : e.message === "429" ? "auth.limit" :
      e.message === "422" ? "post.check" : "post.failed"),
  })

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (save.isPending) return
    const data = new FormData(e.currentTarget)
    const body = {
      kind, title: String(data.get("title")).trim(), description: String(data.get("description")).trim() || null,
      origin_city: from.city.trim(), origin_country: from.country.trim(), dest_city: to.city.trim(), dest_country: to.country.trim(),
      depart_date: depart || null, arrive_date: arrival || null, date_flexibility: depart ? flex : "exact" as const,
      price: reward === "" ? null : Number(reward), currency: String(data.get("currency")),
      needs_purchase: !trip && data.has("purchase"),
    }
    if (!body.title || !body.origin_city || !body.dest_city || !body.origin_country || !body.dest_country) return setError("post.check")
    if (depart && arrival && arrival < depart) return setError("create.dates_reversed")
    if (isPastListing(body)) return setError("chat.past")
    setError("")
    save.mutate(body)
  }

  function location(origin: boolean) {
    const value = origin ? from : to
    const update = origin ? setFrom : setTo
    return <div className="work-city">
      <CityAutocomplete label={t(origin ? "browse.from" : "browse.to")} required strict={false}
        value={value.city} placeholder={t(origin ? "browse.origin" : "browse.destination")}
        onChange={city => update(prev => prev.city === city ? prev : { city, country: "" })}
        onSelect={(city, country) => update({ city, country })} />
      {value.city && <input aria-label={t(origin ? "post.originCountry" : "post.destCountry")}
        value={value.country} required placeholder={t("post.country")} maxLength={100}
        onChange={e => update({ ...value, country: e.target.value })} />}
    </div>
  }
  return <>
    <title>{title + " · Portami"}</title>
    <h1>{title}</h1>
    <p>{t(trip ? "post.tripHelp" : "post.needHelp")}</p>
    <form onSubmit={submit}>
      <div className="work-places">
        {location(true)}
        <button type="button" className="work-swap" aria-label={t("browse.swap")} onClick={() => { setFrom(to); setTo(from) }}>
          <IconArrowsExchange size={23}/>
        </button>
        {location(false)}
      </div>
      <div className="work-pair">
        {(trip || row?.depart_date) && <label>{t("post.depart")}
          <input type="date" value={depart} onChange={e => setDepart(e.target.value)}/>
        </label>}
        <label>{t(trip ? "post.arrive" : "browse.deadline")}
          <input type="date" value={arrival} min={depart || undefined} onChange={e => setArrival(e.target.value)}/>
        </label>
        {!trip && <label className="work-check">
          <input type="checkbox" name="purchase" defaultChecked={row?.needs_purchase}/>{t("post.purchase")}
        </label>}
      </div>
      {depart && <label>{t("post.flex")}
        <select value={flex} onChange={e => setFlex(e.target.value as typeof flex)}>
          {["exact", "week", "month"].map(v => <option key={v} value={v}>{t("post." + v)}</option>)}
        </select>
      </label>}
      <label>{t(trip ? "post.space" : "post.item")}
        <input name="title" required maxLength={80} defaultValue={row?.title} placeholder={t(trip ? "post.spaceEx" : "post.itemEx")}/>
      </label>
      <label>{t("post.details")}
        <textarea name="description" defaultValue={row?.description ?? ""} maxLength={500} rows={3} placeholder={t("post.detailsEx")}/>
      </label>
      <div>
        <div className="work-reward">
          <label>{t(trip ? "detail.reward" : "detail.offer")}
            <input type="number" min="0" max="10000" step="0.01" inputMode="decimal" value={reward}
              onChange={e => setReward(e.target.value)} placeholder={t("browse.discuss")}/>
          </label>
          <label>{t("post.currency")}
            <select name="currency" defaultValue={row?.currency || "USD"}>
              {[...new Set([row?.currency || "USD", "USD","EUR","GBP","RUB","TRY","CNY","AED","AZN","MXN"])].map(code => <option key={code}>{code}</option>)}
            </select>
          </label>
        </div>
        <small>{t("post.priceHint")}</small>
      </div>
      <p>{t("post.private")} <Link className="portami-link" to="/safety" target="_blank">{t("marketing.nav.trust")}</Link></p>
      {error && <p role="alert">{t(error)}</p>}
      <div className="work-actions">
        <button className="browse-action" disabled={save.isPending}>{t(save.isPending ? "post.saving" : row ? "post.save" : trip ? "browse.postTrip" : "browse.postRequest")}</button>
        <Link to="/my-listings">{t("detail.cancel")}</Link>
      </div>
    </form>
  </>
}
