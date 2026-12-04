import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Card } from '../ui/Cards';
import { getDocumentUrl, openDocumentUrl, uploadDocument } from '../../lib/documents/registry';
import { publishForm, type FormShelfItem } from '../../lib/home/stage5Api';

const input = 'px-2 py-1 rounded border border-border bg-background text-xs text-text';

interface Props {
  forms: FormShelfItem[];
  isAdmin: boolean;
  onOpen: (key: string) => void;
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
}

export function FormsShelfPanel({ forms, isAdmin, onOpen, run, busy }: Props) {
  const [key, setKey] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const byCategory = useMemo(() => {
    const m = new Map<string, FormShelfItem[]>();
    for (const f of forms) m.set(f.category, [...(m.get(f.category) ?? []), f]);
    return [...m.entries()];
  }, [forms]);

  const download = async (path: string) => {
    setErr(null);
    if (!(await openDocumentUrl(() => getDocumentUrl(path)))) setErr('Could not open the file.');
  };

  return (
    <div className="space-y-4">
      {err && <p className="text-xs text-error-crimson">{err}</p>}
      {forms.length === 0 && <p className="text-xs text-text-muted">No forms on the shelf yet.</p>}
      {byCategory.map(([cat, items]) => (
        <div key={cat} className="space-y-2">
          <p className="text-[11px] font-mono uppercase text-text-muted">{cat}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {items.map((f) => (
              <Card key={f.key} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-text">{f.title}{f.version && f.version > 1 ? <span className="ml-1 font-mono text-[11px] text-text-muted">v{f.version}</span> : null}</p>
                  <p className="text-xs text-text-muted">{f.description}</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  {f.documents?.storage_path && (
                    <button type="button" onClick={() => void download(f.documents?.storage_path ?? '')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
                      <Download size={12} /> Download
                    </button>
                  )}
                  {f.link !== '/desk' ? (
                    <Link to={f.link} className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">Open</Link>
                  ) : !f.documents?.storage_path && (
                    <button type="button" onClick={() => onOpen(f.key)} className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">Open</button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      ))}
      {isAdmin && (
        <Card className="p-4 space-y-2 print:hidden">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Publish a form or a new version</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!file) return;
              void run(async () => {
                const up = await uploadDocument(file, { entityType: 'form', entityId: key.trim(), docType: 'form', accessTier: 'institute' });
                if (!up.ok) throw new Error(up.error);
                await publishForm(key.trim(), title, category, '', up.id);
                setKey(''); setTitle(''); setCategory(''); setFile(null);
              });
            }}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <input type="text" value={key} onChange={(e) => setKey(e.target.value)} list="form-keys" placeholder="Key, e.g. LEAVE_APP" required className={`${input} font-mono`} />
            <datalist id="form-keys">{forms.map((f) => <option key={f.key} value={f.key} />)}</datalist>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" required className={input} />
            <input type="text" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" required className={input} />
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required aria-label="Form file" className="text-[11px] text-text-muted" />
            <button type="submit" disabled={busy || !file} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Publish</button>
          </form>
        </Card>
      )}
    </div>
  );
}
