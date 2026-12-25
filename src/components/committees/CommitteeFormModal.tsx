import { useState, useEffect } from 'react';
import { useData } from '../../contexts/DataContext';
import { Modal } from '../ui/Modal';
import { MemberPicker } from './MemberPicker';
import { supabase } from '../../utils/supabaseClient';
import {
  canDeleteCommittee,
} from '../../lib/committees/permissions';
import { useAuth } from '../../contexts/AuthContext';
import { constituteCommittee, reconstituteCommittee, type Seat, type SeatInput, type TermInput } from '../../lib/committees/constitutionApi';
import type { Committee } from '../../types';
import type { SelectedMember } from './MemberPicker';
import { friendlyError } from '../../lib/errors';

interface CommitteeFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  committee?: Committee | null;
  /** With a committee: start a new term with new seats instead of editing details. */
  reconstitute?: boolean;
}

const COMMITTEE_TYPES = ['Standing', 'AdHoc', 'Review', 'Advisory'] as const;
const SEAT_OF: Record<SelectedMember['role'], Seat> = { Member: 'MEMBER', Invitee: 'INVITEE', ExternalExpert: 'EXTERNAL_EXPERT' };

export function CommitteeFormModal({ isOpen, onClose, committee, reconstitute = false }: CommitteeFormModalProps) {
  const { staff, committeeMembers, refreshSlice } = useData();
  const { user } = useAuth();

  const isEdit = !!committee && !reconstitute;
  const withSeats = !isEdit;

  // --- Form State ---
  const [name, setName] = useState('');
  const [committeeType, setCommitteeType] = useState<'Standing' | 'AdHoc' | 'Review' | 'Advisory'>('Standing');
  const [mandate, setMandate] = useState('');
  const [formedDate, setFormedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [orderRef, setOrderRef] = useState('');
  const [quorumMin, setQuorumMin] = useState(2);
  const [cadenceMonths, setCadenceMonths] = useState('');
  const [signPolicy, setSignPolicy] = useState<'CHAIR_SECRETARY' | 'ALL_PRESENT'>('CHAIR_SECRETARY');
  const [confidentiality, setConfidentiality] = useState<'institute' | 'members' | 'confidential'>('institute');
  const [chairpersonId, setChairpersonId] = useState('');
  const [secretaryId, setSecretaryId] = useState('');
  const [members, setMembers] = useState<SelectedMember[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // --- Init from committee prop ---
  useEffect(() => {
    if (!isOpen) return;
    if (committee) {
      setName(committee.name || '');
      setCommitteeType(committee.committee_type || 'Standing');
      setMandate(committee.mandate || '');
      setFormedDate(reconstitute ? new Date().toISOString().slice(0, 10) : committee.formed_date || new Date().toISOString().slice(0, 10));
      setChairpersonId(committee.chairperson_id || '');
      setSecretaryId(committee.secretary_id || '');

      // Load existing members from committee_members
      const existingMembers = committeeMembers.filter(
        cm => cm.committee_id === committee.id,
      );
      const loadedMembers: SelectedMember[] = existingMembers.map(cm => {
        const staffMember = staff.find(s => s.ID === cm.staff_id);
        return {
          staffId: cm.staff_id,
          staffName: staffMember?.Name ?? cm.staff_id,
          role: (cm.role as SelectedMember['role']) || 'Member',
        };
      });
      setMembers(loadedMembers);
    } else {
      // Reset form for create mode
      setName('');
      setCommitteeType('Standing');
      setMandate('');
      setFormedDate(new Date().toISOString().slice(0, 10));
      setChairpersonId('');
      setSecretaryId('');
      setMembers([]);
    }
    setOrderRef('');
    setErrors({});
    setSubmitError(null);
    setShowDeleteConfirm(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on open or id change; a data refresh must not wipe edits
  }, [isOpen, committee?.id, reconstitute]);

  // --- Validation ---
  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = 'Committee name is required';
    if (!mandate.trim()) newErrors.mandate = 'Mandate is required';
    if (withSeats && !chairpersonId) newErrors.chairpersonId = 'Chairperson is required';
    if (withSeats && !secretaryId) newErrors.secretaryId = 'Secretary is required';
    if (withSeats && chairpersonId && chairpersonId === secretaryId) newErrors.secretaryId = 'Chair and secretary must differ';
    if (!formedDate) newErrors.formedDate = 'Start date is required';
    if (withSeats && !orderRef.trim()) newErrors.orderRef = 'Office order reference is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // --- Submit ---
  const handleSubmit = async () => {
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      if (isEdit && committee) {
        const { error } = await supabase!
          .from('committees')
          .update({ name: name.trim(), committee_type: committeeType, mandate: mandate.trim() })
          .eq('id', committee.id);
        if (error) throw error;
      } else {
        const seats: SeatInput[] = [
          { staff_id: chairpersonId, seat: 'CHAIRPERSON' },
          { staff_id: secretaryId, seat: 'MEMBER_SECRETARY' },
          ...members
            .filter(m => m.staffId !== chairpersonId && m.staffId !== secretaryId)
            .map(m => ({ staff_id: m.staffId, seat: SEAT_OF[m.role] })),
        ];
        const term: TermInput = {
          fromOn: formedDate, toOn: null, orderRef: orderRef.trim(), termsOfReference: mandate.trim(),
          quorumMin, quorumNeedsChair: true, cadenceMonths: cadenceMonths ? Number(cadenceMonths) : null,
        };
        if (committee) await reconstituteCommittee(committee.id, term, seats);
        else await constituteCommittee({ name: name.trim(), type: committeeType, confidentiality, signPolicy }, term, seats);
      }

      await refreshSlice?.('committees');
      onClose();
    } catch (err) {
      setSubmitError(friendlyError(err, 'Failed to save committee'));
    } finally {
      setSubmitting(false);
    }
  };

  // --- Delete ---
  const handleDelete = async () => {
    if (!committee || !user || !canDeleteCommittee(user)) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      // Delete committee members first (FK constraint), then the committee
      const { error: memberDeleteErr } = await supabase!
        .from('committee_members')
        .delete()
        .eq('committee_id', committee.id);
      if (memberDeleteErr) throw memberDeleteErr;
      const { error: deleteErr } = await supabase!
        .from('committees')
        .delete()
        .eq('id', committee.id);
      if (deleteErr) throw deleteErr;
      await refreshSlice?.('committees');
      onClose();
    } catch (err) {
      setSubmitError(friendlyError(err, 'Failed to delete committee'));
    } finally {
      setSubmitting(false);
    }
  };

  // --- Sorted staff for leadership pickers ---
  const sortedStaff = [...staff].sort((a, b) => a.Name.localeCompare(b.Name));

  // --- Section header ---
  const sectionLabel = (text: string) => (
    <p className="text-[10px] font-black text-terracotta uppercase tracking-widest mb-3">{text}</p>
  );

  // --- Field error helper ---
  const fieldError = (fieldName: string) =>
    errors[fieldName] ? (
      <p className="text-danger text-xs mt-1">{errors[fieldName]}</p>
    ) : null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEdit ? 'Edit Committee' : committee ? 'Reconstitute Committee' : 'Create Committee'}>
      <div className="space-y-6">
        {/* --- Section 1: Basic Info --- */}
        <section>
          {sectionLabel('Basic Info')}
          <div className="space-y-4">
            {!(committee && reconstitute) && (<>
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Name <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={e => { setName(e.target.value); setErrors(prev => ({ ...prev, name: '' })); }}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none"
                placeholder="e.g., Scientific Advisory Committee"
              />
              {fieldError('name')}
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">Type</label>
              <select
                value={committeeType}
                onChange={e => setCommitteeType(e.target.value as typeof committeeType)}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none appearance-none"
              >
                {COMMITTEE_TYPES.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            </>)}

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Mandate <span className="text-danger">*</span>
              </label>
              <textarea
                value={mandate}
                onChange={e => { setMandate(e.target.value); setErrors(prev => ({ ...prev, mandate: '' })); }}
                rows={3}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none resize-none"
                placeholder="Describe the committee's purpose and responsibilities..."
              />
              {fieldError('mandate')}
            </div>

            {withSeats && (
              <div className="grid grid-cols-2 gap-4">
                <label className="block text-xs font-semibold text-text-muted">
                  Term starts <span className="text-danger">*</span>
                  <input type="date" value={formedDate} onChange={e => setFormedDate(e.target.value)} className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none" />
                  {fieldError('formedDate')}
                </label>
                <label className="block text-xs font-semibold text-text-muted">
                  Office order ref. <span className="text-danger">*</span>
                  <input type="text" value={orderRef} onChange={e => setOrderRef(e.target.value)} className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none" />
                  {fieldError('orderRef')}
                </label>
                <label className="block text-xs font-semibold text-text-muted">
                  Quorum (members)
                  <input type="number" min={1} value={quorumMin} onChange={e => setQuorumMin(Math.max(1, Number(e.target.value) || 1))} className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none" />
                </label>
                <label className="block text-xs font-semibold text-text-muted">
                  Meets every (months)
                  <input type="number" min={1} value={cadenceMonths} onChange={e => setCadenceMonths(e.target.value)} placeholder="As needed" className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none" />
                </label>
                {!committee && (
                  <>
                    <label className="block text-xs font-semibold text-text-muted">
                      Who signs minutes
                      <select value={signPolicy} onChange={e => setSignPolicy(e.target.value as typeof signPolicy)} className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none">
                        <option value="CHAIR_SECRETARY">Chair and member secretary</option>
                        <option value="ALL_PRESENT">Every member present</option>
                      </select>
                    </label>
                    <label className="block text-xs font-semibold text-text-muted">
                      Who can see it
                      <select value={confidentiality} onChange={e => setConfidentiality(e.target.value as typeof confidentiality)} className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none">
                        <option value="institute">Whole institute</option>
                        <option value="members">Members only</option>
                        <option value="confidential">Confidential</option>
                      </select>
                    </label>
                  </>
                )}
              </div>
            )}
          </div>
        </section>

        {/* --- Section 2: Leadership --- */}
        {withSeats && <section>
          {sectionLabel('Leadership')}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Chairperson <span className="text-danger">*</span>
              </label>
              <select
                value={chairpersonId}
                onChange={e => { setChairpersonId(e.target.value); setErrors(prev => ({ ...prev, chairpersonId: '' })); }}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none appearance-none"
              >
                <option value="">— Select Chairperson —</option>
                {sortedStaff.map(s => (
                  <option key={s.ID} value={s.ID}>{s.Name}</option>
                ))}
              </select>
              {fieldError('chairpersonId')}
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Secretary <span className="text-danger">*</span>
              </label>
              <select
                value={secretaryId}
                onChange={e => { setSecretaryId(e.target.value); setErrors(prev => ({ ...prev, secretaryId: '' })); }}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none appearance-none"
              >
                <option value="">— Select Secretary —</option>
                {sortedStaff.map(s => (
                  <option key={s.ID} value={s.ID}>{s.Name}</option>
                ))}
              </select>
              {fieldError('secretaryId')}
            </div>
          </div>
        </section>}

        {/* --- Section 3: Members --- */}
        {withSeats && <section>
          {sectionLabel('Members')}
          <MemberPicker selected={members} onChange={setMembers} />
        </section>}

        {/* --- Submit Error --- */}
        {submitError && (
          <div role="alert" className="bg-badge-danger-bg border border-danger/30 text-error-crimson px-4 py-3 rounded-lg text-sm">
            {submitError}
          </div>
        )}

        {/* --- Actions --- */}
        <div className="flex items-center justify-between pt-4 border-t border-border mt-6">
          <div>
            {isEdit && user && canDeleteCommittee(user) && (
              !showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="px-4 py-2 text-sm border border-danger/30 text-error-crimson rounded-lg hover:bg-badge-danger-bg transition-colors"
                >
                  Delete Committee
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-error-crimson">Are you sure?</span>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={submitting}
                    className="px-3 py-1.5 text-sm bg-error-crimson text-ivory rounded-lg hover:bg-danger transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Deleting...' : 'Yes, Delete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    className="px-3 py-1.5 text-sm border border-border rounded-lg hover:bg-surface-hover transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              )
            )}
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-surface-hover transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="px-5 py-2 text-sm bg-terracotta text-ivory rounded-lg hover:bg-terracotta-hover transition-colors disabled:opacity-50"
            >
              {submitting ? 'Saving...' : isEdit ? 'Update' : committee ? 'Start new term' : 'Create'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
