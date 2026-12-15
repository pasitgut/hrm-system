"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  RiAccountCircleLine,
  RiCalendarTodoLine,
  RiDashboardLine,
  RiDatabase2Line,
  RiArchiveLine,
  RiErrorWarningLine,
  RiFileChartLine,
  RiFileTextLine,
  RiLogoutBoxRLine,
  RiMessage2Line,
  RiMoneyDollarCircleLine,
  RiMoonLine,
  RiMenu2Line,
  RiSettings4Line,
  RiShieldCheckLine,
  RiShieldUserLine,
  RiSidebarFoldLine,
  RiSidebarUnfoldLine,
  RiSunLine,
  RiTeamLine,
  RiTimerLine,
  RiTaskLine,
  RiUploadCloud2Line,
  RiUserLine,
} from "@remixicon/react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cx } from "@/utils/cx";
import {
  canManageUserPermissions,
} from "@/lib/auth/permissions";
import { canAccessPage } from "@/lib/auth/page-access";
import { logout } from "@/lib/client/auth";
import { getRoleShortLabel, normalizeRole } from "@/lib/auth/roles";
import { DEFAULT_INTEGRATION_STATUS } from "@/lib/integrations/constants";
import {
  DatabaseStatusBanner,
  GlobalIntegrationBanner,
  IntegrationProvider,
  useHrmIntegrations,
} from "@/components/hrm/IntegrationNotice";

const RoleContext = createContext(null);

export function useHrmRole() {
  return useContext(RoleContext);
}

export { useHrmIntegrations };

const baseGroups = [
  {
    label: "ภาพรวม",
    items: [
      { key: "overview", label: "ภาพรวม", icon: RiDashboardLine, href: "/" },
      { key: "profile", label: "โปรไฟล์ของฉัน", icon: RiAccountCircleLine, href: "/profile" },
    ],
  },
  {
    label: "การทำงาน",
    items: [
      { key: "employees", label: "พนักงาน", icon: RiUserLine, href: "/employees" },
      { key: "work", label: "ติดตามงาน", icon: RiTaskLine, href: "/work-tracking" },
      { key: "ot", label: "ทำงานล่วงเวลา", icon: RiTimerLine, href: "/ot" },
      { key: "leave", label: "วันลา", icon: RiCalendarTodoLine, href: "/leave" },
      { key: "assets", label: "ทรัพย์สิน", icon: RiArchiveLine, href: "/assets" },
    ],
  },
  {
    label: "ข้อมูลและรายงาน",
    items: [
      { key: "payroll", label: "เงินเดือน", icon: RiMoneyDollarCircleLine, href: "/payroll" },
      { key: "reports", label: "รายงาน", icon: RiFileChartLine, href: "/reports" },
    ],
  },
];

function getInitials(name, email) {
  if (name) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const initials = parts.slice(0, 2).map((part) => part[0]).join("");
    if (initials) return initials.toUpperCase();
  }
  return (email || "??").slice(0, 2).toUpperCase();
}

