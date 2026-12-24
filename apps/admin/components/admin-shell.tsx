"use client";

import { SignOutButton, UserButton } from "@clerk/nextjs";
import { ClientOnly } from "@repo/ui/components/client-only";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Brand } from "@repo/ui/components/brand";
import { Button } from "@repo/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui/components/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@repo/ui/components/sheet";
import { BRAND } from "@repo/ui/lib/brand";
import { cn } from "@repo/ui/lib/utils";
import {
  BellIcon,
  BookMarkedIcon,
  BookOpenIcon,
  ChartNoAxesCombinedIcon,
  ChevronsUpDownIcon,
  CircleUserRoundIcon,
  ClipboardCheckIcon,
  FeatherIcon,
  HouseIcon,
  LogOutIcon,
  MegaphoneIcon,
  MenuIcon,
  MessageSquareWarningIcon,
  MessagesSquareIcon,
  PanelLeftIcon,
  ScrollTextIcon,
  UserRoundCheckIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { AttentionItem } from "@/lib/attention";
import { initials } from "@/lib/format";
import type { AdminSection } from "@/lib/navigation";

const ICONS: Record<AdminSection["href"], LucideIcon> = {
  "/": HouseIcon,
  "/content": BookOpenIcon,
  "/plans": BookMarkedIcon,
  "/announcements": MegaphoneIcon,
  "/comments": MessagesSquareIcon,
  "/analytics": ChartNoAxesCombinedIcon,
  "/pastor": UserRoundCheckIcon,
  "/contributors": FeatherIcon,
  "/users": UsersRoundIcon,
  "/audit": ScrollTextIcon,
};

const ATTENTION_ICONS: Record<AttentionItem["key"], LucideIcon> = {
  review: ClipboardCheckIcon,
  changes: FeatherIcon,
  comments: MessageSquareWarningIcon,
};

interface Person {
  name: string | null;
  role: string;
}

const focus = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring";

function SidebarContent({
  sections,
  attention,
  person,
  compact = false,
  onNavigate = () => undefined,
}: {
  sections: AdminSection[];
  attention: AttentionItem[];
  person: Person;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const path = usePathname();
  const badgeFor = (href: string) =>
    attention.find((item) => item.href.split("?")[0] === href);

  return (
    <div className="on-navy flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <Link
        href="/"
        onClick={onNavigate}
        className={cn(
          "flex h-20 shrink-0 items-center rounded-md px-6 text-sidebar-accent-foreground",
          compact && "justify-center px-0",
          focus,
        )}
      >
        <Brand label={BRAND.adminLabel} compact={compact} />
      </Link>
      <nav aria-label="Administration" className="flex-1 overflow-y-auto p-3">
        <ul className="grid gap-1">
          {sections.map((section) => {
            const Icon = ICONS[section.href];
            const current =
              section.href === "/"
                ? path === "/"
                : path.startsWith(section.href);
            const badge = badgeFor(section.href);
            return (
              <li key={section.href}>
                {/* Prefetching every section would spend the API's per-person
                    request allowance on pages nobody asked for. */}
                <Link
                  href={section.href}
                  prefetch={false}
                  onClick={onNavigate}
                  aria-current={current ? "page" : undefined}
                  title={compact ? section.label : undefined}
                  className={cn(
                    "relative flex min-h-11 items-center gap-3 rounded-lg px-3.5 text-sm font-medium transition-colors duration-(--duration-fast) hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground",
                    compact && "justify-center px-0",
                    focus,
                  )}
                >
                  <Icon aria-hidden strokeWidth={1.75} className="size-4.5" />
                  <span className={cn(compact && "sr-only")}>
                    {section.label}
                  </span>
                  {badge !== undefined && (
                    <span
                      className={cn(
                        "ml-auto min-w-6 rounded-full bg-sidebar-foreground/20 px-1.5 py-0.5 text-center text-xs font-semibold text-sidebar-accent-foreground tabular-nums",
                        compact && "absolute top-0.5 right-0.5 min-w-5 py-0",
                      )}
                    >
                      {badge.count}
                      <span className="sr-only"> waiting</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-sidebar-border p-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              "flex min-h-14 w-full items-center gap-3 rounded-lg px-2.5 text-left hover:bg-sidebar-accent/60",
              compact && "justify-center px-0",
              focus,
            )}
          >
            <Avatar className="size-9">
              <AvatarFallback className="bg-gold text-sm font-semibold text-primary">
                {initials(person.name)}
              </AvatarFallback>
            </Avatar>
            <span className={cn("min-w-0 flex-1", compact && "sr-only")}>
              <span className="block truncate text-sm font-semibold text-sidebar-accent-foreground">
                {person.name ?? "Your account"}
              </span>
              <span className="block truncate text-xs text-sidebar-muted">
                {person.role}
              </span>
            </span>
            {!compact && (
              <ChevronsUpDownIcon
                aria-hidden
                className="size-4 text-sidebar-muted"
              />
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuItem asChild className="min-h-11 md:min-h-9">
              <Link href="/account" onClick={onNavigate}>
                <CircleUserRoundIcon aria-hidden />
                Your account
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <SignOutButton>
              <DropdownMenuItem className="min-h-11 md:min-h-9">
                <LogOutIcon aria-hidden />
                Sign out
              </DropdownMenuItem>
            </SignOutButton>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function Notifications({ items }: { items: AttentionItem[] }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <BellIcon aria-hidden className="size-5" />
          <span className="sr-only">
            Notifications{total > 0 && `, ${total} waiting`}
          </span>
          {total > 0 && (
            <span
              aria-hidden
              className="absolute top-0.5 right-0.5 min-w-4.5 rounded-full bg-destructive px-1 text-center text-2xs leading-4.5 font-semibold text-destructive-foreground tabular-nums"
            >
              {total > 99 ? "99+" : total}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[90vw]">
        <DropdownMenuLabel>Waiting for you</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-5 text-center text-sm text-muted-foreground">
            Nothing is waiting. You are up to date.
          </p>
        ) : (
          items.map((item) => {
            const Icon = ATTENTION_ICONS[item.key];
            return (
              <DropdownMenuItem key={item.key} asChild className="min-h-11">
                <Link href={item.href}>
                  <Icon aria-hidden />
                  {item.text}
                </Link>
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AdminShell({
  sections,
  attention,
  person,
  initiallyCollapsed,
  children,
}: {
  sections: AdminSection[];
  attention: AttentionItem[];
  person: Person;
  initiallyCollapsed: boolean;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);

  const toggle = () => {
    // A display preference only; the server reads it to avoid a jump on load.
    document.cookie = `admin-sidebar=${collapsed ? "open" : "collapsed"}; path=/; max-age=31536000; samesite=lax`;
    setCollapsed(!collapsed);
  };

  return (
    <div className="flex min-h-dvh">
      <a
        href="#content"
        className="fixed top-2 left-2 z-50 -translate-y-20 rounded-md bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0"
      >
        Skip to content
      </a>
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 overflow-hidden transition-[width] duration-(--duration-base) ease-calm lg:block",
          collapsed ? "w-18" : "w-62",
        )}
      >
        <SidebarContent
          sections={sections}
          attention={attention}
          person={person}
          compact={collapsed}
        />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b bg-card/95 px-3 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="lg:hidden">
                  <MenuIcon aria-hidden className="size-5" />
                  <span className="sr-only">Menu</span>
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="w-[min(18rem,85vw)] on-navy border-0 bg-sidebar p-0 text-sidebar-foreground"
              >
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <SheetDescription className="sr-only">
                  Sections of the administration
                </SheetDescription>
                <SidebarContent
                  sections={sections}
                  attention={attention}
                  person={person}
                  onNavigate={() => setMenuOpen(false)}
                />
              </SheetContent>
            </Sheet>
            <Button
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              aria-expanded={!collapsed}
              onClick={toggle}
            >
              <PanelLeftIcon aria-hidden className="size-5" />
              <span className="sr-only">Sidebar</span>
            </Button>
            <Brand
              label={BRAND.adminLabel}
              className="text-foreground lg:hidden"
            />
          </div>
          <div className="flex items-center gap-3">
            <Notifications items={attention} />
            <ClientOnly
              fallback={<span aria-hidden className="block size-11" />}
            >
              <UserButton />
            </ClientOnly>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
