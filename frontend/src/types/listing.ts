export type ListingKind = "carry" | "need"
export type ListingStatus = "open" | "matched" | "completed" | "cancelled"

export interface Listing {
  id: string
  is_hidden?: boolean
  owner_id: string
  kind: ListingKind
  origin_city: string
  origin_country: string
  dest_city: string
  dest_country: string
  depart_date: string | null
  arrive_date: string | null
  date_flexibility?: "exact" | "week" | "month"
  title: string
  description: string | null
  price: number | null
  currency: string
  needs_purchase: boolean
  status: ListingStatus
  created_at: string
  owner_display_name?: string | null
}
