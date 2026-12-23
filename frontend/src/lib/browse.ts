import type { Listing, ListingKind } from "@/types/listing"

export interface BrowseFilters {
  origin_city?: string
  dest_city?: string
  date?: string
  kind?: ListingKind
  order_by?: "depart_date"
  page?: number
}

// The same search survives refreshes and navigation through detail and auth.
export function browseFilters(input: Record<string, unknown>): BrowseFilters {
  const city = (value: unknown) => typeof value === "string" ? value.trim() || undefined : undefined
  const day = typeof input.date === "string" ? input.date : ""
  const validDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) && !day.startsWith("0000")
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)
  const page = Number(input.page)
  return {
    origin_city: city(input.origin_city),
    dest_city: city(input.dest_city),
    date: validDate ? day : undefined,
    kind: input.kind === "carry" || input.kind === "need" ? input.kind : undefined,
    order_by: input.order_by === "depart_date" ? "depart_date" : undefined,
    page: Number.isSafeInteger(page) && page > 1 && page <= 1000000 ? page : undefined,
  }
}

export function isPastListing(row: Pick<Listing, 'kind' | 'depart_date' | 'arrive_date' | 'date_flexibility'>, today = new Date()) {
  const date = row.depart_date || row.arrive_date
  if (!date) return false
  const flex = row.date_flexibility === "week" ? 7 : row.date_flexibility === "month" ? 30 : 0
  const latestDeparture = Date.parse(date) + (row.depart_date ? flex : 0) * 86400000
  const end = row.kind === "need" && row.arrive_date
    ? Math.min(latestDeparture, Date.parse(row.arrive_date)) : latestDeparture
  return end < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
}

const PAGE_SIZE = 20

export async function searchListings(filters: BrowseFilters, signal: AbortSignal) {
  // One lookahead row gives us a next page without a separate count query.
  const offset = ((filters.page ?? 1) - 1) * PAGE_SIZE
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE + 1),
    offset: String(offset),
  })
  for (const key of ["kind", "origin_city", "dest_city", "order_by"] as const) {
    const value = filters[key]
    if (value) params.set(key, value)
  }
  if (filters.date) {
    params.set("depart_from", filters.date)
    params.set("depart_to", filters.date)
  }
  const res = await fetch(`/api/listings?${params}`, { signal })
  if (!res.ok) throw new Error("Listings unavailable")
  const rows: Listing[] = await res.json()
  const page = rows.slice(0, PAGE_SIZE)
  const more = rows.length > PAGE_SIZE
  return { rows: page, more }
}
