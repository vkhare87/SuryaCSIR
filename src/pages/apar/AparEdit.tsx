import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, CheckCircle2, Copy, Download, Plus, Save, Send, Trash2 } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { AparStatusBadge } from '../../components/apar/AparStatusBadge';
import { fetchAparBundle, saveAparSection, submitAparReport } from '../../lib/apar/api';
import { APAR_SPECS, type AparSubBlock } from '../../lib/apar/specs';
import { CADRE_LABEL, GROUP3_OUTPUT_CODES } from '../../lib/apar/scoring';
import { downloadAparPdf } from '../../lib/apar/downloadPdf';
import { friendlyError } from '../../lib/errors';
import type { AparReportBundle } from '../../types/apar';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

function buildSectionMap(bundle: AparReportBundle): Record<string, Record<string, unknown>> {
  const map: Record<string, Record<string, unknown>> = {};
  for (const s of bundle.sections) {
    map[s.section_key] = s.data ?? {};
  }
  return map;
}

export default function AparEdit() {
  const { id } = useParams<{ id: string }>();
  const { push } = useToast();
  const navigate = useNavigate();

  const [bundle, setBundle] = useState<AparReportBundle | null>(null);
  const [sectionMap, setSectionMap] = useState<Record<string, Record<string, unknown>>>({});
  const [activeIdx, setActiveIdx] = useState(0);
  const [dirtySteps, setDirtySteps] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'save' | 'pdf' | 'submit' | null>(null);
  const [showCodes, setShowCodes] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const b = await fetchAparBundle(id);
      setBundle(b);
      setSectionMap(buildSectionMap(b));
      setDirtySteps(new Set());
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setLoading(false);
    }
  }, [id, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const steps = useMemo(
    () => (bundle ? APAR_SPECS[bundle.report.cadre_group] : []),
    [bundle],
  );
  const activeStep = steps[activeIdx] ?? steps[0];

  const currentData: Record<string, unknown> = useMemo(
    () => (activeStep ? sectionMap[activeStep.key] ?? {} : {}),
    [activeStep, sectionMap],
  );

  const markDirty = (stepKey: string) => {
    setDirtySteps((prev) => {
      if (prev.has(stepKey)) return prev;
      const next = new Set(prev);
      next.add(stepKey);
      return next;
    });
  };

  const updateBlock = (blockKey: string, value: unknown) => {
    if (!activeStep) return;
    setSectionMap((prev) => ({
      ...prev,
      [activeStep.key]: {
        ...(prev[activeStep.key] ?? {}),
        [blockKey]: value,
      },
    }));
    markDirty(activeStep.key);
  };

  const saveSteps = async (keys: string[], quiet = false): Promise<boolean> => {
    if (!id || keys.length === 0) return true;
    setBusy('save');
    try {
      for (const k of keys) {
        await saveAparSection(id, k, sectionMap[k] ?? {});
      }
      setDirtySteps((prev) => {
        const next = new Set(prev);
        for (const k of keys) next.delete(k);
        return next;
      });
      if (!quiet) {
        push(
          keys.length === 1
            ? `Saved ${steps.find((s) => s.key === keys[0])?.title ?? keys[0]}.`
            : `Saved ${keys.length} modified sections.`,
          'success',
        );
      }
      return true;
    } catch (e) {
      push(friendlyError(e), 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async (): Promise<boolean> => {
    if (!activeStep) return false;
    const keys = dirtySteps.size > 0
      ? Array.from(new Set([...dirtySteps, activeStep.key]))
      : [activeStep.key];
    return saveSteps(keys);
  };

  const goToStep = async (nextIdx: number) => {
    if (activeStep && canEdit && dirtySteps.has(activeStep.key)) {
      const ok = await saveSteps([activeStep.key], true);
      if (!ok) return;
    }
    setActiveIdx(nextIdx);
  };

  const handleDownloadPdf = async () => {
    if (!bundle) return;
    setBusy('pdf');
    try {
      const liveSections = steps.map((st) => ({
        report_id: bundle.report.id,
        section_key: st.key,
        data: sectionMap[st.key] ?? {},
      }));
      await downloadAparPdf({ ...bundle, sections: liveSections });
      push('Filled PDF generated from your current entries.', 'success');
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleCopyAnnex1To2 = () => {
    const srcRows = (sectionMap.annexure1?.rows as Record<string, string>[] | undefined) ?? [];
    if (srcRows.length === 0) {
      push('No rows in Annexure I to copy yet.', 'warning');
      return;
    }
    const mapped = srcRows.map((r) => ({
      task: r.task ?? '',
      workDone: '',
      distributedDate: r.targetDate ?? '',
      revisedDate: '',
      constraints: '',
      outputCode: r.outputCode ?? '',
    }));
    updateBlock('rows', mapped);
    push(`Copied ${mapped.length} task(s) from Annexure I.`, 'success');
  };

  const handleCopyPart2To3 = () => {
    const genSrc = (sectionMap.part2_tasks?.generalTasks as Record<string, string>[] | undefined) ?? [];
    const spSrc = (sectionMap.part2_tasks?.specialTasks as Record<string, string>[] | undefined) ?? [];
    if (genSrc.length === 0 && spSrc.length === 0) {
      push('No tasks in Part II to copy yet.', 'warning');
      return;
    }
    setSectionMap((prev) => ({
      ...prev,
      part3_self: {
        ...(prev.part3_self ?? {}),
        generalAppraisal: genSrc.map((r) => ({ task: r.task ?? '', workDone: '', actualDate: '', remarks: '' })),
        specialAppraisal: spSrc.map((r) => ({ task: r.task ?? '', workDone: '', actualDate: '', remarks: '' })),
      },
    }));
    markDirty('part3_self');
    push(`Copied ${genSrc.length} general and ${spSrc.length} special task(s) from Part II.`, 'success');
  };

  const handleSubmit = async () => {
    if (!id || !activeStep) return;
    if (dirtySteps.size > 0) {
      const ok = await saveSteps(Array.from(dirtySteps), true);
      if (!ok) return;
    }
    setBusy('submit');
    try {
      await submitAparReport(id);
      push('APAR submitted to your Reporting Officer (30-day marking window started).', 'success');
      navigate(`/apar/${id}`);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (loading || !bundle || !activeStep) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const canEdit = bundle.report.status === 'DRAFT' && (bundle.caller_role_on_report === 'EMPLOYEE' || bundle.caller_role_on_report === 'ADMIN');

  const renderBlock = (block: AparSubBlock) => {
    if (block.kind === 'textarea') {
      const val = typeof currentData[block.key] === 'string' ? (currentData[block.key] as string) : '';
      return (
        <div key={block.key} className="space-y-1.5">
          <h3 className="text-sm font-medium text-text">{block.title}</h3>
          {block.hint && <p className="text-xs text-text-muted">{block.hint}</p>}
          <textarea
            rows={4}
            disabled={!canEdit}
            value={val}
            onChange={(e) => updateBlock(block.key, e.target.value)}
            className={inputCls}
          />
        </div>
      );
    }

    if (block.kind === 'fields') {
      const isFlatPart1 = activeStep.key === 'part1' && block.key === 'details';
      const obj = isFlatPart1
        ? (currentData as Record<string, string>)
        : ((currentData[block.key] as Record<string, string> | undefined) ?? {});
      const setField = (fieldKey: string, val: string) => {
        if (isFlatPart1) {
          updateBlock(fieldKey, val);
        } else {
          updateBlock(block.key, { ...obj, [fieldKey]: val });
        }
      };
      return (
        <div key={block.key} className="space-y-3">
          <h3 className="text-sm font-medium text-text">{block.title}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(block.fields ?? []).map((f) => (
              <label key={f.key} className="text-xs text-text-muted space-y-1 block">
                <span>{f.label}</span>
                {f.type === 'select' ? (
                  <select
                    disabled={!canEdit}
                    value={typeof obj[f.key] === 'string' ? obj[f.key] : ''}
                    onChange={(e) => setField(f.key, e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Select…</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}
                    disabled={!canEdit}
                    placeholder={f.placeholder}
                    value={typeof obj[f.key] === 'string' ? obj[f.key] : ''}
                    onChange={(e) => setField(f.key, e.target.value)}
                    className={inputCls}
                  />
                )}
              </label>
            ))}
          </div>
        </div>
      );
    }

    const rows = (Array.isArray(currentData[block.key]) ? currentData[block.key] : []) as Record<string, string>[];
    const cols = block.columns ?? [];
    return (
      <div key={block.key} className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-text">{block.title}</h3>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => updateBlock(block.key, [...rows, {}])}
            >
              <Plus size={14} className="mr-1" /> Add Row
            </Button>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="text-xs text-text-muted rounded-lg border border-dashed border-border p-4 text-center">
            No entries added yet.
          </p>
        ) : (
          <div className="overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface-hover text-left text-text-muted border-b border-border">
                  {cols.map((c) => <th key={c.key} className="py-2 px-2.5 font-medium">{c.label}</th>)}
                  {canEdit && <th className="py-2 px-2 w-10" aria-label="Remove row" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, ri) => (
                  <tr key={ri}>
                    {cols.map((c) => (
                      <td key={c.key} className="p-1.5 align-top min-w-[120px]">
                        <input
                          type={c.type === 'date' ? 'date' : 'text'}
                          disabled={!canEdit}
                          placeholder={c.placeholder ?? c.label}
                          value={r[c.key] ?? ''}
                          onChange={(e) => {
                            const next = rows.map((row, idx) => (idx === ri ? { ...row, [c.key]: e.target.value } : row));
                            updateBlock(block.key, next);
                          }}
                          className={inputCls}
                        />
                      </td>
                    ))}
                    {canEdit && (
                      <td className="p-1.5 align-middle text-center">
                        <button
                          type="button"
                          aria-label="Delete row"
                          className="p-1 rounded text-text-muted hover:text-danger hover:bg-surface-hover"
                          onClick={() => updateBlock(block.key, rows.filter((_, idx) => idx !== ri))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link to="/apar" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text">
            <ArrowLeft size={13} /> Back to APAR Hub
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-serif font-medium text-text">
              {CADRE_LABEL[bundle.report.cadre_group]} — APAR Editor
            </h1>
            <AparStatusBadge status={bundle.report.status} />
            {dirtySteps.size > 0 && <Badge variant="warning">Unsaved changes ({dirtySteps.size})</Badge>}
          </div>
          <p className="text-xs text-text-muted font-mono">
            Staff ID: {bundle.report.staff_id} · Period: {bundle.report.period_from ?? '—'} to {bundle.report.period_to ?? '—'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            isLoading={busy === 'pdf'}
            onClick={() => void handleDownloadPdf()}
          >
            <Download size={14} className="mr-1.5" />
            Download Filled PDF (for Signing)
          </Button>
          {canEdit && (
            <>
              <Button
                variant="secondary"
                size="sm"
                isLoading={busy === 'save'}
                onClick={() => void handleSave()}
              >
                <Save size={14} className="mr-1.5" />
                Save Section
              </Button>
              <Button
                size="sm"
                isLoading={busy === 'submit'}
                onClick={() => void handleSubmit()}
              >
                <Send size={14} className="mr-1.5" />
                Submit to Reporting Officer
              </Button>
            </>
          )}
        </div>
      </div>

      {!canEdit && (
        <div className="rounded-xl border border-border bg-surface-hover px-4 py-3 text-xs text-text-muted">
          This APAR is locked for editing (status: {bundle.report.status}).{' '}
          <Link to={`/apar/${bundle.report.id}`} className="text-terracotta hover:underline">Open Dossier View</Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
        <Card className="p-3 space-y-1">
          {steps.map((st, idx) => {
            const hasContent = Object.keys(sectionMap[st.key] ?? {}).length > 0;
            const active = idx === activeIdx;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => void goToStep(idx)}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-start justify-between gap-2 ${
                  active
                    ? 'bg-terracotta/10 text-terracotta border border-terracotta/30'
                    : 'hover:bg-surface-hover text-text'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">{st.title}</p>
                  <p className="text-[11px] text-text-muted truncate">{st.subtitle}</p>
                </div>
                {dirtySteps.has(st.key) ? (
                  <span className="h-2 w-2 rounded-full bg-turmeric shrink-0 mt-1.5" title="Unsaved changes" />
                ) : hasContent ? (
                  <CheckCircle2 size={14} className="text-archive-green shrink-0 mt-0.5" />
                ) : null}
              </button>
            );
          })}
          {bundle.report.cadre_group === 'GROUP_III' && (
            <button
              type="button"
              onClick={() => setShowCodes((v) => !v)}
              className="w-full mt-2 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs text-text-muted hover:text-text hover:bg-surface-hover"
            >
              <BookOpen size={13} />
              {showCodes ? 'Hide' : 'Show'} Output Codes (1–28)
            </button>
          )}
        </Card>

        <div className="space-y-4">
          {showCodes && bundle.report.cadre_group === 'GROUP_III' && (
            <Card className="p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Group III S&T Output Codes (1–28)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px] text-text-muted max-h-60 overflow-y-auto">
                {GROUP3_OUTPUT_CODES.map((c) => (
                  <div key={c.code} className="flex gap-1.5">
                    <span className="font-mono font-semibold text-text shrink-0">{c.code}.</span>
                    <span>{c.label}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-5 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-serif font-medium text-text">{activeStep.title}</h2>
                <p className="text-xs text-text-muted">{activeStep.subtitle}</p>
              </div>
              {canEdit && bundle.report.cadre_group === 'GROUP_III' && activeStep.key === 'annexure2' && (
                <Button size="sm" variant="secondary" onClick={handleCopyAnnex1To2}>
                  <Copy size={13} className="mr-1.5" />
                  Copy Annexure I → II
                </Button>
              )}
              {canEdit && bundle.report.cadre_group === 'GROUP_II' && activeStep.key === 'part3_self' && (
                <Button size="sm" variant="secondary" onClick={handleCopyPart2To3}>
                  <Copy size={13} className="mr-1.5" />
                  Copy Part II → III
                </Button>
              )}
            </div>

            {activeStep.blocks.map(renderBlock)}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
              <Button
                variant="ghost"
                size="sm"
                disabled={activeIdx === 0 || busy !== null}
                onClick={() => void goToStep(Math.max(0, activeIdx - 1))}
              >
                Previous
              </Button>
              <div className="flex items-center gap-2">
                {canEdit && (
                  <Button variant="secondary" size="sm" isLoading={busy === 'save'} onClick={() => void handleSave()}>
                    <Save size={14} className="mr-1.5" />
                    Save Section
                  </Button>
                )}
                {activeIdx < steps.length - 1 && (
                  <Button size="sm" disabled={busy !== null} onClick={() => void goToStep(Math.min(steps.length - 1, activeIdx + 1))}>
                    Next Step
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
