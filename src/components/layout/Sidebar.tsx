import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogOut, PanelLeftClose, PanelLeftOpen, Settings as SettingsIcon, X, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import { useFeatureControls } from '../../contexts/FeatureControlContext';
import { ROLE_ROUTES } from '../../constants/roleRoutes';
import { PRIMARY_NAV, type AccessPath } from '../../constants/access';
import { FEATURE_GUIDE } from '../../constants/guide';
import { ALL_NAV_ITEMS, NAV_SECTIONS, type NavItem, type NavSection } from '../../constants/navigation';
import { useDialog } from '../../utils/useDialog';
import { SuryaMark } from '../ui/SuryaMark';
import { navSpring } from '../../utils/motion';

/** The page the user is on: the longest path that matches, so /staff/project never marks /staff too. */
function currentItem(pathname: string, dashboardPath: string): NavItem | undefined {
  return ALL_NAV_ITEMS
    .filter(i => (i.path === '/'
      ? pathname === dashboardPath || pathname === '/'
      : pathname === i.path || pathname.startsWith(`${i.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

const has = (area: NavSection, item: NavItem | undefined) => area.groups.some(g => g.items.some(i => i === item));

function Count({ n }: { n: number }) {
  return (
    <span className="relative z-10 ml-auto px-1.5 py-0.5 min-w-[20px] text-center rounded-full bg-terracotta/25 text-coral font-mono tabular-nums text-[10px] font-semibold leading-none">
      {n > 99 ? '99+' : n}
    </span>
  );
}

interface PageLinkProps {
  item: NavItem;
  to: string;
  active: boolean;
  badgeCount?: number;
  onNavigate: () => void;
  onPoint: (item: NavItem | null) => void;
}

function PageLink({ item, to, active, badgeCount, onNavigate, onPoint }: PageLinkProps) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      onMouseEnter={() => onPoint(item)}
      onMouseLeave={() => onPoint(null)}
      onFocus={() => onPoint(item)}
      onBlur={() => onPoint(null)}
      className={clsx(
        'relative flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors group',
        active ? 'text-ivory font-medium' : 'text-warm-silver hover:text-ivory hover:bg-dark-surface/60',
      )}
    >
      {active && (
        <motion.span
          layoutId="sidebar-active-pill"
          transition={navSpring}
          aria-hidden="true"
          className="absolute inset-0 rounded-lg bg-dark-surface shadow-[inset_2px_0_0_var(--color-terracotta)]"
        />
      )}
      <item.icon size={17} aria-hidden="true" className={clsx('relative z-10 shrink-0 transition-colors', active ? 'text-terracotta' : 'group-hover:text-ivory')} />
      <span className="relative z-10 truncate">{item.label}</span>
      {badgeCount != null && badgeCount > 0 && <Count n={badgeCount} />}
    </Link>
  );
}

function StripButton({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex flex-col items-center gap-1 py-2 text-[11px] text-warm-silver hover:text-ivory hover:bg-dark-surface/60 transition-colors"
    >
      <Icon size={18} aria-hidden="true" />
      {label}
    </button>
  );
}

interface SidebarProps {
  isMobile: boolean;
  deviceType: string;
  mobileOpen: boolean;
  badges?: Record<string, number>;
  onCloseMobile: () => void;
  onOpenSettings: () => void;
}

/** Left panel: a strip of areas, and the pages of one area beside it. Choosing an
 *  area only shows its pages; the user stays on the page they are on. */
export function Sidebar({
  isMobile, deviceType, mobileOpen, badges = {}, onCloseMobile, onOpenSettings,
}: SidebarProps) {
  const { role, logout } = useAuth();
  const { canAccess } = useFeatureControls();
  const { pathname } = useLocation();
  const [pinned, setPinned] = useState(true); // the page list stays open beside the strip
  const [peek, setPeek] = useState(false); // the page list floats over the page until the next click
  const [picked, setPicked] = useState<{ areaId: string; path: string } | null>(null);
  const [pointed, setPointed] = useState<NavItem | null>(null);
  const drawerRef = useDialog<HTMLElement>(isMobile && mobileOpen, onCloseMobile);

  // Strip only on a tablet, both on a desktop.
  useEffect(() => {
    if (deviceType === 'tablet') setPinned(false);
    if (deviceType === 'desktop') setPinned(true);
    setPeek(false);
  }, [deviceType]);

  const dashboardPath = role ? ROLE_ROUTES[role] : '/';
  const toRoute = (item: NavItem) => (item.path === '/' ? dashboardPath : item.path);

  // --- 1. The areas and pages this user may open; Home also gets the role's own pages ---
  const areas = NAV_SECTIONS
    .map(area => {
      const groups = area.groups.map(g => ({ ...g, items: g.items.filter(i => canAccess(i.path)) }));
      if (area.id === 'home' && role) {
        const home = area.groups.flatMap(g => g.items);
        const own = (PRIMARY_NAV[role] as string[])
          .map(path => ALL_NAV_ITEMS.find(i => i.path === path))
          // EmpoweredCommittee's dashboard *is* /pms: do not list it twice.
          .filter((i): i is NavItem => i != null && canAccess(i.path) && !home.includes(i) && i.path !== dashboardPath);
        groups.push({ label: 'For you', items: own });
      }
      return { ...area, groups: groups.filter(g => g.items.length > 0) };
    })
    .filter(area => area.groups.length > 0);

  // --- 2. Which area to show ---
  // The one the user picked, until they go to a page that is not in it; then the area of that page.
  const current = currentItem(pathname, dashboardPath);
  const ownArea = areas.find(a => has(a, current) && NAV_SECTIONS.some(s => s.id === a.id && has(s, current)));
  const pickedArea = areas.find(a => a.id === picked?.areaId);
  const shown = (pickedArea && (picked?.path === pathname || has(pickedArea, current)) ? pickedArea : ownArea) ?? areas[0];

  const listOpen = isMobile || pinned || peek;
  const pickArea = (areaId: string) => {
    setPicked({ areaId, path: pathname });
    if (!isMobile && !pinned) setPeek(v => !(v && areaId === shown?.id));
  };
  const onNavigate = () => {
    if (shown) setPicked({ areaId: shown.id, path: pathname });
    setPeek(false);
    setPointed(null);
    if (isMobile) onCloseMobile();
  };

  // --- 3. The strip of areas ---
  const strip = (
    <div className="relative z-10 w-[68px] h-full shrink-0 flex flex-col bg-near-black border-r border-dark-surface">
      <div className="h-16 flex items-center justify-center shrink-0 border-b border-dark-surface">
        <SuryaMark alt="" className="h-10 w-10 rounded-lg p-0.5" />
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-hide py-2">
        {areas.map(area => {
          const isShown = listOpen && area.id === shown?.id;
          const isOwn = area.id === ownArea?.id;
          const waiting = area.groups.some(g => g.items.some(i => (badges[i.path] ?? 0) > 0));
          return (
            <button
              key={area.id}
              type="button"
              aria-pressed={isShown}
              onClick={() => pickArea(area.id)}
              className={clsx(
                'relative w-full flex flex-col items-center gap-1 py-2.5 text-[11px] transition-colors',
                isShown ? 'bg-dark-surface text-ivory font-medium shadow-[inset_3px_0_0_var(--color-terracotta)]'
                  : isOwn ? 'text-ivory hover:bg-dark-surface/60'
                    : 'text-warm-silver hover:text-ivory hover:bg-dark-surface/60',
              )}
            >
              <area.icon size={19} aria-hidden="true" className={isShown || isOwn ? 'text-terracotta' : undefined} />
              {area.label}
              {waiting && (
                <span className="absolute top-2 right-4 h-2 w-2 rounded-full bg-terracotta ring-2 ring-near-black">
                  <span className="sr-only">Something waits for you</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="shrink-0 border-t border-dark-surface py-1">
        {!isMobile && (
          <StripButton
            icon={pinned ? PanelLeftClose : PanelLeftOpen}
            label={pinned ? 'Hide list' : 'Show list'}
            onClick={() => { setPinned(v => !v); setPeek(false); }}
          />
        )}
        <StripButton icon={SettingsIcon} label="Settings" onClick={() => { onOpenSettings(); if (isMobile) onCloseMobile(); }} />
        {isMobile && <StripButton icon={LogOut} label="Sign out" onClick={() => { void logout(); onCloseMobile(); }} />}
      </div>
    </div>
  );

  // --- 4. The pages of the shown area ---
  const list = shown && (
    <div className="h-full flex flex-col min-w-0 flex-1">
      <div className="h-16 flex items-center justify-between px-4 border-b border-dark-surface shrink-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="font-bold text-lg tracking-wider text-ivory font-serif">SURYA</span>
          <span className="text-[10px] font-mono text-warm-silver">AMPRI</span>
        </div>
        {isMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 hover:bg-dark-surface rounded-lg text-warm-silver hover:text-ivory transition-colors"
            aria-label="Close menu"
          >
            <X size={22} />
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-4 [scrollbar-width:thin] [scrollbar-color:var(--color-dark-surface)_transparent]">
        <div className="px-3">
          <h2 className="text-lg font-serif text-ivory leading-tight">{shown.label}</h2>
          <p className="text-xs text-warm-silver mt-1">{shown.about}</p>
        </div>
        {shown.groups.map(group => (
          <section key={group.label} aria-label={group.label} className="mt-4">
            <h3 className="px-3 pb-1 text-xs text-warm-silver">{group.label}</h3>
            {group.items.map(item => (
              <PageLink
                key={item.path}
                item={item}
                to={toRoute(item)}
                active={item === current}
                badgeCount={badges[item.path]}
                onNavigate={onNavigate}
                onPoint={setPointed}
              />
            ))}
          </section>
        ))}
      </div>
      {!isMobile && (
        <p aria-live="polite" className="shrink-0 min-h-20 border-t border-dark-surface px-5 py-3 text-xs text-warm-silver">
          {pointed ? FEATURE_GUIDE[pointed.path as AccessPath] : 'Point at a page to see what it does.'}
        </p>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={onCloseMobile}
              className="fixed inset-0 bg-near-black/50 z-40 backdrop-blur-sm"
            />
            <motion.aside
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label="Main menu"
              tabIndex={-1}
              initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="fixed inset-y-0 left-0 w-80 max-w-[92vw] bg-near-black text-ivory z-50 shadow-ring-dark outline-none"
            >
              <nav aria-label="Main navigation" className="h-full flex">{strip}{list}</nav>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    );
  }

  return (
    <aside
      onKeyDown={e => { if (e.key === 'Escape') setPeek(false); }}
      className="relative h-full bg-near-black text-ivory z-30 shrink-0"
    >
      {peek && <div aria-hidden="true" onClick={() => setPeek(false)} className="fixed inset-0" />}
      <nav aria-label="Main navigation" className="h-full flex">
        {strip}
        {listOpen && (
          <div className={clsx('w-56 h-full bg-near-black', !pinned && 'absolute left-full top-0 z-10 shadow-[var(--shadow-e4)]')}>
            {list}
          </div>
        )}
      </nav>
    </aside>
  );
}
