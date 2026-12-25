import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useHome } from '../contexts/HomeContext';
import { Card } from './ui/Cards';
import { StaffPicker } from './ui/StaffPicker';
import { addInCharge, fetchInCharge, removeInCharge, type InCharge } from '../lib/admin/setupApi';
import { friendlyError } from '../lib/errors';
import type { StaffMember } from '../types';

/** Who looks after the instrument: this person gets its bookings, faults and calibration dates. */
export function InstrumentInCharge({ equipmentId, staff }: { equipmentId: string; staff: StaffMember[] }) {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const { todayIso } = useHome();
  const [rows, setRows] = useState<InCharge[]>([]);
  // Same roles as the equipment_in_charge_write policy.
  const canEdit = hasPermission(['HRAdmin', 'SystemAdmin', 'MasterAdmin', 'Director', 'DivisionHead', 'HOD']);

  const load = useCallback(async () => {
    try { setRows(await fetchInCharge(equipmentId, todayIso)); } catch (e) { push(friendlyError(e), 'error'); }
  }, [equipmentId, todayIso, push]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await load(); } catch (e) { push(friendlyError(e), 'error'); }
  };

  return (
    <Card className="space-y-2">
      <h3 className="text-[10px] font-semibold text-terracotta uppercase tracking-[0.2em]">In charge</h3>
      {rows.length === 0 && <p className="text-sm text-text-muted">Nobody named. Bookings and faults reach no one.</p>}
      {rows.map((r) => {
        const name = staff.find((s) => s.ID === r.staff_id)?.Name ?? r.staff_id;
        return (
          <div key={r.id} className="flex items-center justify-between text-sm text-text">
            {name}
            {canEdit && (
              <button type="button" aria-label={`Remove ${name}`} className="p-1 text-text-muted hover:text-danger"
                onClick={() => { if (window.confirm(`Remove ${name} as in-charge?`)) void run(() => removeInCharge(r.id)); }}><X size={14} /></button>
            )}
          </div>
        );
      })}
      {canEdit && <StaffPicker placeholder="Add in-charge…" excludeIds={rows.map((r) => r.staff_id)} onSelect={(s) => void run(() => addInCharge(equipmentId, s.ID))} />}
    </Card>
  );
}
