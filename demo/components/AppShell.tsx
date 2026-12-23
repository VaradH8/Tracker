"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  FolderKanban,
  Repeat,
  Users,
  Settings,
  CalendarCheck,
  ListTodo,
  Sun,
  Bell,
  ChevronDown,
  LogOut,
  Briefcase,
  ScrollText,
  Search,
  Menu,
  X,
  CalendarClock,
  Users2,
  CalendarRange,
  ClipboardCheck,
  UserCheck,
  Network,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "./Logo";
import { BRAND_NAVY, BrandPanel } from "./InventiveBrand";
import { NotificationsPanel } from "./NotificationsPanel";
import { CommandPalette } from "./CommandPalette";
import { useRole, type Role, ROLE_LABELS, landingFor, roleLabelOf } from "@/lib/role";
import { labelOf, useAccounts, type Account } from "@/lib/account-store";
import { canAccess } from "@/lib/access";
import { useNotifications } from "@/lib/notifications-store";
import { SectionErrorBoundary } from "./SectionErrorBoundary";
import { ShellSkeleton } from "./Skeleton";
import { TRACKER_WELCOME, WelcomeCard } from "./WelcomeCard";

type NavItem = {
  href: string;
  label: string;
  Icon: typeof LayoutDashboard;
};

const NAV: Record<Role, NavItem[]> = {
  // Analytics and Leaves are off the Admin sidebar but still reachable by
  // URL (lib/access.ts is unchanged). Notifications isn't in
  // any role's sidebar: everyone reaches it from the top-bar bell, whose
  // pop-up links to the full page ("View all notifications").
  Admin: [
    { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
    { href: "/projects", label: "Projects", Icon: FolderKanban },
    { href: "/sprints", label: "Sprints", Icon: Repeat },
    { href: "/calendar", label: "Calendar", Icon: CalendarClock },
    { href: "/resources", label: "Resources", Icon: Users },
    { href: "/engagement", label: "Engagement", Icon: CalendarRange },
    { href: "/performance", label: "Performance", Icon: ClipboardCheck },
    { href: "/users", label: "Users", Icon: Users },
    { href: "/our-team", label: "Our Team", Icon: Network },
    { href: "/audit", label: "Audit log", Icon: ScrollText },
    { href: "/settings", label: "Settings", Icon: Settings },
  ],
  Lead: [
    { href: "/my-day", label: "My Day", Icon: Sun },
    { href: "/projects", label: "Projects", Icon: FolderKanban },
    { href: "/sprints", label: "Sprints", Icon: Repeat },
    { href: "/my-tasks", label: "My Tasks", Icon: ListTodo },
    { href: "/team", label: "My team", Icon: Users2 },
    { href: "/calendar", label: "Calendar", Icon: CalendarClock },
    { href: "/resources", label: "Resources", Icon: Users },
    { href: "/engagement", label: "Engagement", Icon: CalendarRange },
    { href: "/performance", label: "Performance", Icon: ClipboardCheck },
    { href: "/our-team", label: "Our Team", Icon: Network },
    { href: "/leaves", label: "Leaves", Icon: CalendarCheck },
  ],
  Coordinator: [
    { href: "/my-day", label: "My Day", Icon: Sun },
    { href: "/projects", label: "Projects", Icon: FolderKanban },
    { href: "/sprints", label: "Sprints", Icon: Repeat },
    { href: "/my-tasks", label: "My Tasks", Icon: ListTodo },
    { href: "/team", label: "My team", Icon: Users2 },
    { href: "/calendar", label: "Calendar", Icon: CalendarClock },
    { href: "/resources", label: "Resources", Icon: Users },
    { href: "/engagement", label: "Engagement", Icon: CalendarRange },
    { href: "/my-performance", label: "My Performance", Icon: UserCheck },
    { href: "/our-team", label: "Our Team", Icon: Network },
    { href: "/leaves", label: "Leaves", Icon: CalendarCheck },
  ],
  // The Co-ordinator's sidebar plus Performance (every review, and the
  // Word download) and Users (HR onboards people). Picked by
  // the account's real role — see navRole below.
  HR: [
    { href: "/my-day", label: "My Day", Icon: Sun },
    { href: "/projects", label: "Projects", Icon: FolderKanban },
    { href: "/sprints", label: "Sprints", Icon: Repeat },
    { href: "/my-tasks", label: "My Tasks", Icon: ListTodo },
    { href: "/team", label: "My team", Icon: Users2 },
    { href: "/calendar", label: "Calendar", Icon: CalendarClock },
    { href: "/resources", label: "Resources", Icon: Users },
    { href: "/engagement", label: "Engagement", Icon: CalendarRange },
    { href: "/performance", label: "Performance", Icon: ClipboardCheck },
    { href: "/my-performance", label: "My Performance", Icon: UserCheck },
    { href: "/users", label: "Users", Icon: Users },
    { href: "/our-team", label: "Our Team", Icon: Network },
    { href: "/leaves", label: "Leaves", Icon: CalendarCheck },
  ],
  BusinessDeveloper: [
    { href: "/projects", label: "Projects", Icon: FolderKanban },
    { href: "/clients", label: "Clients", Icon: Briefcase },
    { href: "/calendar", label: "Calendar", Icon: CalendarClock },
    { href: "/our-team", label: "Our Team", Icon: Network },
    { href: "/leaves", label: "Leaves", Icon: CalendarCheck },
  ],
  Developer: [
    { href: "/my-tasks", label: "My Tasks", Icon: ListTodo },
    { href: "/projects", label: "Projects", Icon: FolderKanban },
    { href: "/sprints", label: "Sprints", Icon: Repeat },
    { href: "/my-performance", label: "My Performance", Icon: UserCheck },
    { href: "/calendar", label: "Calendar", Icon: CalendarClock },
    { href: "/our-team", label: "Our Team", Icon: Network },
    { href: "/leaves", label: "Leaves", Icon: CalendarCheck },
  ],
};

// Avatar fills behind white initials: the *Text shades, because white on
// the bright red/yellow/green is 1.9–3.9:1 — under WCAG AA for text.
const ROLE_COLOR: Record<Role, string> = {
  Admin: "bg-brand-redText",
  Lead: "bg-brand-blue",
  Coordinator: "bg-brand-blue",
  HR: "bg-brand-blue",
  BusinessDeveloper: "bg-brand-yellowText",
  Developer: "bg-brand-greenText",
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function AppShell({ children }: { children: ReactNode }) {
  const { current, hydrated } = useAccounts();
  const [role] = useRole();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isSignedIn = current != null;
  // Sidebar and page access follow the account's real role: HR shares the
  // Co-ordinator's access everywhere else (useRole), but has its own
  // sidebar and the Users page.
  const navRole: Role = current?.role ?? role;
  const allowed = canAccess(navRole, pathname);
  const items = NAV[navRole];

  useEffect(() => {
    if (!hydrated) return;
    if (!isSignedIn) {
      router.replace("/login");
      return;
    }
    if (!allowed) {
      router.replace(landingFor(role));
    }
  }, [hydrated, isSignedIn, allowed, role, router]);

  // Lock body scroll while the app shell is mounted — the sidebar and top
  // bar stay fixed; only <main> scrolls. Restoring on unmount keeps /login
  // and /signup (which use min-h-screen) able to scroll on short viewports.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  if (!hydrated) {
    return (
      <ShellSkeleton />
    );
  }

  if (!isSignedIn) {
    return (
      <div className="min-h-screen bg-ink-50 grid place-items-center p-6">
        <div className="card p-8 max-w-md text-center">
          <h1 className="font-heading text-xl font-semibold mb-2">
            Sign in required
          </h1>
          <p className="text-sm text-ink-500">Taking you to the login page…</p>
        </div>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="min-h-screen bg-ink-50 grid place-items-center p-6">
        <div className="card p-8 max-w-md text-center">
          <h1 className="font-heading text-xl font-semibold mb-2">
            Redirecting…
          </h1>
          <p className="text-sm text-ink-500">
            That page isn't available for your role ({ROLE_LABELS[navRole]}).
            Taking you somewhere you can work.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden bg-ink-50 flex flex-col">
      <div className="flex flex-1 min-h-0">
        <Sidebar items={items} />
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          <TopBar
            account={current!}
            onOpenNav={() => setMobileNavOpen(true)}
          />
          <main className="flex-1 overflow-y-auto">
            {/* A crash in the page keeps the sidebar and top bar usable. */}
            <SectionErrorBoundary label="This page" resetKey={pathname}>
              {/* First-run tips, on the role's landing page only. */}
              {pathname === landingFor(navRole) && (
                <WelcomeCard
                  className="max-w-container-wide mx-auto px-6 pt-6"
                  storageKey={`welcome:tracker:${current!.id}`}
                  firstName={current!.name.trim().split(/\s+/)[0]}
                  {...TRACKER_WELCOME[navRole]}
                />
              )}
              {children}
            </SectionErrorBoundary>
          </main>
        </div>
      </div>
      <MobileNav
        items={items}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
      />
      <CommandPalette />
    </div>
  );
}

const NAV_ACTIVE =
  "flex items-center gap-3 px-3 py-2 rounded text-sm font-medium bg-brand-blueBg text-brand-blueText";
const NAV_IDLE =
  "flex items-center gap-3 px-3 py-2 rounded text-sm font-medium text-ink-700 hover:bg-ink-100";

function navIsActive(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/" && pathname.startsWith(href));
}

/** The sidebar's links — shared by the desktop rail and the phone
 *  slide-over so the two can't drift apart. Same list, order and styling as
 *  before; aria-current tells screen readers which page is open. */
function NavLinks({
  items,
  onNavigate,
}: {
  items: NavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
      {items.map((item) => {
        const Icon = item.Icon;
        const active = navIsActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={active ? NAV_ACTIVE : NAV_IDLE}
          >
            <Icon size={16} aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function Sidebar({ items }: { items: NavItem[] }) {
  return (
    <aside className="hidden md:flex w-60 shrink-0 bg-white border-r border-ink-200 flex-col">
      {/* The same brand panel as the Engineering rail, so the two modules
          read as one product. Navy by necessity too: the wordmark is
          white. See components/InventiveBrand. */}
      <div className="border-b border-ink-200">
        <BrandPanel label="Tracker" className="px-5 h-14 w-full" height={26} />
      </div>
      <NavLinks items={items} />
      <div className="px-5 py-3 border-t border-ink-200 text-xs text-ink-400">
        v1.0
      </div>
    </aside>
  );
}

/* Slide-in navigation for phones — the desktop sidebar is hidden below md. */
function MobileNav({
  items,
  open,
  onClose,
}: {
  items: NavItem[];
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="md:hidden fixed inset-0 z-[70] flex">
      <aside className="w-64 max-w-[82vw] bg-white border-r border-ink-200 flex flex-col h-full motion-safe:animate-slide-in-left">
        <div
          className="h-14 flex items-center justify-between px-5 border-b border-ink-200"
          style={{ background: BRAND_NAVY }}
        >
          <BrandPanel label="Tracker" height={22} subdued />
          {/* Light on the dark bar — ink-500 on navy is barely visible. */}
          <button
            onClick={onClose}
            aria-label="Close navigation"
            className="tap-target p-1.5 -mr-1.5 rounded text-white/70 hover:text-white hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>
        <NavLinks items={items} onNavigate={onClose} />
        <div className="px-5 py-3 border-t border-ink-200 text-xs text-ink-400">
          v1.0
        </div>
      </aside>
      <div
        className="flex-1 bg-ink-900/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
    </div>
  );
}

function TopBar({
  account,
  onOpenNav,
}: {
  account: Account;
  onOpenNav: () => void;
}) {
  const router = useRouter();
  const { signOut } = useAccounts();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const person = labelOf(account);
  const initials = initialsFor(account.name);
  const avatarColor = ROLE_COLOR[account.role];
  const { unreadCount } = useNotifications();
  const unread = unreadCount(person);

  // Close any open top-bar dropdown on an outside click or Escape.
  useEffect(() => {
    if (!profileOpen && !notifOpen) return;
    function closeAll() {
      setProfileOpen(false);
      setNotifOpen(false);
    }
    function onDown(e: MouseEvent) {
      if (!(e.target as HTMLElement).closest("[data-tb-dropdown]")) closeAll();
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") closeAll();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, [profileOpen, notifOpen]);

  function doSignOut() {
    setProfileOpen(false);
    signOut();
    router.replace("/login");
  }

  return (
    <header className="h-14 shrink-0 bg-white border-b border-ink-200 flex items-center justify-end gap-2 px-6 z-30">
      <div className="md:hidden flex items-center gap-1 mr-auto">
        <button
          onClick={onOpenNav}
          aria-label="Open navigation"
          className="tap-target p-2 -ml-2 rounded text-ink-700 hover:bg-ink-100"
        >
          <Menu size={20} />
        </button>
        <BrandPanel label="Tracker" height={22} subdued className="rounded px-2.5 py-1.5" />
      </div>

      <button
        onClick={() =>
          window.dispatchEvent(new Event("open-command-palette"))
        }
        className="hidden md:flex items-center gap-2 mr-auto px-3 py-1.5 rounded border border-ink-200 text-xs text-ink-400 hover:bg-ink-100"
        title="Search (Ctrl/Cmd + K)"
      >
        <Search size={14} />
        <span>Search…</span>
        <kbd className="border border-ink-200 rounded px-1 text-xs">
          ⌘K
        </kbd>
      </button>

      <div className="relative" data-tb-dropdown>
        <button
          aria-label="Notifications"
          onClick={() => setNotifOpen((v) => !v)}
          className="tap-target p-2 rounded-full text-ink-500 hover:bg-ink-100 relative"
        >
          <Bell size={18} />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-brand-redText text-white text-xs font-medium grid place-items-center">
              {unread}
            </span>
          )}
        </button>
        {notifOpen && (
          <NotificationsPanel
            person={person}
            onClose={() => setNotifOpen(false)}
          />
        )}
      </div>

      <div className="relative" data-tb-dropdown>
        <button
          onClick={() => setProfileOpen((v) => !v)}
          className="flex items-center gap-2 px-2 py-1 rounded hover:bg-ink-100"
        >
          <div
            className={`w-8 h-8 rounded-full ${avatarColor} text-white grid place-items-center font-heading font-medium text-sm`}
          >
            {initials}
          </div>
          <span className="text-sm text-ink-700 hidden sm:block">{person}</span>
          <ChevronDown size={14} className="text-ink-500" />
        </button>
        {profileOpen && (
          <div className="absolute right-0 mt-2 w-64 card p-2 z-50">
            <div className="px-3 py-2 border-b border-ink-100 mb-1">
              <div className="text-sm font-medium truncate">{account.name}</div>
              <div className="text-xs text-ink-500 truncate">
                {account.email}
              </div>
              <div className="text-xs text-ink-500 mt-0.5">
                Signed in as{" "}
                <span className="font-medium">{roleLabelOf(account)}</span>
              </div>
            </div>
            <Link
              href="/profile"
              onClick={() => setProfileOpen(false)}
              className="block px-3 py-1.5 rounded text-sm hover:bg-ink-100"
            >
              Profile
            </Link>
            {account.role === "Admin" && (
              <Link
                href="/settings"
                onClick={() => setProfileOpen(false)}
                className="block px-3 py-1.5 rounded text-sm hover:bg-ink-100"
              >
                Settings
              </Link>
            )}
            <hr className="my-1 border-ink-100" />
            <button
              type="button"
              onClick={doSignOut}
              className="flex items-center gap-2 px-3 py-1.5 rounded text-sm text-ink-700 hover:bg-ink-100 w-full text-left"
            >
              <LogOut size={14} /> Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
