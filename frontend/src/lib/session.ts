const API_BASE = import.meta.env.VITE_API_URL ?? ""

export async function authedFetch(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers)
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json")
  if (options.method && options.method !== "GET") headers.set("X-Portami", "1")
  const response = await fetch(API_BASE + path, { ...options, headers, credentials: "include" })
  if (response.status === 401 && !path.startsWith("/api/auth/sign")) {
    window.dispatchEvent(new Event("portami:expired"))
  }
  return response
}
