import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Building2, ChevronDown, ChevronRight, Plus, UserPlus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import {
  fetchBdContacts,
  fetchBdOrganizations,
  saveBdContact,
  saveBdOrganization,
  type BdContact,
  type BdOrganization,
  type BdOrgTier,
  type BdOrgType,
} from '../../lib/bd/crmApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';
const ORG_TYPES: BdOrgType[] = ['INDUSTRY', 'MSME', 'STARTUP', 'PSU', 'GOVT_MINISTRY', 'ACADEMIC', 'INTERNATIONAL', 'NGO'];
const ORG_TIERS: BdOrgTier[] = ['STRATEGIC', 'ACTIVE', 'PROSPECT', 'DORMANT'];

export function ClientsCrmPanel() {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const canWrite = hasPermission(['BD', 'PME', 'Director', 'HOD', 'DivisionHead', 'MasterAdmin']);

  const [orgs, setOrgs] = useState<BdOrganization[]>([]);
  const [contacts, setContacts] = useState<BdContact[]>([]);
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);

  const [orgForm, setOrgForm] = useState({ name: '', org_type: 'INDUSTRY' as BdOrgType, sector: '', gstin: '', city: '', state: '', tier: 'PROSPECT' as BdOrgTier });
  const [contactForm, setContactForm] = useState({ full_name: '', designation: '', email: '', phone: '', is_primary: true });

  const load = useCallback(async () => {
    try {
      const [o, c] = await Promise.all([fetchBdOrganizations(), fetchBdContacts()]);
      setOrgs(o);
      setContacts(c);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setContactForm({ full_name: '', designation: '', email: '', phone: '', is_primary: true });
  }, [expandedId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter((o) =>
      o.name.toLowerCase().includes(q) || o.sector.toLowerCase().includes(q) || (o.org_code ?? '').toLowerCase().includes(q),
    );
  }, [orgs, query]);

  const addOrg = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveBdOrganization(orgForm);
      setOrgForm({ name: '', org_type: 'INDUSTRY', sector: '', gstin: '', city: '', state: '', tier: 'PROSPECT' });
      setShowAdd(false);
      push('Organization added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addContact = async (e: FormEvent, orgId: string) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveBdContact({ organization_id: orgId, ...contactForm });
      setContactForm({ full_name: '', designation: '', email: '', phone: '', is_primary: false });
      push('Contact added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search organizations, sector, code…"
          className={`${inputCls} max-w-sm`}
        />
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={() => setShowAdd((v) => !v)}>
            <Plus size={14} className="mr-1" /> {showAdd ? 'Cancel' : 'Add Organization'}
          </Button>
        )}
      </div>

      {showAdd && canWrite && (
        <Card className="p-4">
          <form onSubmit={(e) => void addOrg(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required placeholder="Organization name" value={orgForm.name} onChange={(e) => setOrgForm((f) => ({ ...f, name: e.target.value }))} className={inputCls} />
            <select value={orgForm.org_type} onChange={(e) => setOrgForm((f) => ({ ...f, org_type: e.target.value as BdOrgType }))} className={inputCls}>
              {ORG_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
            <select value={orgForm.tier} onChange={(e) => setOrgForm((f) => ({ ...f, tier: e.target.value as BdOrgTier }))} className={inputCls}>
              {ORG_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input placeholder="Sector (e.g. Steel, Aerospace)" value={orgForm.sector} onChange={(e) => setOrgForm((f) => ({ ...f, sector: e.target.value }))} className={inputCls} />
            <input placeholder="GSTIN (optional)" value={orgForm.gstin} onChange={(e) => setOrgForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))} className={`${inputCls} font-mono`} />
            <div className="flex gap-2">
              <input placeholder="City" value={orgForm.city} onChange={(e) => setOrgForm((f) => ({ ...f, city: e.target.value }))} className={inputCls} />
              <Button size="sm" type="submit" disabled={busy}>Save</Button>
            </div>
          </form>
        </Card>
      )}

      {filtered.length === 0 ? (
        <Card className="p-6 text-center text-sm text-text-muted">No client or partner organizations recorded yet.</Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((org) => {
            const orgContacts = contacts.filter((c) => c.organization_id === org.id);
            const open = expandedId === org.id;
            return (
              <Card key={org.id} className="p-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setExpandedId(open ? null : org.id)}
                  className="w-full flex flex-wrap items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {open ? <ChevronDown size={15} className="text-text-muted" /> : <ChevronRight size={15} className="text-text-muted" />}
                    <Building2 size={16} className="text-terracotta shrink-0" />
                    <span className="font-medium text-text truncate">{org.name}</span>
                    {org.org_code && <span className="font-mono text-xs text-text-muted">{org.org_code}</span>}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="neutral">{org.org_type.replace(/_/g, ' ')}</Badge>
                    <Badge variant={org.tier === 'STRATEGIC' ? 'success' : org.tier === 'ACTIVE' ? 'info' : 'neutral'}>{org.tier}</Badge>
                    <span className="text-text-muted font-mono">{orgContacts.length} contact(s)</span>
                  </div>
                </button>

                {open && (
                  <div className="border-t border-border pt-3 space-y-3">
                    <div className="text-xs text-text-muted flex flex-wrap gap-4">
                      {org.sector && <span>Sector: <span className="text-text">{org.sector}</span></span>}
                      {org.gstin && <span>GSTIN: <span className="font-mono text-text">{org.gstin}</span></span>}
                      {org.city && <span>Location: <span className="text-text">{[org.city, org.state, org.country].filter(Boolean).join(', ')}</span></span>}
                    </div>

                    <ul className="divide-y divide-border text-xs">
                      {orgContacts.map((c) => (
                        <li key={c.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-medium text-text">{c.full_name}</span>
                            {c.designation && <span className="text-text-muted"> · {c.designation}</span>}
                            {c.is_primary && <span className="ml-2"><Badge variant="info">Primary</Badge></span>}
                          </div>
                          <span className="font-mono text-text-muted">{[c.email, c.phone].filter(Boolean).join(' · ') || '—'}</span>
                        </li>
                      ))}
                    </ul>

                    {canWrite && (
                      <form onSubmit={(e) => void addContact(e, org.id)} className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2">
                        <input required placeholder="Contact name" value={contactForm.full_name} onChange={(e) => setContactForm((f) => ({ ...f, full_name: e.target.value }))} className={inputCls} />
                        <input placeholder="Designation" value={contactForm.designation} onChange={(e) => setContactForm((f) => ({ ...f, designation: e.target.value }))} className={inputCls} />
                        <input placeholder="Email" value={contactForm.email} onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))} className={inputCls} />
                        <input placeholder="Phone" value={contactForm.phone} onChange={(e) => setContactForm((f) => ({ ...f, phone: e.target.value }))} className={inputCls} />
                        <Button size="sm" type="submit" disabled={busy}><UserPlus size={13} className="mr-1" /> Add</Button>
                      </form>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
