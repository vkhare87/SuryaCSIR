import { useState, type FormEvent } from 'react';
import { useData } from '../contexts/DataContext';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { createVacancy, type NewVacancy } from '../lib/recruitment/caseFile';
import { friendlyError } from '../lib/errors';

const field = 'w-full px-3 py-2 rounded-lg border border-border bg-surface text-sm text-text';
const EMPTY: NewVacancy = {
  advtNo: '', title: '', category: 'Permanent', division: '', designation: '', positions: 1, qualifications: '', closingDate: '', description: '',
};

export function NewVacancyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { divisions, refreshSlice } = useData();
  const [v, setV] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<NewVacancy>) => setV((prev) => ({ ...prev, ...patch }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const id = await createVacancy(v);
      await refreshSlice('recruitment');
      onCreated(id);
    } catch (err) {
      setError(friendlyError(err, 'The vacancy was not saved'));
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="New vacancy">
      <form onSubmit={save} className="space-y-3 text-xs text-text-muted">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>Advertisement no.<input required value={v.advtNo} onChange={(e) => set({ advtNo: e.target.value })} placeholder="ADV/2026/01" className={field} /></label>
          <label>Closing date<input required type="date" value={v.closingDate} onChange={(e) => set({ closingDate: e.target.value })} className={field} /></label>
        </div>
        <label className="block">Title<input required value={v.title} onChange={(e) => set({ title: e.target.value })} className={field} /></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>Post<input required value={v.designation} onChange={(e) => set({ designation: e.target.value })} placeholder="Scientist" className={field} /></label>
          <label>Number of posts<input required type="number" min={1} value={v.positions} onChange={(e) => set({ positions: Number(e.target.value) })} className={field} /></label>
          <label>Staff type
            <select value={v.category} onChange={(e) => set({ category: e.target.value as NewVacancy['category'] })} className={field}>
              <option>Permanent</option><option>Project</option>
            </select>
          </label>
          <label>Division
            <select value={v.division} onChange={(e) => set({ division: e.target.value })} className={field}>
              <option value="">Institute</option>
              {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divName}</option>)}
            </select>
          </label>
        </div>
        <label className="block">Qualifications<textarea rows={2} value={v.qualifications} onChange={(e) => set({ qualifications: e.target.value })} className={field} /></label>
        <label className="block">Description<textarea rows={2} value={v.description} onChange={(e) => set({ description: e.target.value })} className={field} /></label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>Create vacancy</Button>
        </div>
      </form>
    </Modal>
  );
}
