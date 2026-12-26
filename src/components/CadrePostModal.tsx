import { useState, type FormEvent } from 'react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { deleteCadrePost, saveCadrePost, type CadreStrength } from '../lib/people/api';
import { friendlyError } from '../lib/errors';

const input = 'mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40';
const label = 'block text-xs font-semibold text-text-muted';

interface CadrePostModalProps {
  /** The row to edit; null adds a new one. */
  row: CadreStrength | null;
  sections: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

/** Add, edit or delete one row of the sanctioned strength. */
export function CadrePostModal({ row, sections, onClose, onSaved }: CadrePostModalProps) {
  const [post, setPost] = useState(row?.post ?? '');
  const [section, setSection] = useState(row?.section ?? '');
  const [sanctioned, setSanctioned] = useState(String(row?.sanctioned ?? 1));
  const [filled, setFilled] = useState(String(row?.filled ?? 0));
  const [remarks, setRemarks] = useState(row?.remarks ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setError('');
    try { await fn(); onSaved(done); }
    catch (e) { setError(friendlyError(e)); setBusy(false); }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => saveCadrePost(row?.sl_no ?? null, {
      post: post.trim(), section: section.trim(), sanctioned: Number(sanctioned), filled: Number(filled), remarks: remarks.trim() || null,
    }), row ? `${post.trim()} updated` : `${post.trim()} added`);
  };

  return (
    <Modal isOpen onClose={onClose} title={row ? `Edit ${row.post}` : 'Add a post'}>
      <form onSubmit={submit} className="space-y-3">
        <label className={label}>Post
          <input required value={post} onChange={e => setPost(e.target.value)} className={input} />
        </label>
        <label className={label}>Group
          <input required list="cadre-sections" value={section} onChange={e => setSection(e.target.value)} className={input} />
          <datalist id="cadre-sections">{sections.map(s => <option key={s} value={s} />)}</datalist>
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label className={label}>Sanctioned
            <input required type="number" min={0} step={1} value={sanctioned} onChange={e => setSanctioned(e.target.value)} className={input} />
          </label>
          <label className={label}>Filled
            <input required type="number" min={0} step={1} value={filled} onChange={e => setFilled(e.target.value)} className={input} />
          </label>
          <div className={label}>Vacant
            <output className="mt-1 block px-2 py-1.5 text-sm font-mono text-text">{Number(sanctioned) - Number(filled)}</output>
          </div>
        </div>
        <label className={label}>Remarks
          <textarea rows={3} value={remarks} onChange={e => setRemarks(e.target.value)} className={input} />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-between gap-2 pt-2">
          {row ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => {
              if (window.confirm(`Delete ${row.post} from the sanctioned posts? Recruitment posts linked to it lose the link.`)) {
                void run(() => deleteCadrePost(row.sl_no), `${row.post} deleted`);
              }
            }}>Delete</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Save</Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
