import { useCallback, useEffect, useState } from 'react';
import { KeyRound, PlugZap, Save, Trash2, Undo2 } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { bearerToken } from '../../lib/auth/bearerToken';
import { friendlyError } from '../../lib/errors';
import { Card, Badge } from '../ui/Cards';
import { Button } from '../ui/Button';

// Mirrors rag/llm.py PROVIDERS plus "custom" (any OpenAI-compatible URL).
const PROVIDERS = ['deepseek', 'ollama', 'custom'] as const;
type Provider = (typeof PROVIDERS)[number];
const USES = [
  { use: 'ask', label: 'Ask SURYA (questions)' },
  { use: 'ingest', label: 'Document reading (worker)' },
] as const;

interface LlmSetting { provider: Provider; model: string; base_url: string }
interface SecretStatus { name: string; last4: string; updated_at: string }
interface TestResult { ok: boolean; model?: string; latency_ms?: number; error?: string }

const EMPTY: LlmSetting = { provider: 'deepseek', model: '', base_url: '' };
const INPUT = 'w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-text outline-none focus:ring-2 focus:ring-focus-blue disabled:opacity-60';

async function ragCall<T>(path: string, method: string, body?: unknown): Promise<T> {
  const base = import.meta.env.VITE_RAG_URL;
  if (!base) throw new Error('The Ask SURYA service is off in this build');
  const res = await fetch(`${base}/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await bearerToken()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 503) throw new Error('The server has no SURYA_SECRETS_KEY, so it cannot store keys yet');
  if (!res.ok) throw new Error(`Ask SURYA service refused the request (${res.status})`);
  return (await res.json()) as T;
}

export function PlatformAiSettings() {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(['MasterAdmin']);
  const ragOn = Boolean(import.meta.env.VITE_RAG_URL);

  const [settings, setSettings] = useState<Record<string, LlmSetting | null>>({});
  const [secrets, setSecrets] = useState<SecretStatus[]>([]);
  const [newKey, setNewKey] = useState<Record<string, string>>({});
  const [tests, setTests] = useState<Record<string, TestResult | 'running'>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!supabase) return;
    const [rows, status] = await Promise.all([
      supabase.from('platform_settings').select('key, value').like('key', 'llm.%'),
      supabase.rpc('platform_secret_status'),
    ]);
    if (rows.error || status.error) { setError(friendlyError(rows.error ?? status.error)); return; }
    const next: Record<string, LlmSetting | null> = {};
    for (const { use } of USES) {
      const row = (rows.data ?? []).find(r => r.key === `llm.${use}`);
      next[use] = row ? { ...EMPTY, ...(row.value as Partial<LlmSetting>) } : null;
    }
    setSettings(next);
    setSecrets((status.data ?? []) as SecretStatus[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (done: string, fn: () => Promise<unknown>) => {
    setMessage(''); setError('');
    try { await fn(); setMessage(done); await load(); }
    catch (e) { setError(friendlyError(e)); }
  };

  const edit = (use: string, patch: Partial<LlmSetting>) =>
    setSettings(s => ({ ...s, [use]: { ...(s[use] ?? EMPTY), ...patch } }));

  const saveSetting = (use: string) => run('Model saved. The service picks it up within a minute.', async () => {
    const value = settings[use];
    if (!supabase || !value?.model.trim()) throw new Error('Enter a model name');
    if (value.provider === 'custom' && !value.base_url.trim()) throw new Error('A custom provider needs a base URL');
    const { error: err } = await supabase.from('platform_settings')
      .upsert({ key: `llm.${use}`, value: { ...value, model: value.model.trim(), base_url: value.base_url.trim() } });
    if (err) throw err;
  });

  const resetSetting = (use: string) => run('Back to the model in the server env file.', async () => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase.from('platform_settings').delete().eq('key', `llm.${use}`);
    if (err) throw err;
  });

  const saveKey = (provider: Provider) => run('Key saved (encrypted on the server).', async () => {
    await ragCall('admin/llm/key', 'PUT', { provider, api_key: newKey[provider] ?? '' });
    setNewKey(k => ({ ...k, [provider]: '' }));
  });

  const removeKey = (provider: Provider) => run('Key removed.', async () => {
    if (!supabase) throw new Error('Supabase not provisioned');
    const { error: err } = await supabase.rpc('platform_clear_secret', { p_name: `llm.${provider}` });
    if (err) throw err;
  });

  const test = async (use: string) => {
    setTests(t => ({ ...t, [use]: 'running' }));
    const result = await ragCall<TestResult>('admin/llm/test', 'POST', { use })
      .catch((e: unknown): TestResult => ({ ok: false, error: friendlyError(e) }));
    setTests(t => ({ ...t, [use]: result }));
  };

  return (
    <div className="space-y-6">
      {!ragOn && (
        <Card className="text-sm text-text-muted">
          The Ask SURYA service is off in this build. You can still choose models here. They apply when the
          service runs. Keys and the Test button need the service.
        </Card>
      )}
      {message && <p className="text-sm text-archive-green">{message}</p>}
      {error && <p className="text-sm text-terracotta">{error}</p>}

      <Card className="space-y-4">
        <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Model for each use</h2>
        <p className="text-xs text-text-muted">
          With nothing saved, a use runs on the model in the server env file.
        </p>
        {USES.map(({ use, label }) => {
          const s = settings[use];
          const t = tests[use];
          return (
            <div key={use} className="p-4 rounded-lg border border-border bg-surface-hover space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-text">{label}</div>
                <Badge variant={s ? 'success' : 'neutral'}>{s ? 'Set here' : 'Using env file'}</Badge>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-xs text-text-muted space-y-1">Provider
                  <select className={INPUT} disabled={!canEdit} value={(s ?? EMPTY).provider}
                    onChange={e => edit(use, { provider: e.target.value as Provider })}>
                    {PROVIDERS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className="text-xs text-text-muted space-y-1">Model
                  <input className={INPUT} disabled={!canEdit} value={(s ?? EMPTY).model}
                    placeholder="e.g. deepseek-v4-flash" onChange={e => edit(use, { model: e.target.value })} />
                </label>
                <label className="text-xs text-text-muted space-y-1">Base URL {s?.provider !== 'custom' && '(optional)'}
                  <input className={INPUT} disabled={!canEdit} value={(s ?? EMPTY).base_url}
                    placeholder="https://host/v1" onChange={e => edit(use, { base_url: e.target.value })} />
                </label>
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void saveSetting(use)}><Save size={14} /> Save</Button>
                  {s && <Button size="sm" variant="secondary" onClick={() => void resetSetting(use)}><Undo2 size={14} /> Use env file</Button>}
                  {ragOn && (
                    <Button size="sm" variant="secondary" disabled={t === 'running'} onClick={() => void test(use)}>
                      <PlugZap size={14} /> {t === 'running' ? 'Testing…' : 'Test connection'}
                    </Button>
                  )}
                  {t && t !== 'running' && (
                    <span className={t.ok ? 'text-xs text-archive-green' : 'text-xs text-terracotta'}>
                      {t.ok ? `OK: ${t.model} answered in ${t.latency_ms} ms` : `Failed: ${t.error}`}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">API keys</h2>
        <p className="text-xs text-text-muted">
          Keys are encrypted on the server before they are stored. Nobody can read a key back; only its last 4 characters show. A key is only sent to its provider's own host, or to hosts the server operator allows (SURYA_LLM_ALLOWED_HOSTS).
        </p>
        {PROVIDERS.map(p => {
          const saved = secrets.find(x => x.name === `llm.${p}`);
          return (
            <div key={p} className="flex flex-wrap items-center gap-3 p-3 rounded-lg border border-border bg-surface-hover">
              <KeyRound size={16} className={saved ? 'text-archive-green' : 'text-text-muted'} />
              <div className="w-24 font-semibold text-text text-sm">{p}</div>
              <div className="w-28 text-xs text-text-muted font-mono">{saved ? `****${saved.last4}` : 'no key'}</div>
              {canEdit && ragOn && (
                <>
                  <input type="password" autoComplete="off" className={`${INPUT} max-w-xs`} placeholder="Paste a new key"
                    value={newKey[p] ?? ''} onChange={e => setNewKey(k => ({ ...k, [p]: e.target.value }))} />
                  <Button size="sm" disabled={(newKey[p] ?? '').trim().length < 8} onClick={() => void saveKey(p)}>
                    <Save size={14} /> Save key
                  </Button>
                </>
              )}
              {canEdit && saved && (
                <Button size="sm" variant="secondary" onClick={() => void removeKey(p)}><Trash2 size={14} /> Remove</Button>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
