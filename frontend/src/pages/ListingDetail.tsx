import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useParams, useSearch, Link, useNavigate } from "@tanstack/react-router"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  IconArrowLeft, IconArrowRight, IconChevronRight, IconMessageCircle,
  IconPackage, IconRoute, IconShieldCheck,
} from "@tabler/icons-react"

import { Report, useBlocked } from "@/components/Report"
import { PortamiPage } from "@/components/Portami"
import { useTranslation } from "@/i18n/I18nContext"
import { useAuth } from "@/lib/auth"
import { authedFetch } from "@/lib/session"
import { isPastListing } from "@/lib/browse"
import { formatListingDate, formatPrice } from "@/lib/listings"
import type { Listing } from "@/types/listing"
import "./ListingDetail.css"

interface ListingWithOwner extends Listing {
  owner: {
    id: string
    display_name: string | null
    avatar_url: string | null
  } | null
}

async function fetchListing(id: string, signal: AbortSignal): Promise<ListingWithOwner | null> {
  const res = await fetch(`/api/listings/${encodeURIComponent(id)}`, { signal })
  if (res.status === 404) return null
  if (!res.ok) throw new Error("Listing unavailable")
  return res.json()
}

function Confirmation({ title, children, label, busy, error, onCancel, onConfirm }: {
  title: string
  children: ReactNode
  label: string
  busy: boolean
  error: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={ref} className="listing-dialog" aria-labelledby="listing-confirm-title"
      onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
      <h2 id="listing-confirm-title">{title}</h2>
      {children}
      {error && <p role="alert">{t("detail.actionError")}</p>}
      <div>
        <button disabled={busy} onClick={onCancel}>{t("detail.cancel")}</button>
        <button className="browse-action" disabled={busy} onClick={onConfirm}>{label}</button>
      </div>
    </dialog>
  )
}

export function OwnerActions({ listing, inline, filters = {} }: { listing: Listing; inline?: boolean; filters?: import("@/lib/browse").BrowseFilters }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState<"close" | "remove" | null>(null)
  const { id } = listing
  const open = listing.status === "open" && !isPastListing(listing)
  const change = useMutation({
    mutationFn: async (action: "close" | "remove") => {
      const res = await authedFetch(`/api/listings/${id}`, action === "remove"
        ? { method: "DELETE" }
        : { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) })
      if (!res.ok) throw new Error(String(res.status))
    },
    onSuccess: async (_, action) => {
      for (const key of ["matches", "my-listings", "listings", "profile-listings", "conversations"]) {
        void client.invalidateQueries({ queryKey: [key] })
      }
      await client.invalidateQueries({ queryKey: ["listing", id], refetchType: action === "remove" ? "none" : "active" })
      setConfirm(null)
      if (action === "remove" && !inline) await navigate({ to: "/browse", search: filters, replace: true })
    },
  })

  return (
    <div className="listing-manage">
      {!inline && <strong>{t("detail.own")}</strong>}
      {!listing.is_hidden && listing.status === "open" && <Link className="portami-link" to="/listings/$id/edit" params={{ id }} search={filters}>{t("post.editShort")}</Link>}
      {open && !listing.is_hidden && <button onClick={() => setConfirm("close")}>{t("detail.close")}</button>}
      <button onClick={() => setConfirm("remove")}>{t("detail.remove")}</button>
      {(confirm === "close" || confirm === "remove") && (
        <Confirmation title={t(confirm === "close" ? "listings.close_this_listing" : "listings.delete_this_listing")}
          label={t("detail." + confirm)} busy={change.isPending} error={change.isError}
          onCancel={() => { change.reset(); setConfirm(null) }}
          onConfirm={() => change.mutate(confirm)}>
          <p>{listing.title}</p>
          <p>{t("detail." + confirm + "Body")}</p>
          {change.error?.message === "409" && <p>{t("chat.active")}</p>}
        </Confirmation>
      )}
    </div>
  )
}

function ListingActions({ listing }: { listing: ListingWithOwner }) {
  const { user, loading } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const filters = useSearch({ from: "/listings/$id" })
  const { id, status } = listing
  const { blocked } = useBlocked(listing.owner_id)
  const owner = user?.id === listing.owner_id
  const open = status === "open" && !isPastListing(listing)

  const contact = useMutation({
    mutationFn: async () => {
      const res = await authedFetch(`/api/threads?listing_id=${encodeURIComponent(id)}`, { method: "POST" })
      if (!res.ok) throw new Error("Contact failed")
      return res.json() as Promise<{ id: string }>
    },
    onSuccess: thread => navigate({ to: "/messages/$threadId", params: { threadId: thread.id } }),
  })
  if (loading) return null
  if (owner) return <OwnerActions listing={listing} filters={filters} />
  if (blocked) return <p>{t("mod.closed")}</p>
  if (!open) return <strong>{t("detail.closed")}</strong>
  if (!user) return (
    <Link to="/auth" search={{ ...filters, mode: "signin", redirect: `/listings/${id}` }} className="browse-action">
      <IconMessageCircle aria-hidden size={22} />{t("detail.login")}
    </Link>
  )

  return (
    <>
      <button className="browse-action" disabled={contact.isPending}
        onClick={() => contact.mutate()}>
        <IconMessageCircle aria-hidden size={22} />
        {t(contact.isPending ? "detail.opening" : listing.kind === "carry" ? "detail.contact" : "detail.sender")}
      </button>
      {contact.isError && <p role="alert">{t("detail.actionError")}</p>}
    </>
  )
}

