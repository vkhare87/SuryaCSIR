import { NavLink } from 'react-router-dom';
import { Calendar as CalendarIcon, CheckSquare, LayoutDashboard, Menu } from 'lucide-react';
import clsx from 'clsx';

export interface MobileNavProps {
  homePath: string;
  workCount: number;
  canWork: boolean;
  canCalendar: boolean;
  onOpenMenu: () => void;
}

export function MobileNav({
  homePath,
  workCount,
  canWork,
  canCalendar,
  onOpenMenu,
}: MobileNavProps) {
  const items = [
    { to: homePath, label: 'Home', icon: LayoutDashboard, show: true, count: 0 },
    { to: '/work', label: 'Work', icon: CheckSquare, show: canWork, count: workCount },
    { to: '/calendar', label: 'Calendar', icon: CalendarIcon, show: canCalendar, count: 0 },
  ].filter(i => i.show);

  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 bg-surface/90 backdrop-blur-md border-t border-border grid grid-flow-col auto-cols-fr pb-[env(safe-area-inset-bottom)]"
    >
      {items.map(({ to, label, icon: Icon, count }) => (
        <NavLink
          key={to}
          to={to}
          end
          aria-label={count > 0 ? `${label}, ${count} to do` : label}
          className={({ isActive }) => clsx(
            'relative flex flex-col items-center justify-center gap-0.5 py-2 min-h-14 text-[11px] font-medium transition-colors',
            isActive ? 'text-terracotta' : 'text-text-muted',
          )}
        >
          {({ isActive }) => (
            <>
              {isActive && <span className="absolute top-0 inset-x-4 h-[2px] rounded-full bg-terracotta" aria-hidden="true" />}
              <span className="relative">
                <Icon size={20} />
                {count > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] px-1 rounded-full bg-terracotta text-ivory font-mono tabular-nums text-[10px] font-semibold leading-tight text-center"
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </span>
              {label}
            </>
          )}
        </NavLink>
      ))}
      <button
        type="button"
        onClick={onOpenMenu}
        className="flex flex-col items-center justify-center gap-0.5 py-2 min-h-14 text-[11px] font-medium text-text-muted"
      >
        <Menu size={20} />
        Menu
      </button>
    </nav>
  );
}
