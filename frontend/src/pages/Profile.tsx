import { Report, useBlocked } from "@/components/Report"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { useAuth } from "@/lib/auth"
import { authedFetch } from "@/lib/session"
import { PortamiPage } from "@/components/Portami"
import { IconChevronRight, IconStarFilled } from "@tabler/icons-react"
import "./Account.css"
import { useTranslation } from "@/i18n/I18nContext"

interface PublicProfile {
  id: string
  display_name: string | null
  avatar_url: string | null
  bio: string | null
  city: string | null
  country: string | null
  created_at: string
}

interface ProfileListing {
  title: string
  depart_date: string | null
  arrive_date: string | null
  id: string
  kind: string
  origin_city: string
  dest_city: string
  status: string
  created_at: string
}

interface Review {
  id: string
  reviewer_id: string
  rating: number
  comment: string | null
  created_at: string
  reviewer?: {
    id: string | null
    display_name: string | null
    avatar_url: string | null
  } | null
}

interface EligibleDeal {
  completed_deal_id: string
  reviewee_id: string
  kind: string | null
  origin_city: string | null
  dest_city: string | null
  completed_at: string | null
}

function Face({ name, url, size = 28 }: { name: string; url?: string | null; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        background: "var(--face)",
        border: "var(--bw) solid var(--line)",
        borderRadius: "50%",
        fontFamily: "var(--display)",
        fontWeight: 700,
        fontSize: Math.max(11, Math.round(size * 0.4)),
        color: "var(--face-ink)",
      }}
    >
      {url ? (
        <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        name.charAt(0).toUpperCase()
      )}
    </span>
  )
}

const MAX_REVIEW_COMMENT = 500

