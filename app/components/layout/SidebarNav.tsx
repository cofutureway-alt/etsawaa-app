import { useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router";

export interface SidebarItem {
  to: string;
  label: string;
  end?: boolean;
  icon?: ReactNode;
  /** Optional counter pill (e.g. pending approvals) — reference `badge-nav`. */
  badge?: number;
  /** Upcoming-phase item: rendered as non-interactive with its phase number. */
  disabled?: boolean;
  phase?: string;
  /** Small amber word beside the label ("New"). */
  tag?: string;
  /** Small amber dot (something waits on this page, e.g. verification). */
  dot?: boolean;
}

export interface SidebarGroup {
  /** Section caption (reference `side-label`). */
  label?: string;
  items: SidebarItem[];
  /** Folded under its label ("More"); opens by itself when one of its pages is open. */
  collapsible?: boolean;
}

/**
 * Panel navigation matching the reference sidebar: dark shell, grouped
 * sections, icon + label rows, active row filled with brand red, optional
 * counter badge, and a collapsed rail (icons only, label via title/aria).
 */
export function SidebarNav({
  groups,
  label,
  collapsed = false,
  onNavigate,
}: {
  groups: SidebarGroup[];
  label: string;
  collapsed?: boolean;
  /** Phone drawer calls this to close itself after a link tap. */
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={label} className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2.5">
      {groups.map((group, groupIndex) => (
        <NavGroup key={group.label ?? groupIndex} group={group} collapsed={collapsed} onNavigate={onNavigate} />
      ))}
    </nav>
  );
}

function NavGroup({ group, collapsed, onNavigate }: { group: SidebarGroup; collapsed: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const holdsCurrent = group.items.some((item) => pathname.startsWith(item.to));
  const [open, setOpen] = useState(holdsCurrent);
  const folded = Boolean(group.collapsible) && !collapsed;
  const items = folded && !(open || holdsCurrent) ? [] : group.items;
  return (
    <div className="flex flex-col gap-0.5">
      {folded ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open || holdsCurrent}
          className="mt-2 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm font-bold text-side-text hover:bg-side-hover hover:text-white"
        >
          {group.label}
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`ms-auto size-4 text-side-muted transition-transform ${open || holdsCurrent ? "rotate-180" : ""}`}><path d="M8 10l4 4 4-4" /></svg>
        </button>
      ) : group.label ? (
        <p className={`px-2.5 pb-1 pt-3.5 text-xs font-black uppercase tracking-[1px] text-side-label ${collapsed ? "sr-only" : ""}`}>
          {group.label}
        </p>
      ) : null}
      <div className={folded ? "flex flex-col gap-0.5 ps-2" : "contents"}>
          {items.map((item) =>
            item.disabled ? (
              <span
                key={item.to}
                aria-disabled="true"
                title={collapsed ? item.label : item.phase}
                className={`flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-2.5 text-sm font-semibold text-side-muted ${
                  collapsed ? "justify-center" : ""
                }`}
              >
                <span aria-hidden="true" className="shrink-0 text-lg leading-none">
                  {item.icon}
                </span>
                <span className={collapsed ? "sr-only" : "truncate"}>{item.label}</span>
                {item.phase ? (
                  <span
                    className={`ms-auto rounded-full bg-featured px-1.5 text-2xs font-extrabold text-ink ${
                      collapsed ? "hidden" : ""
                    }`}
                  >
                    {item.phase}
                  </span>
                ) : null}
              </span>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                // hovering a panel link starts loading the page (code + data), so the click feels instant
                prefetch="intent"
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-md py-2.5 text-sm font-semibold transition-colors duration-150 ${
                    collapsed ? "justify-center px-2.5" : "px-2.5"
                  } ${
                    isActive
                      ? "bg-side-active text-side-active-text shadow-1"
                      : "text-side-text hover:bg-side-hover hover:text-white"
                  }`
                }
              >
                <span aria-hidden="true" className="side-icon relative shrink-0 text-lg leading-none">
                  {item.icon}
                  {collapsed && item.badge ? (
                    <span className="absolute -end-1 -top-1 size-2.5 rounded-full bg-side-badge ring-2 ring-side" />
                  ) : null}
                </span>
                <span className={collapsed ? "sr-only" : "truncate"}>{item.label}</span>
                {item.tag && !(item.badge && item.badge > 0) ? (
                  <span className={`ms-auto rounded-full bg-featured px-2 py-0.5 text-2xs font-extrabold leading-none text-ink ${collapsed ? "hidden" : ""}`}>{item.tag}</span>
                ) : null}
                {item.dot && !(item.badge && item.badge > 0) ? (
                  <span aria-hidden="true" className={`ms-auto size-2 rounded-full bg-featured ${collapsed ? "hidden" : ""}`} />
                ) : null}
                {item.badge !== undefined && item.badge > 0 ? (
                  <span
                    className={`num ms-auto grid h-5 min-w-5 place-items-center rounded-full bg-side-badge px-1.5 text-2xs font-extrabold leading-none text-side-badge-text ${
                      collapsed ? "sr-only" : ""
                    }`}
                  >
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
              </NavLink>
            ),
          )}
      </div>
    </div>
  );
}
