import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bookmark, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { addSavedView, isSavablePath, loadLayoutPrefs, removeSavedView, saveLayoutPref, type SavedView } from '../../lib/home/layoutPrefs';

/** 7.3 F7: save the current page with its filters, and go back to it from any page. */
export function SavedViewsMenu() {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const [views, setViews] = useState<SavedView[]>([]);
  const [name, setName] = useState('');
  const here = pathname + search;

  useEffect(() => {
    if (!user?.id) return;
    let live = true;
    loadLayoutPrefs(user.id).then((p) => { if (live) setViews(p.savedViews); }, () => undefined);
    return () => { live = false; };
  }, [user?.id]);

  const store = (next: SavedView[]) => {
    setViews(next);
    void saveLayoutPref('savedViews', next).catch(() => undefined);
  };

  return (
    <details className="relative">
      <summary aria-label="My saved views" title="My saved views"
        className="list-none cursor-pointer p-2 rounded-lg text-text-muted hover:text-text hover:bg-surface-hover">
        <Bookmark size={16} />
      </summary>
      <div className="absolute right-0 mt-1 w-72 rounded-lg border border-border bg-surface shadow-lg p-3 space-y-2 z-30 text-xs">
        <p className="font-semibold text-text">My views</p>
        {views.length === 0 ? <p className="text-text-muted">No saved views yet.</p> : (
          <ul className="space-y-1">
            {views.map((v) => (
              <li key={v.path} className="flex items-center justify-between gap-2">
                <Link to={v.path} className="text-text hover:underline truncate" title={v.path}>{v.name}</Link>
                <button type="button" aria-label={`Remove ${v.name}`} onClick={() => store(removeSavedView(views, v.path))}
                  className="text-text-muted hover:text-danger"><X size={12} /></button>
              </li>
            ))}
          </ul>
        )}
        {isSavablePath(here) && (
          <form className="flex gap-1.5 pt-2 border-t border-border"
            onSubmit={(e) => { e.preventDefault(); store(addSavedView(views, { name, path: here })); setName(''); }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this view" maxLength={60}
              className="flex-1 min-w-0 px-2 py-1 rounded border border-border bg-surface text-text" />
            <button type="submit" className="px-2 py-1 rounded border border-border text-text hover:bg-surface-hover">Save</button>
          </form>
        )}
      </div>
    </details>
  );
}
