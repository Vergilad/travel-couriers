import { useEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";

import { useTranslation } from "@/i18n/I18nContext";
import { useAuth } from "@/lib/auth";

function initialOf(name: string): string {
  const first = name.trim().charAt(0);
  return first ? first.toUpperCase() : "?";
}

export function AccountMenu() {
  const { t } = useTranslation();
  const { user, unreadCount, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // The menu is a moment, not a place: route change closes it.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: PointerEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  if (!user) return null;

  return (
    <div ref={box} style={{ position: "relative", display: "inline-flex" }}>
      <span style={{ position: "relative", display: "inline-flex" }}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={user.displayName + (unreadCount ? " · " + t("chat.unread") + " " + unreadCount : "")}
          title={user.displayName}
          style={{
            width: 32,
            height: 32,
            padding: 0,
            cursor: "pointer",
            overflow: "hidden",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: "var(--face)",
            border: "var(--bw) solid var(--line)",
            borderRadius: "var(--radius-base)",
            color: "var(--face-ink)",
          }}
        >
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          ) : (
            <span
              aria-hidden="true"
              style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: 14 }}
            >
              {initialOf(user.displayName)}
            </span>
          )}
        </button>
        {unreadCount > 0 && <span aria-hidden style={{
          position: "absolute", top: -2, right: -2, width: 12, height: 12, borderRadius: "50%",
          background: "var(--green, var(--success))", border: "2px solid var(--ground, var(--sheet))",
          pointerEvents: "none",
        }} />}
      </span>

      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 8px)",
            minWidth: 200,
            display: "grid",
            background: "var(--sheet)",
            border: "var(--bw) solid var(--line)",
            boxShadow: "var(--shadow)",
            zIndex: 60,
          }}
        >
          <Link
            to="/profile/$userId"
            params={{ userId: user.id }}
            role="menuitem"
            className="account-link"
            style={{ padding: "12px 16px", textDecoration: "none", color: "var(--text)" }}
          >
            {t("navigation.profile")}
          </Link>
          <Link
            to="/messages"
            role="menuitem"
            className="account-link"
            style={{
              padding: "12px 16px",
              textDecoration: "none",
              color: "var(--text)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            {t("navigation.messages")}
            {unreadCount > 0 && (
              <span
                aria-label={`${unreadCount} unread`}
                style={{
                  display: "inline-grid",
                  placeItems: "center",
                  minWidth: 20,
                  height: 20,
                  padding: "0 5px",
                  background: "var(--orange)",
                  color: "var(--on-fill)",
                  fontFamily: "var(--font-mono)",
                  fontSize: 11,
                }}
              >
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </Link>
          <Link
            to="/my-listings"
            role="menuitem"
            className="account-link"
            style={{ padding: "12px 16px", textDecoration: "none", color: "var(--text)" }}
          >
            {t("myroutes.menu")}
          </Link>
          {user.isAdmin && <Link role="menuitem" to="/admin" style={{ padding: "12px 16px" }}>{t("mod.title")}</Link>}
          <Link
            to="/settings"
            role="menuitem"
            className="account-link"
            style={{ padding: "12px 16px", textDecoration: "none", color: "var(--text)" }}
          >
            {t("navigation.settings")}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => void signOut()}
            className="account-link"
            style={{
              padding: "12px 16px",
              cursor: "pointer",
              background: "none",
              border: 0,
              textAlign: "left",
              color: "var(--text-muted)",
            }}
          >
            {t("marketing.nav.signout")}
          </button>
        </div>
      )}
    </div>
  );
}

export default AccountMenu;