function ListingBody({ listing }: { listing: ListingWithOwner }) {
  const { t, language } = useTranslation()
  const { owner, depart_date: depart, arrive_date: arrive, date_flexibility: flex, price } = listing
  const name = owner?.display_name?.trim() || listing.owner_display_name || t("detail.user")
  const trip = listing.kind === "carry"
  const reward = price == null ? t("browse.discuss") : price === 0 ? t("browse.free") : formatPrice(price, listing.currency)

  return (
    <>
      <title>{`${listing.origin_city} → ${listing.dest_city} · Portami`}</title>
      <div className="listing-lead">
        <div className="route-wrap">
          <h1>
            <span>{listing.origin_city}<small>{listing.origin_country}</small></span>
            <span className="listing-destination">
              <IconArrowRight aria-hidden stroke={1.7} />
              <span>{listing.dest_city}<small>{listing.dest_country}</small></span>
            </span>
          </h1>
        </div>
      </div>
      <div className="route-wrap listing-content">
        <section>
          <div className="listing-state">
            <span className="route-kind" data-kind={listing.kind}>
              {trip ? <IconRoute aria-hidden size={21} /> : <IconPackage aria-hidden size={21} />}
              {t(trip ? "browse.trip" : "browse.request")}
            </span>
            {(!trip && Boolean(listing.needs_purchase)) && <strong>{t("browse.buy")}</strong>}
            <span>{t(listing.status === "open" && isPastListing(listing) ? "chat.expired" : "detail." + listing.status)}</span>
          </div>
          <h2>{listing.title}</h2>
          {listing.description && <p className="listing-description">{listing.description}</p>}
          <dl>
            {(depart || !arrive) && <div>
              <dt>{t(depart && arrive ? "detail.from" : "detail.date")}</dt>
              <dd>{depart ? <time dateTime={depart}>{formatListingDate(depart, language)}</time> : t("browse.anyDate")}
                {depart && flex && flex !== "exact" && <small>{t("browse." + flex)}</small>}
              </dd>
            </div>}
            {arrive && <div>
              <dt>{t(trip ? "detail.to" : "browse.deadline")}</dt>
              <dd><time dateTime={arrive}>{formatListingDate(arrive, language)}</time></dd>
            </div>}
          </dl>
          {isPastListing(listing) && <p className="listing-past">{t("browse.older")}</p>}
        </section>
        <aside>
          <div className="listing-reward">
            {t(trip ? "detail.reward" : "detail.offer")}
            <strong>{reward}</strong>
          </div>
          {owner && (
            <Link to="/profile/$userId" params={{ userId: owner.id }} className="listing-profile">
              <span aria-hidden>{owner.avatar_url ? <img src={owner.avatar_url} alt="" /> : name[0].toUpperCase()}</span>
              <span>
                <strong>{name}</strong>
              </span>
              <IconChevronRight size={19} aria-hidden />
            </Link>
          )}
          <ListingActions key={listing.id} listing={listing} />
          <Report target={listing.owner_id} name={listing.title} listing={listing.id}/>
          <p className="listing-note">{t("browse.contact")}</p>
          <Link className="listing-safety portami-link" to="/safety">
            <IconShieldCheck size={19} aria-hidden /> {t("guide.title")}
          </Link>
        </aside>
      </div>
    </>
  )
}

export function ListingDetail() {
  const { t } = useTranslation()
  const filters = useSearch({ from: "/listings/$id" })
  const { id } = useParams({ from: "/listings/$id" })
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["listing", id],
    queryFn: ({ signal }) => fetchListing(id, signal),
  })

  return (
    <PortamiPage page="listing" filters={filters}>
      <main className="listing-detail">
        <div className="listing-back">
          <div className="route-wrap">
            <Link to="/browse" search={filters}><IconArrowLeft size={20} aria-hidden />{t("detail.back")}</Link>
          </div>
        </div>
        {data ? <ListingBody listing={data} /> :
          <div className="route-wrap listing-empty" role="status">
            {isPending ? t("detail.loading") : <h1>{t(isError ? "detail.failed" : "detail.missing")}</h1>}
            {isError && <button className="browse-action" onClick={() => refetch()}>{t("browse.retry")}</button>}
          </div>}
      </main>
    </PortamiPage>
  )
}
