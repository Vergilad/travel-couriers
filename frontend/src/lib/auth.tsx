import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "@/i18n/I18nContext"
import { authedFetch } from "./session"

interface Account {
  id: string
  email: string
  display_name: string | null
  avatar_url: string | null
  is_admin: boolean
}

function asUser(account: Account) {
  return {
    id: account.id,
    email: account.email,
    displayName: account.display_name || "Traveler",
    avatarUrl: account.avatar_url ?? undefined,
    isAdmin: account.is_admin,
  }
}

export type AuthUser = ReturnType<typeof asUser>

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  unreadCount: number
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  signedIn: (account: Account) => void
}

const AuthContext = React.createContext<AuthContextValue | null>(null)
const accountKey = ["auth-user"]
// A session cookie is shared by tabs. Never keep showing a previous account's data.
const accountChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("portami-auth") : null

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient()
  const { t } = useTranslation()
  const { data: user = null, isPending, refetch } = useQuery({
    queryKey: accountKey,
    queryFn: async () => {
      const res = await authedFetch("/api/auth/me")
      if (res.status === 401) return null
      if (!res.ok) throw new Error("Account unavailable")
      return asUser(await res.json())
    },
    retry: false,
  })

  React.useEffect(() => {
    function expire() {
      if (client.getQueryData(accountKey)) {
        client.clear()
        client.setQueryData(accountKey, null)
        window.location.reload()
      }
    }
    const sync = () => window.location.reload()
    accountChannel?.addEventListener("message", sync)
    window.addEventListener("portami:expired", expire)
    return () => {
      accountChannel?.removeEventListener("message", sync)
      window.removeEventListener("portami:expired", expire)
    }
  }, [client])

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ["unread", user?.id],
    enabled: !!user,
    refetchInterval: 15_000,
    queryFn: async () => {
      const res = await authedFetch("/api/threads/unread/count")
      if (!res.ok) throw new Error("Unread count unavailable")
      return (await res.json()).unread_count as number
    },
  })

  async function signOut() {
    const res = await authedFetch("/api/auth/signout", { method: "POST" }).catch(() => null)
    if (!res?.ok) return window.alert(t("auth.logout_failed"))
    accountChannel?.postMessage("signed-out")
    window.location.assign("/")
  }

  async function refreshProfile() {
    await refetch()
    await client.invalidateQueries({ queryKey: ["profile", user?.id] })
  }

  function signedIn(account: Account) {
    accountChannel?.postMessage("signed-in")
    client.setQueryData(accountKey, asUser(account))
  }

  return <AuthContext.Provider value={{ user, loading: isPending, unreadCount, signOut, refreshProfile, signedIn }}>
    {children}
  </AuthContext.Provider>
}

export function useAuth() {
  const context = React.useContext(AuthContext)
  if (!context) throw new Error("Missing AuthProvider")
  return context
}
