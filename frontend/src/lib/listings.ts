export function formatListingDate(date: string, locale = "en-US"): string {
  return new Date(date).toLocaleDateString(locale, {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

export function formatPrice(price: number | string | null | undefined, currency: string | null | undefined): string {
  if (price === null || price === undefined || price === "" || Number.isNaN(Number(price))) return "Negotiable"
  const amount = typeof price === "string" ? Number(price) : price
  if (amount === 0) return "Free"
  const symbol = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : ""
  return symbol ? `${symbol}${amount.toLocaleString()}` : `${amount.toLocaleString()} ${currency ?? ""}`
}
