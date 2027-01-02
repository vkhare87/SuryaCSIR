import { useData } from '../../contexts/DataContext';
import { RolesNotGiven } from '../../components/home/RolesNotGiven';

export function MasterAdminView() {
  const { isBackendProvisioned, error: dataError } = useData();

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-2xl md:text-3xl font-[500] text-text tracking-tight font-serif">Master Administration</h1>

      {dataError && (
        <div className="rounded-lg border border-danger/30 bg-badge-danger-bg px-4 py-3 text-xs text-badge-danger-fg">
          Data load error: {dataError}
        </div>
      )}

      {!isBackendProvisioned && (
        <div className="bg-badge-warning-bg border border-turmeric/30 rounded-lg px-5 py-3 text-sm text-badge-warning-fg">
          <strong>Demo mode</strong> — read-only. Connect Supabase via the Setup Wizard to enable user role mutations.
        </div>
      )}

      <RolesNotGiven />
    </div>
  );
}