function RatePanel({
  partnerName,
  deal,
  onClose,
  onSubmitted,
}: {
  partnerName: string
  deal: EligibleDeal
  onClose: () => void
  onSubmitted: () => void
}) {
  const { t } = useTranslation()
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState("")
  const [error, setError] = useState<string | null>(null)
  const qc = useQueryClient()

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await authedFetch("/api/reviews", {
        method: "POST",
        body: JSON.stringify({
          completed_deal_id: deal.completed_deal_id,
          reviewee_id: deal.reviewee_id,
          rating,
          comment: comment.trim(),
        }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.detail ?? "Failed to submit review")
      }
      return res.json()
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["profile-reviews", deal.reviewee_id] })
      qc.invalidateQueries({ queryKey: ["review-eligible", deal.reviewee_id] })
      onSubmitted()
    },
    onError: (e: Error) => setError(e.message),
  })

  return (
    <div className="profile-panel">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h3 className="profile-label" style={{ margin: 0 }}>
          {t("profile.rate_user_label")} {partnerName}
        </h3>
        <button type="button" onClick={onClose} aria-label={t("profile.cancel_btn")} className="profile-dismiss">×</button>
      </div>

      {deal.origin_city && deal.dest_city && (
        <p className="profile-hint" style={{ margin: "10px 0 0" }}>
          {deal.origin_city} → {deal.dest_city}
        </p>
      )}

      <div className="profile-score" role="group" aria-label={t("profile.rate_user_label")} style={{ marginTop: 14 }}>
        {[1, 2, 3, 4, 5].map((v) => (
          <button
            key={v}
            type="button"
            className="score-choice"
            aria-pressed={rating === v}
            onClick={() => setRating(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <p className="profile-hint" style={{ margin: "10px 0 0", minHeight: 16 }}>
        {rating > 0 ? rating + "/5" : t("profile.hover_to_rate")}
      </p>

      <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
        <span className="profile-hint">{t("profile.share_experience")}</span>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value.slice(0, MAX_REVIEW_COMMENT))}
          rows={3}
          maxLength={MAX_REVIEW_COMMENT}
          className="profile-input"
          style={{ resize: "none", lineHeight: 1.6 }}
        />
      </label>
      <p className="profile-hint tabular" style={{ margin: "8px 0 0" }}>
        {comment.length}/{MAX_REVIEW_COMMENT}
      </p>
      {error && (
        <p role="alert" className="copy" style={{ margin: "8px 0 0", color: "var(--destructive)" }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => { if (rating === 0) { setError(t("profile.select_rating_first")); return } setError(null); mutation.mutate() }}
          disabled={mutation.isPending || rating === 0}
          className="browse-action"
          style={{ flex: "1 1 160px", minWidth: 0 }}
        >
          {mutation.isPending ? "…" : t("profile.submit_review")}
        </button>
        <button type="button" onClick={onClose} className="profile-secondary">
          {t("profile.cancel_btn")}
        </button>
      </div>
    </div>
  )
}


export function ProfilePage({ userId }: { userId: string }) {
  const { t, language } = useTranslation()
  const { user } = useAuth()
  const navigate = useNavigate()
  const { data: conversations } = useQuery({
    queryKey: ["conversations", user?.id],
    queryFn: async () => {
      const res = await authedFetch("/api/threads")
      if (!res.ok) throw new Error("Unavailable")
      return res.json() as Promise<import("./Inbox").Summary[]>
    },
    enabled: !!user && user.id !== userId,
    staleTime: 0,
  })
  const chats = conversations?.filter(row => row.other_participant.id === userId) ?? []
  const contact = useMutation({
    mutationFn: async (listingId: string) => {
      const res = await authedFetch("/api/threads?listing_id=" + encodeURIComponent(listingId), { method: "POST" })
      if (!res.ok) throw new Error("Unavailable")
      return res.json() as Promise<{ id: string }>
    },
    onSuccess: row => navigate({ to: "/messages/$threadId", params: { threadId: row.id } }),
  })
  const [notice, setNotice] = useState("")
  const isOwnProfile = user?.id === userId
  const [rateOpen, setRateOpen] = useState(false)
  const { blocked } = useBlocked(userId)

  const { data: profile, isLoading: profileLoading, refetch } = useQuery({
    queryKey: ["profile", userId],
    queryFn: async () => {
      const res = await authedFetch(`/api/profiles/${userId}`)
      if (!res.ok) throw new Error("Profile not found")
      return res.json() as Promise<PublicProfile>
    },
  })

  const { data: eligibleDeal } = useQuery({
    queryKey: ["review-eligible", userId, user?.id],
    queryFn: async () => {
      const res = await authedFetch(`/api/reviews/eligible/with?partner_id=${userId}`)
      if (!res.ok) return null
      const data = await res.json()
      return (data ?? null) as EligibleDeal | null
    },
    enabled: !!user && !isOwnProfile,
  })

  const { data: listings, isError: listingsError } = useQuery({
    queryKey: ["profile-listings", userId],
    queryFn: async () => {
      const res = await authedFetch(`/api/profiles/${userId}/listings`)
      if (!res.ok) throw new Error("Unavailable")
      return res.json() as Promise<ProfileListing[]>
    },
  })

  const { data: reviews, isError: reviewsError } = useQuery({
    queryKey: ["profile-reviews", userId],
    queryFn: async () => {
      const res = await authedFetch(`/api/reviews/${userId}`)
      if (!res.ok) throw new Error("Unavailable")
      return res.json() as Promise<Review[]>
    },
  })

  const avgRating =
    reviews && reviews.length > 0
      ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length
      : null

  const name = profile?.display_name?.trim() || t("profile.traveler_default")
  const date = (iso: string) => new Date(iso).toLocaleDateString(language, { month: "short", year: "numeric", timeZone: "UTC" }).replace(/ г\.$/, "")
  const status = (failed: boolean) => <p role="status">{t(failed ? "profile.error" : "profile.loading")}</p>

  return <PortamiPage page="profile">
    <title>{(profile ? name : t("profile.title")) + " · Portami"}</title>
    <main className="public-profile">
      {!profile ? <div>
        {status(!profileLoading)}
        {!profileLoading && <button className="portami-link" onClick={() => refetch()}>{t("browse.retry")}</button>}
      </div> : <>
        <div className="profile-intro">
          <Face name={name} url={profile.avatar_url} size={84} />
          <div>
            <h1>{name}</h1>
            <p>{[profile.city, profile.country].filter(Boolean).join(", ")}</p>
            <p>{t("profile.since")} {date(profile.created_at)}</p>
          </div>
          <div className="profile-actions">
            {isOwnProfile ? <Link to="/settings" className="browse-action">{t("profile.edit_profile_btn")}</Link>
              : user && <>
                {eligibleDeal && <button className="browse-action" aria-expanded={rateOpen}
                  onClick={() => { setRateOpen(!rateOpen); setNotice("") }}>{t("profile.rate_user_label")}</button>}
                <Report target={userId} name={name} />
              </>}
          </div>
        </div>
        {profile.bio && <p className="profile-bio">{profile.bio}</p>}
        {notice && <p role="status">{t(notice)}</p>}
        {rateOpen && eligibleDeal && <RatePanel partnerName={name} deal={eligibleDeal} onClose={() => setRateOpen(false)}
          onSubmitted={() => { setRateOpen(false); setNotice("profile.rated") }} />}
        {chats.length > 0 && <section>
          <h2>{t("chat.yourChats")}</h2>
          {chats.map(chat => <Link className="profile-listing" key={chat.id} to="/messages/$threadId" params={{ threadId: chat.id }}>
            <strong>{chat.origin_city} → {chat.dest_city}</strong>
            <span>{t("chat.resume")}</span><IconChevronRight size={19} aria-hidden />
          </Link>)}
        </section>}
        <section>
          <h2>{t("profile.active_listings_section")}</h2>
          {contact.isError && <p role="alert">{t("chat.failed")}</p>}
          {!listings ? status(listingsError) : listings.length === 0 ? <p>{t("profile.no_active_listings")}</p>
            : listings.map(row => {
              const day = row.depart_date || row.arrive_date
              return <div className="profile-offer" key={row.id}>
                <Link to="/listings/$id" params={{ id: row.id }}>
                  <strong>{row.origin_city} → {row.dest_city}</strong>
                  <span>{t(row.kind === "carry" ? "profile.trip" : "profile.request")}
                    {day && " · " + new Date(day).toLocaleDateString(language, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })}
                    {row.title && " · " + row.title}
                  </span>
                </Link>
                {isOwnProfile ? <IconChevronRight size={19} aria-hidden /> : !user ?
                  <Link className="portami-link" to="/auth" search={{ mode: "signin", redirect: "/listings/" + row.id }}>{t("detail.login")}</Link>
                  : !blocked && !chats.some(c => c.listing_id === row.id) &&
                    <button className="browse-action" disabled={contact.isPending} onClick={() => contact.mutate(row.id)}>{t("chat.message")}</button>}
              </div>
            })}
        </section>
        <section>
          <h2>{t("profile.reviews")} {avgRating !== null && <span><IconStarFilled size={17} aria-hidden /> {avgRating.toFixed(1)} ({reviews?.length})</span>}</h2>
          {!reviews ? status(reviewsError) : reviews.length === 0 ? <p>{t("profile.no_reviews_yet")}</p>
            : reviews.map(review => {
              const author = review.reviewer?.display_name || t("profile.traveler_default")
              return <article key={review.id}>
                <div>
                  <Face name={author} url={review.reviewer?.avatar_url} size={36} />
                  {review.reviewer?.id ? <Link to="/profile/$userId" params={{ userId: review.reviewer.id }}>{author}</Link> : author}
                  <strong>{review.rating}/5</strong>
                  <time>{date(review.created_at)}</time>
                </div>
                {review.comment && <p>{review.comment}</p>}
              </article>
            })}
        </section>
      </>}
    </main>
  </PortamiPage>
}
