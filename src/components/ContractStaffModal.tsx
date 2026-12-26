import { useState, type FormEvent } from 'react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { deleteContractStaff, saveContractStaff, type ContractPerson, type ContractPrivate } from '../lib/people/contractStaff';
import { friendlyError } from '../lib/errors';
import { parseDate } from '../utils/dateUtils';
import type { ContractStaff, DivisionInfo } from '../types';

const input = 'mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40';
const label = 'block text-xs font-semibold text-text-muted';
const isoDate = (s: string | undefined) => parseDate(s)?.toLocaleDateString('en-CA') ?? '';

interface ContractStaffModalProps {
  /** The person to edit; null adds a new one. */
  row: ContractStaff | null;
  details: ContractPrivate | undefined;
  /** Existing people, for the suggestions in the text boxes. */
  people: ContractStaff[];
  divisions: DivisionInfo[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

/** Add, edit or delete one contract person. */
export function ContractStaffModal({ row, details, people, divisions, onClose, onSaved }: ContractStaffModalProps) {
  const [person, setPerson] = useState<ContractPerson>({
    Name: row?.Name ?? '', Designation: row?.Designation ?? '', Division: row?.Division ?? '',
    service: row?.service ?? '', contractor: row?.contractor ?? '', unit: row?.unit ?? '',
    DateOfJoining: isoDate(row?.DateOfJoining), ContractEndDate: isoDate(row?.ContractEndDate),
  });
  const [priv, setPriv] = useState<ContractPrivate>({
    father_name: details?.father_name ?? '', mother_name: details?.mother_name ?? '',
    mobile: details?.mobile ?? '', alternate_mobile: details?.alternate_mobile ?? '',
    residential_address: details?.residential_address ?? '', permanent_address: details?.permanent_address ?? '',
    aadhaar_last4: details?.aadhaar_last4 ?? '',
  });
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
    void run(() => saveContractStaff(row?.id ?? null, person, priv), `${person.Name.trim()} ${row ? 'updated' : 'added'}`);
  };

  const set = (key: keyof ContractPerson) => (e: { target: { value: string } }) => setPerson({ ...person, [key]: e.target.value });
  const setP = (key: keyof ContractPrivate) => (e: { target: { value: string } }) => setPriv({ ...priv, [key]: e.target.value });
  const suggest = (key: 'service' | 'contractor' | 'unit' | 'Designation') => (
    <datalist id={`contract-${key}`}>{[...new Set(people.map(p => p[key]).filter(Boolean))].sort().map(v => <option key={v} value={v} />)}</datalist>
  );
  const phone = { type: 'tel', inputMode: 'numeric', pattern: '[0-9]{10}', maxLength: 10, title: '10 digits' } as const;

  return (
    <Modal isOpen onClose={onClose} title={row ? `Edit ${row.Name}` : 'Add a contract person'}>
      <form onSubmit={submit} className="space-y-3">
        <label className={label}>Name
          <input required value={person.Name} onChange={set('Name')} className={input} />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>Division
            <select value={person.Division} onChange={set('Division')} className={input}>
              <option value="">Not set</option>
              {divisions.map(d => <option key={d.divCode} value={d.divCode}>{d.divName}</option>)}
            </select>
          </label>
          <label className={label}>Unit in the division
            <input list="contract-unit" value={person.unit} onChange={set('unit')} placeholder="Guest House, Canteen…" className={input} />{suggest('unit')}
          </label>
          <label className={label}>Service
            <input required list="contract-service" value={person.service} onChange={set('service')} className={input} />{suggest('service')}
          </label>
          <label className={label}>Contractor
            <input list="contract-contractor" value={person.contractor} onChange={set('contractor')} className={input} />{suggest('contractor')}
          </label>
          <label className={label}>Work
            <input list="contract-Designation" value={person.Designation} onChange={set('Designation')} placeholder="Guard, gardener, helper…" className={input} />{suggest('Designation')}
          </label>
          <span className="hidden sm:block" />
          <label className={label}>Joined on
            <input type="date" value={person.DateOfJoining} onChange={set('DateOfJoining')} className={input} />
          </label>
          <label className={label}>Contract ends on
            <input type="date" min={person.DateOfJoining || undefined} value={person.ContractEndDate} onChange={set('ContractEndDate')} className={input} />
          </label>
        </div>

        <fieldset className="space-y-3 border-t border-border pt-3">
          <legend className="sr-only">Personal details</legend>
          <p className="text-xs text-text-muted">Personal details. Only HR and Master Admin can see these.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={label}>Father or husband
              <input value={priv.father_name ?? ''} onChange={setP('father_name')} className={input} />
            </label>
            <label className={label}>Mother
              <input value={priv.mother_name ?? ''} onChange={setP('mother_name')} className={input} />
            </label>
            <label className={label}>Mobile
              <input {...phone} value={priv.mobile ?? ''} onChange={setP('mobile')} className={input} />
            </label>
            <label className={label}>Other mobile
              <input {...phone} value={priv.alternate_mobile ?? ''} onChange={setP('alternate_mobile')} className={input} />
            </label>
          </div>
          <label className={label}>Present address
            <textarea rows={2} value={priv.residential_address ?? ''} onChange={setP('residential_address')} className={input} />
          </label>
          <label className={label}>Permanent address
            <textarea rows={2} value={priv.permanent_address ?? ''} onChange={setP('permanent_address')} className={input} />
          </label>
          <label className={label}>Aadhaar, last 4 digits only
            <input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} title="4 digits" value={priv.aadhaar_last4 ?? ''} onChange={setP('aadhaar_last4')} className={input} />
          </label>
        </fieldset>

        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-between gap-2 pt-2">
          {row ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => {
              if (window.confirm(`Delete ${row.Name} for ever? If this person only left, set "Contract ends on" instead: the record then stays.`)) {
                void run(() => deleteContractStaff(row.id), `${row.Name} deleted`);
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
