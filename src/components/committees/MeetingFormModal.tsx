import { useState, useEffect } from 'react';
import { useData } from '../../contexts/DataContext';
import { Modal } from '../ui/Modal';
import { scheduleMeeting, updateMeetingDetails, requestHospitality, type ScheduleInput } from '../../lib/committees/meetingsApi';
import { listRooms, type RoomRow } from '../../lib/committees/roomsApi';
import type { Meeting } from '../../types';
import { friendlyError } from '../../lib/errors';

interface AgendaItemDraft {
  description: string;
  proposedBy: string;
}

interface MeetingFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  committeeId: string;
  meeting?: Meeting | null;
}

const MEETING_STATUSES = ['Scheduled', 'Completed', 'Cancelled'] as const;

export function MeetingFormModal({ isOpen, onClose, committeeId, meeting }: MeetingFormModalProps) {
  const { refreshSlice } = useData();

  const isEdit = !!meeting;

  // --- Form State ---
  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [venue, setVenue] = useState('');
  const [status, setStatus] = useState<'Scheduled' | 'Completed' | 'Cancelled'>('Scheduled');
  const [agendaItems, setAgendaItems] = useState<AgendaItemDraft[]>([]);
  const [agendaInput, setAgendaInput] = useState('');
  const [agendaProposer, setAgendaProposer] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:00');
  const [mode, setMode] = useState<ScheduleInput['mode']>('IN_PERSON');
  const [roomId, setRoomId] = useState('');
  const [headcount, setHeadcount] = useState(0);
  const [rooms, setRooms] = useState<RoomRow[]>([]);

  useEffect(() => {
    if (!isOpen || isEdit) return;
    listRooms().then((r) => setRooms(r.filter((x) => x.kind === 'room')), () => setRooms([]));
  }, [isOpen, isEdit]);

  // --- Init from meeting prop ---
  useEffect(() => {
    if (!isOpen) return;
    if (meeting) {
      setTitle(meeting.title || '');
      setMeetingDate(meeting.meeting_date || new Date().toISOString().slice(0, 10));
      setVenue(meeting.venue || '');
      setStatus((meeting.status as 'Scheduled' | 'Completed' | 'Cancelled') || 'Scheduled');
      setAgendaItems([]);
    } else {
      setTitle('');
      setMeetingDate(new Date().toISOString().slice(0, 10));
      setVenue('');
      setStatus('Scheduled');
      setAgendaItems([]);
    }
    setAgendaInput('');
    setAgendaProposer('');
    setRoomId('');
    setHeadcount(0);
    setErrors({});
    setSubmitError(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on open or id change; a data refresh must not wipe edits
  }, [isOpen, meeting?.id]);

  // --- Validation ---
  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!title.trim()) newErrors.title = 'Meeting title is required';
    if (!meetingDate) newErrors.meetingDate = 'Meeting date is required';
    if (!venue.trim() && !roomId) newErrors.venue = 'Venue or room is required';
    if (!isEdit && endTime <= startTime) newErrors.time = 'End time must be after the start time';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // --- Add agenda item ---
  const addAgendaItem = () => {
    const desc = agendaInput.trim();
    if (!desc) return;
    setAgendaItems(prev => [...prev, { description: desc, proposedBy: agendaProposer.trim() || 'Not specified' }]);
    setAgendaInput('');
    setAgendaProposer('');
  };

  const removeAgendaItem = (index: number) => {
    setAgendaItems(prev => prev.filter((_, i) => i !== index));
  };

  // --- Submit ---
  const handleSubmit = async () => {
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      if (isEdit) {
        // The agenda is edited on the meeting page; editing details never touches it.
        await updateMeetingDetails(meeting!.id, { title: title.trim(), meeting_date: meetingDate, venue: venue.trim(), status });
      } else {
        const id = await scheduleMeeting({
          committeeId,
          title: title.trim(),
          startsAt: new Date(`${meetingDate}T${startTime}`).toISOString(),
          endsAt: new Date(`${meetingDate}T${endTime}`).toISOString(),
          venue: venue.trim(),
          mode,
          roomId: roomId || null,
        }, agendaItems);
        if (headcount > 0) await requestHospitality(id, headcount, 'Tea / refreshments');
      }

      await refreshSlice?.('committees');
      onClose();
    } catch (err) {
      setSubmitError(friendlyError(err, 'Failed to save meeting'));
    } finally {
      setSubmitting(false);
    }
  };

  // --- Section label ---
  const sectionLabel = (text: string) => (
    <p className="text-[10px] font-black text-terracotta uppercase tracking-widest mb-3">{text}</p>
  );

  // --- Field error ---
  const fieldError = (fieldName: string) =>
    errors[fieldName] ? (
      <p className="text-danger text-xs mt-1">{errors[fieldName]}</p>
    ) : null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEdit ? 'Edit Meeting' : 'Schedule Meeting'}>
      <div className="space-y-6">
        {/* --- Meeting Details --- */}
        <section>
          {sectionLabel('Meeting Details')}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Title <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={e => { setTitle(e.target.value); setErrors(prev => ({ ...prev, title: '' })); }}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none"
                placeholder="e.g., Q2 Review Meeting"
              />
              {fieldError('title')}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1">
                  Date <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  value={meetingDate}
                  onChange={e => { setMeetingDate(e.target.value); setErrors(prev => ({ ...prev, meetingDate: '' })); }}
                  className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none"
                />
                {fieldError('meetingDate')}
              </div>

              {isEdit && (
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1">Status</label>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value as typeof status)}
                    className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none appearance-none"
                  >
                    {MEETING_STATUSES.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Venue <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={venue}
                onChange={e => { setVenue(e.target.value); setErrors(prev => ({ ...prev, venue: '' })); }}
                className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none"
                placeholder="e.g., Conference Room A"
              />
              {fieldError('venue')}
            </div>

            {!isEdit && (
              <>
                <div className="grid grid-cols-3 gap-4">
                  <label className="block text-xs font-semibold text-text-muted">
                    Starts
                    <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)}
                      className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm" />
                  </label>
                  <label className="block text-xs font-semibold text-text-muted">
                    Ends
                    <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)}
                      className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm" />
                  </label>
                  <label className="block text-xs font-semibold text-text-muted">
                    Mode
                    <select value={mode} onChange={e => setMode(e.target.value as ScheduleInput['mode'])}
                      className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm">
                      <option value="IN_PERSON">In person</option>
                      <option value="ONLINE">Online</option>
                      <option value="HYBRID">Hybrid</option>
                    </select>
                  </label>
                </div>
                {fieldError('time')}
                <div className="grid grid-cols-2 gap-4">
                  <label className="block text-xs font-semibold text-text-muted">
                    Book a room (optional)
                    <select value={roomId} onChange={e => setRoomId(e.target.value)}
                      className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm">
                      <option value="">No room</option>
                      {rooms.map(r => <option key={r.id} value={r.id}>{r.name}{r.capacity ? ` (${r.capacity})` : ''}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-text-muted">
                    Refreshments for (people)
                    <input type="number" min={0} value={headcount} onChange={e => setHeadcount(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm" />
                  </label>
                </div>
              </>
            )}
          </div>
        </section>

        {/* --- Agenda Items --- */}
        {!isEdit && <section>
          {sectionLabel('Agenda Items')}
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={agendaInput}
                onChange={e => setAgendaInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addAgendaItem(); } }}
                placeholder="Agenda item description..."
                className="flex-1 px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none"
              />
              <input
                type="text"
                value={agendaProposer}
                onChange={e => setAgendaProposer(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addAgendaItem(); } }}
                placeholder="Proposed by..."
                className="w-36 px-3 py-2 bg-surface border border-border rounded-lg text-sm focus:ring-2 focus:ring-focus-blue outline-none"
              />
              <button
                type="button"
                onClick={addAgendaItem}
                disabled={!agendaInput.trim()}
                className="px-3 py-2 bg-terracotta text-ivory rounded-lg text-sm hover:bg-terracotta-hover transition-colors disabled:opacity-40 shrink-0"
              >
                Add
              </button>
            </div>

            {agendaItems.length > 0 && (
              <div className="space-y-2">
                {agendaItems.map((item, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between gap-3 px-3 py-2 bg-surface border border-border rounded-lg"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-text truncate">{item.description}</p>
                      <p className="text-xs text-text-muted">{item.proposedBy}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAgendaItem(index)}
                      className="p-1 rounded hover:bg-surface-hover text-text-muted shrink-0"
                      title="Remove agenda item"
                    >
                      {/* X icon fallback */}
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {agendaItems.length === 0 && (
              <p className="text-sm text-text-muted">No agenda items yet. From meeting 2 on, the two standing items are added for you.</p>
            )}
          </div>
        </section>}

        {/* --- Submit Error --- */}
        {submitError && (
          <div role="alert" className="bg-badge-danger-bg border border-danger/30 text-error-crimson px-4 py-3 rounded-lg text-sm">
            {submitError}
          </div>
        )}

        {/* --- Actions --- */}
        <div className="flex justify-end gap-3 pt-4 border-t border-border mt-6">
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
            {submitting ? 'Saving...' : isEdit ? 'Update' : 'Schedule'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