function NavigationLink({ item, active, collapsed = false, onNavigate }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      title={collapsed ? item.label : undefined}
      onClick={onNavigate}
      className={cx(
        "group relative flex min-h-10 min-w-0 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-primary/10 font-semibold text-primary"
          : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className={cx("min-w-0 truncate", collapsed && "lg:sr-only")}>{item.label}</span>
    </Link>
  );
}

function NavigationGroups({ groups, active, collapsed = false, onNavigate, mobile = false }) {
  return (
    <nav aria-label={mobile ? "เมนูหลักบนมือถือ" : "เมนูหลัก"} className={cx("min-w-0", mobile && "grid grid-cols-2 gap-x-2 gap-y-1")}>
      {groups.map((group) => (
        <section key={group.label} className={cx("min-w-0", mobile ? "contents" : "mb-5 last:mb-0")}>
          <h2 className={cx("px-3 pb-1 text-[11px] font-semibold leading-5 tracking-wide text-muted-foreground", mobile && "col-span-2 pt-2 first:pt-0", collapsed && !mobile && "lg:sr-only")}>
            {group.label}
          </h2>
          <div className={cx("space-y-0.5", mobile && "contents")}>
            {group.items.map((item) => (
              <NavigationLink
                key={item.key}
                item={item}
                active={active === item.key}
                collapsed={collapsed && !mobile}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </section>
      ))}
    </nav>
  );
}

function Header({ displayName, darkMode, onToggleTheme, collapsed, onToggleSidebar, mobileMenuOpen, onToggleMobileMenu }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background px-4 sm:px-6">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="hidden lg:inline-flex"
        aria-label={collapsed ? "ขยายเมนูด้านข้าง" : "ย่อเมนูด้านข้าง"}
        aria-expanded={!collapsed}
        onClick={onToggleSidebar}
      >
        {collapsed ? <RiSidebarUnfoldLine aria-hidden="true" /> : <RiSidebarFoldLine aria-hidden="true" />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label={mobileMenuOpen ? "ปิดเมนูหลัก" : "เปิดเมนูหลัก"}
        aria-controls="mobile-navigation"
        aria-expanded={mobileMenuOpen}
        onClick={onToggleMobileMenu}
      >
        <RiMenu2Line aria-hidden="true" />
      </Button>
      <div className="flex min-w-0 items-center gap-2 lg:hidden">
        <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground" aria-hidden="true">
          <RiUserLine className="size-4" />
        </span>
        <span className="truncate text-sm font-semibold">HRM</span>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Link
          href="/profile"
          title={displayName ? `${displayName} · โปรไฟล์ของฉัน` : "ดูโปรไฟล์ของฉัน"}
          className="hidden max-w-48 truncate rounded px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline"
        >
          {displayName}
        </Link>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={darkMode ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด"}
          onClick={onToggleTheme}
        >
          {darkMode ? <RiSunLine aria-hidden="true" /> : <RiMoonLine aria-hidden="true" />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="ออกจากระบบ"
          onClick={() => void logout()}
        >
          <RiLogoutBoxRLine aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}

export default function HrmShell({
  children,
  user = null,
  permissions = [],
  employeeName = null,
  employeeCode = null,
  integrations = DEFAULT_INTEGRATION_STATUS,
  dbStatus = null,
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  // Match section prefixes so nested routes (e.g. /assets/inventory) keep their
  // parent item highlighted in the sidebar.
  const active = pathname?.startsWith("/profile") ? "profile"
    : pathname?.startsWith("/work-tracking") ? "work"
    : pathname?.startsWith("/ot") ? "ot"
    : pathname?.startsWith("/payroll") ? "payroll"
      : pathname?.startsWith("/leave") ? "leave"
        : pathname?.startsWith("/assets") ? "assets"
          : pathname?.startsWith("/employees") ? "employees"
          : pathname?.startsWith("/documents") ? "documents"
            : pathname?.startsWith("/approvals") ? "approvals"
              : pathname?.startsWith("/reports") ? "reports"
                : pathname?.startsWith("/meetings") ? "meetings"
                  : pathname?.startsWith("/feedback") ? "feedback"
                    : pathname?.startsWith("/internal-errors") ? "internal_errors"
                      : pathname?.startsWith("/settings/permissions") ? "permissions"
                        : pathname?.startsWith("/settings/admin-data") ? "admin_data"
                          : pathname?.startsWith("/settings/import") ? "import"
                            : pathname?.startsWith("/settings") ? "settings"
                              : "overview";
  const groups = useMemo(() => {
    const nextGroups = baseGroups.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.key === "employees") return canAccessPage(permissions, "employees");
        if (item.key === "work") return canAccessPage(permissions, "work");
        if (item.key === "ot") return canAccessPage(permissions, "ot");
        if (item.key === "leave") return canAccessPage(permissions, "leave");
        if (item.key === "assets") return canAccessPage(permissions, "assets");
        if (item.key === "payroll") return canAccessPage(permissions, "payroll");
        if (item.key === "reports") return canAccessPage(permissions, "reports");
        return true;
      }),
    }));
    const workGroup = nextGroups.find((group) => group.label === "การทำงาน");
    if (canAccessPage(permissions, "documents")) {
      workGroup?.items.splice(1, 0, { key: "documents", label: "เอกสาร", icon: RiFileTextLine, href: "/documents" });
    }
    if (canAccessPage(permissions, "approvals")) {
      workGroup?.items.push({ key: "approvals", label: "รออนุมัติ", icon: RiShieldCheckLine, href: "/approvals" });
    }
    const visibleGroups = nextGroups.filter((group) => group.items.length > 0);
    const meetingItems = [];
    if (canAccessPage(permissions, "meetings")) {
      meetingItems.push({ key: "meetings", label: "การประชุม", icon: RiTeamLine, href: "/meetings" });
    }
    if (canAccessPage(permissions, "feedback")) {
      meetingItems.push({ key: "feedback", label: "ฟีดแบคลูกค้า", icon: RiMessage2Line, href: "/feedback" });
    }
    if (canAccessPage(permissions, "internal_errors")) {
      meetingItems.push({ key: "internal_errors", label: "ความผิดพลาดภายใน", icon: RiErrorWarningLine, href: "/internal-errors" });
    }
    if (meetingItems.length > 0) {
      visibleGroups.push({
        label: "การประชุมและฟีดแบค",
        items: meetingItems,
      });
    }
    const systemItems = [];
    if (canAccessPage(permissions, "settings")) {
      systemItems.push({ key: "settings", label: "ตั้งค่า", icon: RiSettings4Line, href: "/settings" });
    }
    if (canManageUserPermissions(permissions)) {
      systemItems.push({ key: "permissions", label: "สิทธิ์การเข้าถึง", icon: RiShieldUserLine, href: "/settings/permissions" });
    }
    if (canAccessPage(permissions, "import")) {
      systemItems.push({ key: "import", label: "นำเข้าข้อมูล", icon: RiUploadCloud2Line, href: "/settings/import" });
    }
    if (user?.isSystemAdmin || canAccessPage(permissions, "admin_data")) {
      systemItems.push({ key: "admin_data", label: "จัดการฐานข้อมูล", icon: RiDatabase2Line, href: "/settings/admin-data" });
    }
    if (systemItems.length > 0) {
      visibleGroups.push({
        label: "ระบบ",
        items: systemItems,
      });
    }
    return visibleGroups;
  }, [permissions, user?.isSystemAdmin]);
  const userRole = normalizeRole(user?.role);
  const roleContextValue = useMemo(
    () => (user ? {
      role: userRole,
      permissions,
      employeeId: user.employeeId,
      employeeCode,
      email: user.email,
      isSystemAdmin: Boolean(user.isSystemAdmin),
    } : null),
    [user, userRole, permissions, employeeCode],
  );
  const displayName = employeeName || user?.email || "";
  const initials = getInitials(employeeName, user?.email);

  useEffect(() => {
    const stored = window.localStorage.getItem("peopleos-theme");
    const dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", dark);
    setDarkMode(dark);
  }, []);

  function toggleTheme() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("peopleos-theme", next ? "dark" : "light");
    setDarkMode(next);
  }

  // Public meeting join links never render HRM chrome, even for signed-in visitors.
  if (pathname?.startsWith("/join/")) {
    return <>{children}</>;
  }

  // Login and forced password setup are standalone screens without app chrome.
  if (!user || user.mustChangePassword) {
    return <>{children}</>;
  }

  // Agreement editing and meeting/feedback workspaces use their own full-screen layout.
  if (
    pathname?.startsWith("/assets/agreements/")
    || pathname?.startsWith("/assets/requests/")
    || pathname === "/meetings"
    || pathname?.startsWith("/meetings/")
    || pathname === "/feedback"
    || pathname?.startsWith("/feedback/")
    || pathname === "/internal-errors"
    || pathname?.startsWith("/internal-errors/")
  ) {
    return (
      <IntegrationProvider value={integrations}>
        <RoleContext.Provider value={roleContextValue}>{children}</RoleContext.Provider>
      </IntegrationProvider>
    );
  }

  return (
    <IntegrationProvider value={integrations}>
      <RoleContext.Provider value={roleContextValue}>
        <div className="min-h-dvh bg-background">
          <aside
            className={cx(
              "fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border bg-sidebar px-2 py-4 transition-[width] duration-150 lg:flex",
              collapsed ? "w-16" : "w-60",
            )}
          >
            <Link href="/" className={cx("mb-6 flex min-h-10 items-center gap-3 rounded-md px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", collapsed && "justify-center px-0")}>
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-primary" aria-hidden="true">
                <RiUserLine className="size-4" />
              </span>
              <span className={cx("min-w-0", collapsed && "lg:sr-only")}>
                <strong className="block truncate text-sm font-semibold">HRM</strong>
                <span className="block truncate text-[11px] leading-4 text-muted-foreground">จัดการงานบุคคล</span>
              </span>
            </Link>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <NavigationGroups groups={groups} active={active} collapsed={collapsed} />
            </div>
            <Link
              href="/profile"
              aria-current={active === "profile" ? "page" : undefined}
              aria-label={collapsed ? `${displayName} · โปรไฟล์ของฉัน` : undefined}
              title={collapsed ? `${displayName} · โปรไฟล์ของฉัน` : "เปิดโปรไฟล์ของฉัน"}
              className={cx(
                "mt-4 flex min-h-10 min-w-0 items-center gap-2 rounded-md border-t border-border px-2 pt-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active === "profile" && "bg-primary/10",
                collapsed && "justify-center px-0",
              )}
            >
              <Avatar initials={initials} color="neutral" size="sm" />
              <div className={cx("min-w-0", collapsed && "lg:sr-only")}>
                <strong className="block truncate text-xs font-medium text-foreground">{displayName}</strong>
                <span className="block truncate text-[11px] leading-4 text-muted-foreground">
                  {user?.isSystemAdmin ? "ผู้ดูแลระบบ" : getRoleShortLabel(userRole)}{employeeCode ? ` · ${employeeCode}` : ""}
                </span>
              </div>
            </Link>
          </aside>
          <div className={cx("min-h-dvh transition-[padding] duration-150", collapsed ? "lg:pl-16" : "lg:pl-60")}>
            <a href="#main-content" className="sr-only z-50 rounded-md bg-background px-4 py-2 text-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-2">
              ข้ามไปยังเนื้อหาหลัก
            </a>
            <Header
              displayName={displayName}
              darkMode={darkMode}
              onToggleTheme={toggleTheme}
              collapsed={collapsed}
              onToggleSidebar={() => setCollapsed((value) => !value)}
              mobileMenuOpen={mobileMenuOpen}
              onToggleMobileMenu={() => setMobileMenuOpen((value) => !value)}
            />
            {mobileMenuOpen ? (
              <div id="mobile-navigation" className="border-b border-border bg-sidebar px-4 py-3 lg:hidden sm:px-6">
                <NavigationGroups groups={groups} active={active} mobile onNavigate={() => setMobileMenuOpen(false)} />
              </div>
            ) : null}
            <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-screen-2xl min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
              <DatabaseStatusBanner dbStatus={dbStatus} />
              <GlobalIntegrationBanner integrations={integrations} />
              {children}
            </main>
          </div>
        </div>
      </RoleContext.Provider>
    </IntegrationProvider>
  );
}
