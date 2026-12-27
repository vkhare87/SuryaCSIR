import { useState, useMemo } from 'react';
import { Search, UserPlus, X } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import type { StaffMember } from '../../types';

interface StaffPickerProps {
  onSelect: (staff: StaffMember) => void;
  excludeIds?: string[];
  placeholder?: string;
  filter?: (s: StaffMember) => boolean;
  maxResults?: number;
  ariaLabel?: string;
}

function matchesStaff(s: StaffMember, term: string): boolean {
  return (
    s.Name.toLowerCase().includes(term)
    || s.ID.toLowerCase().includes(term)
    || (s.Division ?? '').toLowerCase().includes(term)
    || (s.Designation ?? '').toLowerCase().includes(term)
  );
}

export function StaffPicker({
  onSelect,
  excludeIds = [],
  placeholder = 'Search staff by name, ID, or division...',
  filter,
  maxResults = 10,
  ariaLabel,
}: StaffPickerProps) {
  const { staff } = useData();
  const [searchTerm, setSearchTerm] = useState('');

  const excludeSet = useMemo(() => new Set(excludeIds), [excludeIds]);

  const results = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return [];
    return staff
      .filter((s) => {
        if (excludeSet.has(s.ID)) return false;
        if (filter && !filter(s)) return false;
        return matchesStaff(s, term);
      })
      .slice(0, maxResults);
  }, [staff, searchTerm, excludeSet, filter, maxResults]);

  const handlePick = (member: StaffMember) => {
    onSelect(member);
    setSearchTerm('');
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          type="text"
          aria-label={ariaLabel ?? placeholder}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={placeholder}
          className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-lg text-sm text-text focus:ring-2 focus:ring-focus-blue outline-none"
        />
      </div>

      {results.length > 0 && (
        <div className="border border-border rounded-lg bg-surface shadow-sm max-h-48 overflow-y-auto" role="listbox">
          {results.map((s) => (
            <button
              key={s.ID}
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => handlePick(s)}
              className="w-full text-left px-3 py-2 text-sm text-text hover:bg-surface-hover flex items-center gap-2"
            >
              <UserPlus size={14} className="text-text-muted shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.Name}</span>
                <span className="block truncate text-[11px] text-text-muted font-mono">
                  {[s.ID, s.Designation, s.Division].filter(Boolean).join(' · ')}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {searchTerm.trim() && results.length === 0 && (
        <p className="text-xs text-text-muted px-1">No staff match.</p>
      )}
    </div>
  );
}

interface StaffSinglePickerProps {
  value: string;
  onChange: (staffId: string) => void;
  excludeIds?: string[];
  placeholder?: string;
  ariaLabel?: string;
}

export function StaffSinglePicker({
  value,
  onChange,
  excludeIds = [],
  placeholder = 'Search and select staff…',
  ariaLabel,
}: StaffSinglePickerProps) {
  const { staff } = useData();
  const selected = useMemo(() => (value ? staff.find((s) => s.ID === value) : undefined), [staff, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-hover px-3 py-2 text-sm text-text">
        <div className="min-w-0">
          <span className="font-medium block truncate">{selected?.Name ?? value}</span>
          <span className="text-[11px] text-text-muted font-mono block truncate">
            {[value, selected?.Designation, selected?.Division].filter(Boolean).join(' · ')}
          </span>
        </div>
        <button
          type="button"
          aria-label={`Clear ${selected?.Name ?? value}`}
          onClick={() => onChange('')}
          className="p-1 rounded text-text-muted hover:text-danger hover:bg-surface shrink-0"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <StaffPicker
      excludeIds={excludeIds}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      onSelect={(s) => onChange(s.ID)}
    />
  );
}

interface StaffMultiPickerProps {
  values: string[];
  onChange: (staffIds: string[]) => void;
  excludeIds?: string[];
  placeholder?: string;
  ariaLabel?: string;
}

export function StaffMultiPicker({
  values,
  onChange,
  excludeIds = [],
  placeholder = 'Search to add staff…',
  ariaLabel,
}: StaffMultiPickerProps) {
  const { staff } = useData();
  const staffById = useMemo(() => new Map(staff.map((s) => [s.ID, s])), [staff]);
  const combinedExclude = useMemo(() => [...excludeIds, ...values], [excludeIds, values]);

  return (
    <div className="space-y-2">
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((id) => {
            const member = staffById.get(id);
            const label = member?.Name ?? id;
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-hover px-2.5 py-1 text-xs text-text"
              >
                <span className="font-medium">{label}</span>
                <span className="font-mono text-[10px] text-text-muted">{id}</span>
                <button
                  type="button"
                  aria-label={`Remove ${label}`}
                  onClick={() => onChange(values.filter((v) => v !== id))}
                  className="text-text-muted hover:text-danger"
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      )}
      <StaffPicker
        excludeIds={combinedExclude}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        onSelect={(s) => onChange([...values, s.ID])}
      />
    </div>
  );
}
