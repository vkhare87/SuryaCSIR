import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePMS } from '../../contexts/PMSContext';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { friendlyError } from '../../lib/errors';
import { pmsTrack } from '../../lib/pms/permissions';
import { Button } from '../../components/ui/Button';

export default function ReportNew() {
  const { cycles, createReport } = usePMS();
  const { user } = useAuth();
  const { staff } = useData();
  const navigate = useNavigate();
  const [blocked, setBlocked] = useState<string | null>(null);

  const openCycle = useMemo(() => cycles.find(c => c.status === 'OPEN'), [cycles]);
  const ownStaff = useMemo(() => staff.find(s => s.Email === user?.email), [staff, user?.email]);

  useEffect(() => {
    if (!openCycle) {
      navigate('/pms', { replace: true });
      return;
    }
    // Scientists B–F use the 2026 proforma; Scientist G / senior designations
    // use Annexure-I and the Director uses Annexure-II. The DB derives the
    // track itself on insert — this is the client-side "are you an appraisee"
    // gate only.
    if (ownStaff && user && pmsTrack(user.activeRole, ownStaff.Designation) === null) {
      setBlocked(`PMS appraisal is not open to your designation on record ("${ownStaff.Designation}"). Contact administration if this is wrong.`);
      return;
    }
    // A late draft is still created: the Director can only condone a DRAFT
    // (pms_condone_delay), and pms_submit_report refuses it until then.
    createReport(openCycle.id)
      .then(report => navigate(`/pms/reports/${report.id}/edit`, { replace: true }))
      .catch(e => setBlocked(friendlyError(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (blocked) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <p className="text-sm text-text-muted">{blocked}</p>
        <Button variant="secondary" onClick={() => navigate('/pms')}>Back to PMS</Button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center h-32 text-text-muted text-sm">
      Creating report…
    </div>
  );
}
