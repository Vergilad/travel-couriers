import * as React from "react"
import {
  lazyRouteComponent,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  Outlet,
  useNavigate,
  useLocation,
  type ErrorComponentProps,
  type NotFoundRouteProps,
} from "@tanstack/react-router"

import { PortamiPage } from "@/components/Portami"
import { LandingPage, SafetyPage } from "@/pages/Landing"
import { ErrorPage } from "@/pages/ErrorPage"
import { browseFilters } from "@/lib/browse"
import { useAuth } from "@/lib/auth"

const AdminPage = lazyRouteComponent(() => import("@/pages/Admin"), "AdminPage")
const Inbox = lazyRouteComponent(() => import("@/pages/Inbox"), "Inbox")
const ProfilePage = lazyRouteComponent(() => import("@/pages/Profile"), "ProfilePage")
const SettingsPage = lazyRouteComponent(() => import("@/pages/Settings"), "SettingsPage")
const CreateListing = lazyRouteComponent(() => import("@/pages/CreateListing"), "CreateListing")
const ListingDetail = lazyRouteComponent(() => import("@/pages/ListingDetail"), "ListingDetail")
const MyRoutes = lazyRouteComponent(() => import("@/pages/MyRoutes"), "MyRoutes")
const Recovery = lazyRouteComponent(() => import("@/pages/Recovery"), "Recovery")
const AuthPage = lazyRouteComponent(() => import("@/pages/Auth"), "AuthPage")
const Browse = lazyRouteComponent(() => import("@/pages/Browse"), "Browse")

function FullPageSpinner() {
  return (
    <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "var(--bg)" }}>
      <div className="w-6 h-6 rounded-full border-2 animate-spin" style={{ borderColor: "var(--line)", borderTopColor: "var(--accent)" }} />
    </div>
  )
}

const routeError = (props: ErrorComponentProps) => (
  <ErrorPage error={props.error} reset={props.reset} />
)
const routeNotFound = (_props: NotFoundRouteProps) => <ErrorPage />

const rootRoute = createRootRoute({ component: Outlet, notFoundComponent: routeNotFound, errorComponent: routeError })

function AuthGuard() {
  const location = useLocation()
  const { user, loading } = useAuth()
  const navigate = useNavigate()

  React.useEffect(() => {
    if (!loading && !user && location.pathname !== "/auth") {
      navigate({ to: "/auth", replace: true, search: {
        ...browseFilters(location.search), mode: "signin", redirect: location.pathname,
      } })
    }
  }, [loading, user, navigate, location])

  if (loading) return <FullPageSpinner />
  if (!user) return null
  return <Outlet />
}

const authenticatedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_authenticated",
  component: AuthGuard,
})

const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth",
  validateSearch: (search: Record<string, unknown>) => ({
    mode: search.mode === "signup" ? "signup" as const : "signin" as const,
    ...browseFilters(search),
    redirect: typeof search.redirect === "string" && search.redirect !== "/auth" && /^\/(?!\/)[\w/-]*$/.test(search.redirect)
      ? search.redirect : undefined,
  }),
  component: AuthRouteComponent,
})

function AuthRouteComponent() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const search = authRoute.useSearch()

  React.useEffect(() => {
    if (!loading && user) {
      navigate({ to: search.redirect ?? "/browse", search: browseFilters(search), replace: true })
    }
  }, [loading, user, navigate, search])

  if (loading || user) return null
  return <AuthPage key={search.mode} redirect={search.redirect} mode={search.mode} filters={browseFilters(search)} />
}

const forgotRoute = createRoute({
  getParentRoute: () => rootRoute, path: "/forgot-password", component: Recovery,
})
const resetRoute = createRoute({
  getParentRoute: () => rootRoute, path: "/reset-password", component: () => <Recovery reset />,
})

const faqRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/faq",
  component: lazyRouteComponent(() => import("@/pages/FAQ"), "FAQ"),
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: ({ location }) => {
    if (location.hash === "safety") throw redirect({ to: "/safety", replace: true })
    if (location.hash === "how-it-works") throw redirect({ to: "/", hash: "how", replace: true })
  },
  component: LandingPage,
})

const safetyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/safety",
  component: SafetyPage,
})

const howRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/how",
  beforeLoad: () => { throw redirect({ to: "/", hash: "how", replace: true }) },
})

const browseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/browse",
  validateSearch: browseFilters,
  component: Browse,
})

const listingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/listings/$id",
  validateSearch: browseFilters,
  component: ListingDetail,
})

const profileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/profile/$userId",
  component: function ProfileRoute() {
    const { userId } = profileRoute.useParams()
    return <ProfilePage key={userId} userId={userId} />
  },
})

const carryNewRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/carry/new",
  validateSearch: browseFilters,
  component: () => <CreateListing kind="carry" />,
})

const needNewRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/need/new",
  validateSearch: browseFilters,
  component: () => <CreateListing kind="need" />,
})

const editRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/listings/$id/edit",
  validateSearch: browseFilters,
  component: function EditRoute() {
    return <CreateListing id={editRoute.useParams().id} />
  },
})

const messagesRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/messages",
  component: () => <Inbox />,
})

const messageThreadRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/messages/$threadId",
  component: function MessageThreadRoute() {
    const { threadId } = messageThreadRoute.useParams()
    return <Inbox initialThreadId={threadId} />
  },
})

const settingsRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/settings",
  component: SettingsPage,
})

const myListingsRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/my-listings",
  component: MyRoutes,
})

const matchesRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/matches",
  component: function MatchesRedirect() {
    // Merged into My routes; the old address forwards.
    const navigate = useNavigate()
    React.useEffect(() => {
      navigate({ to: "/my-listings" })
    }, [navigate])
    return null
  },
})

const adminRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: "/admin",
  component: () => <PortamiPage page="admin"><main className="work"><AdminPage /></main></PortamiPage>,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  faqRoute,
  howRoute,
  safetyRoute,
  browseRoute,
  authRoute,
  forgotRoute,
  resetRoute,
  listingRoute,
  profileRoute,
  authenticatedRoute.addChildren([
    editRoute,
    carryNewRoute,
    needNewRoute,
    messagesRoute,
    messageThreadRoute,
    settingsRoute,
    myListingsRoute,
    matchesRoute,
    adminRoute,
  ]),
])

export const router = createRouter({ routeTree, defaultNotFoundComponent: routeNotFound, defaultErrorComponent: routeError })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
