"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Bell, ChevronDown, ChevronRight, Menu, Moon, PanelLeft, Search, Settings, Sun, X } from "lucide-react";
import Link from "@/components/IntentLink";
import { TppMark } from "@/components/v2/glass/logo";
import type { AdminRole } from "@/lib/admin-context";
import { getAdminNavigation, isAdminSectionActive } from "./AdminSidebar";
import { useAdminHeaderStatus } from "./AdminHeader";

const THEME_KEY = "tpp-admin-theme";
const roleNames: Record<AdminRole, string> = {
  super_admin: "Super admin",
  finance: "Finance",
  marketing: "Marketing",
  support: "Support",
};

export function AdminWorkspace({ children, role }: { children: ReactNode; role: AdminRole }) {
  const pathname = usePathname();
  const { displayName, counts } = useAdminHeaderStatus();
  const [compact, setCompact] = useState(false);
  const [dark, setDark] = useState(false);
  const [folded, setFolded] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const navRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLDialogElement>(null);
  const menuRef = useRef<HTMLDialogElement>(null);
  const searchFieldRef = useRef<HTMLInputElement>(null);
  const sections = useMemo(() => getAdminNavigation(role), [role]);
  const activeGroup = sections.find(group => group.items.some(item => isAdminSectionActive(pathname, item.href)));
  const activeItem = activeGroup?.items.find(item => isAdminSectionActive(pathname, item.href));
  const results = sections.flatMap(group => group.items.map(item => ({ ...item, group: group.title })))
    .filter(item => (item.label + " " + item.href + " " + item.group).toLowerCase().includes(query.trim().toLowerCase()));

  function openSearch() {
    setQuery("");
    const dialog = searchRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    searchFieldRef.current?.focus();
  }

  useEffect(() => {
    try { setDark(localStorage.getItem(THEME_KEY) === "dark"); } catch {}
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      menuRef.current?.close();
      openSearch();
    };
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeMobile = () => { if (desktop.matches) menuRef.current?.close(); };
    document.addEventListener("keydown", handleShortcut);
    desktop.addEventListener("change", closeMobile);
    return () => {
      document.removeEventListener("keydown", handleShortcut);
      desktop.removeEventListener("change", closeMobile);
    };
  }, []);

  useEffect(() => {
    searchRef.current?.close();
    menuRef.current?.close();
    navRef.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [pathname, compact]);

  function changeTheme() {
    setDark(!dark);
    try { localStorage.setItem(THEME_KEY, dark ? "light" : "dark"); } catch {}
  }

  function renderRail(mobile = false) {
    return (
      <>
        <div className="admin-brand">
          <Link href="/admin" onClick={() => menuRef.current?.close()} aria-label="The People Prop administration">
            <span className="admin-logo"><TppMark /></span>
            <span className="admin-rail-label">The People Prop<small>Administration</small></span>
          </Link>
          {mobile && <button type="button" className="admin-icon-button" aria-label="Close menu" onClick={() => menuRef.current?.close()}><X size={18} /></button>}
        </div>
        <nav ref={mobile ? undefined : navRef} data-lenis-prevent="" className="admin-nav" aria-label="Admin sections">
          {sections.map(group => {
            const expanded = activeGroup === group || !folded.includes(group.title);
            return (
              <section key={group.title}>
                <button type="button" className="admin-group" aria-expanded={expanded}
                  onClick={() => setFolded(current => expanded ? [...current, group.title] : current.filter(title => title !== group.title))}
                  disabled={activeGroup === group}>
                  {group.title}<ChevronDown size={13} />
                </button>
                {(expanded || (compact && !mobile)) && group.items.map(({ href, icon: Icon, label }) => {
                  const count = href === "/admin/notifications" ? counts.alerts : href === "/admin/tickets" ? counts.tickets : 0;
                  return (
                    <Link key={href} href={href} title={label} aria-label={label} aria-current={isAdminSectionActive(pathname, href) ? "page" : undefined}
                      onClick={() => menuRef.current?.close()}>
                      <Icon size={17} /><span className="admin-rail-label">{label}</span>
                      {count > 0 && <span className="admin-nav-count admin-rail-label">{count}</span>}
                    </Link>
                  );
                })}
              </section>
            );
          })}
        </nav>
        <div className="admin-profile">
          <span className="admin-avatar" aria-hidden="true">{(displayName || "A").charAt(0).toUpperCase()}</span>
          <span className="admin-rail-label"><strong>{displayName || "Admin"}</strong><small>{roleNames[role]}</small></span>
          {role === "super_admin" && <Link href="/admin/settings" className="admin-icon-button admin-rail-label" aria-label="Admin settings" onClick={() => menuRef.current?.close()}><Settings size={17} /></Link>}
        </div>
      </>
    );
  }

  return (
    <div className="workspace v2-scope admin-scope admin-workspace" data-admin-design="studio" data-admin-theme={dark ? "dark" : "light"} data-admin-compact={compact}>
      <aside className="admin-rail" aria-label="Workspace navigation">{renderRail()}</aside>
      <dialog ref={menuRef} className="admin-mobile-rail" aria-label="Workspace navigation"
        onClick={event => { if (event.target === event.currentTarget) menuRef.current?.close(); }}>
        <div className="admin-mobile-inner">{renderRail(true)}</div>
      </dialog>
      <div className="admin-main">
        <header className="admin-toolbar">
          <div className="admin-breadcrumb">
            <button type="button" className="admin-icon-button admin-collapse" aria-expanded={!compact} aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCompact(!compact)}><PanelLeft size={18} /></button>
            <button type="button" className="admin-icon-button admin-menu" aria-label="Open menu" onClick={() => menuRef.current?.showModal()}><Menu size={19} /></button>
            <span>{activeGroup?.title ?? "Workspace"}</span><ChevronRight size={13} />
            <strong>{activeItem?.label ?? "Administration"}</strong>
          </div>
          <div className="admin-tools">
            <button type="button" className="admin-find" onClick={openSearch} aria-label="Search admin sections"><Search size={17} /><span>Search sections</span><kbd>Ctrl / ⌘ K</kbd></button>
            <button type="button" className="admin-icon-button" onClick={changeTheme} aria-label={dark ? "Use light theme" : "Use dark theme"}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            {role === "super_admin" && (
              <Link href="/admin/notifications" className="admin-icon-button admin-alerts" aria-label={`Notifications, ${counts.alerts} unread`}>
                <Bell size={18} />{counts.alerts > 0 && <span aria-hidden="true" />}
              </Link>
            )}
          </div>
        </header>
        <main className="admin-content" data-section={activeItem?.href}>{children}</main>
      </div>
      <dialog ref={searchRef} className="admin-search-dialog" onClick={event => { if (event.target === event.currentTarget) searchRef.current?.close(); }} aria-labelledby="admin-search-title">
        <section data-lenis-prevent="">
          <div className="admin-search-title"><h2 id="admin-search-title">Quick search</h2><button type="button" className="admin-icon-button" aria-label="Close search" onClick={() => searchRef.current?.close()}><X size={18} /></button></div>
          <input ref={searchFieldRef} type="search" value={query} aria-label="Find a section" placeholder="Find an admin section" onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") searchRef.current?.querySelector<HTMLAnchorElement>(".admin-results a")?.click(); }} />
          <div className="admin-results">
            {results.map(({ href, label, icon: Icon, group }) => (
              <Link key={href} href={href} onClick={() => searchRef.current?.close()}><Icon size={17} /><span>{label}</span><small>{group}</small></Link>
            ))}
            {!results.length && <p>No sections match your search.</p>}
          </div>
        </section>
      </dialog>
    </div>
  );
}
