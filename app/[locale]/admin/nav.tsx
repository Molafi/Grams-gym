"use client";

import { useTranslations } from "next-intl";
import { Boxes, CalendarDays, ClipboardList, CreditCard, Dumbbell, FileText, ImageIcon, LayoutDashboard, Logs, Megaphone, MessageCircle, QrCode, ScrollText, Tags, Upload, Users } from "lucide-react";
import { Link, usePathname } from "@/lib/i18n/navigation";

/**
 * STAFF accounts are the coaches: they only get their own trainees. Everything else is for
 * admins (each page and action checks the role itself as well).
 */
const ITEMS = [
  { key: "dashboard", href: "/admin", Icon: LayoutDashboard, min: "ADMIN" },
  { key: "subscriptions", href: "/admin/subscriptions", Icon: CreditCard, min: "ADMIN" },
  { key: "members", href: "/admin/members", Icon: Users, min: "ADMIN" },
  { key: "broadcast", href: "/admin/broadcast", Icon: MessageCircle, min: "ADMIN" },
  { key: "banners", href: "/admin/banners", Icon: Megaphone, min: "ADMIN" },
  { key: "trainees", href: "/admin/trainees", Icon: Dumbbell, min: "STAFF" },
  { key: "calendar", href: "/admin/calendar", Icon: CalendarDays, min: "STAFF" },
  { key: "checkin", href: "/admin/checkin", Icon: QrCode, min: "ADMIN" },
  { key: "orders", href: "/admin/orders", Icon: ClipboardList, min: "ADMIN" },
  { key: "products", href: "/admin/products", Icon: Boxes, min: "ADMIN" },
  { key: "plans", href: "/admin/plans", Icon: Tags, min: "ADMIN" },
  { key: "content", href: "/admin/content", Icon: FileText, min: "ADMIN" },
  { key: "media", href: "/admin/media", Icon: ImageIcon, min: "ADMIN" },
  { key: "import", href: "/admin/import", Icon: Upload, min: "ADMIN" },
  { key: "webhooks", href: "/admin/webhooks", Icon: Logs, min: "ADMIN" },
  { key: "audit", href: "/admin/audit", Icon: ScrollText, min: "ADMIN" },
] as const;

export function AdminNav({ role, horizontal = false }: { role: "MEMBER" | "STAFF" | "ADMIN"; horizontal?: boolean }) {
  const t = useTranslations("admin.nav");
  const pathname = usePathname();
  const items = ITEMS.filter((i) => i.min === "STAFF" || role === "ADMIN");
  return (
    <nav aria-label="Admin">
      <ul className={horizontal ? "flex gap-1 overflow-x-auto" : "space-y-0.5"}>
        {items.map(({ key, href, Icon }) => {
          const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
          // A coach's only page is their own list.
          const label = key === "trainees" && role !== "ADMIN" ? t("myTrainees") : t(key);
          return (
            <li key={key} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors ${active ? "bg-white/[.06] text-ink" : "text-muted hover:text-ink"}`}
              >
                <Icon className={`h-4 w-4 ${active ? "text-ember" : ""}`} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
