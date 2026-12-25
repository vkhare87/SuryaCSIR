import type { Dispatch, FormEvent, SetStateAction } from 'react';
import { Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

export interface PubFormState {
  title: string;
  authors: string;
  journal: string;
  year: string;
  doi: string;
  impactFactor: string;
  citationCount: string;
  divisionCode: string;
}

export interface IPFormState {
  title: string;
  type: string;
  status: string;
  filingDate: string;
  grantDate: string;
  inventors: string;
  divisionCode: string;
}

interface IntelligenceModalsProps {
  pubModalMode: 'add' | 'edit' | null;
  onClosePub: () => void;
  pubForm: PubFormState;
  setPubForm: Dispatch<SetStateAction<PubFormState>>;
  onSavePub: (e: FormEvent) => Promise<void>;
  onDeletePub: () => Promise<void>;

  ipModalMode: 'add' | 'edit' | null;
  onCloseIP: () => void;
  ipForm: IPFormState;
  setIPForm: Dispatch<SetStateAction<IPFormState>>;
  onSaveIP: (e: FormEvent) => Promise<void>;
  onDeleteIP: () => Promise<void>;

  deleteConfirm: boolean;
  setDeleteConfirm: Dispatch<SetStateAction<boolean>>;
  isSaving: boolean;
}

const inputCls =
  'w-full px-3 py-2 bg-surface-hover border border-border rounded-lg text-sm text-text outline-none focus:ring-2 focus:ring-terracotta focus:border-terracotta';

export default function IntelligenceModals({
  pubModalMode,
  onClosePub,
  pubForm,
  setPubForm,
  onSavePub,
  onDeletePub,
  ipModalMode,
  onCloseIP,
  ipForm,
  setIPForm,
  onSaveIP,
  onDeleteIP,
  deleteConfirm,
  setDeleteConfirm,
  isSaving,
}: IntelligenceModalsProps) {
  return (
    <>
      <Modal
        isOpen={pubModalMode !== null}
        onClose={onClosePub}
        title={pubModalMode === 'add' ? 'Add Publication' : 'Edit Publication'}
      >
        <form onSubmit={onSavePub} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">Title *</label>
            <input
              required
              value={pubForm.title}
              onChange={(e) => setPubForm({ ...pubForm, title: e.target.value })}
              className={inputCls}
              placeholder="Publication title"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">
              Authors * (comma-separated)
            </label>
            <input
              required
              value={pubForm.authors}
              onChange={(e) => setPubForm({ ...pubForm, authors: e.target.value })}
              className={inputCls}
              placeholder="Author One, Author Two"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">Journal *</label>
              <input
                required
                value={pubForm.journal}
                onChange={(e) => setPubForm({ ...pubForm, journal: e.target.value })}
                className={inputCls}
                placeholder="Journal name"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">Year *</label>
              <input
                required
                type="number"
                value={pubForm.year}
                onChange={(e) => setPubForm({ ...pubForm, year: e.target.value })}
                className={inputCls}
                placeholder="2024"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">DOI</label>
            <input
              value={pubForm.doi}
              onChange={(e) => setPubForm({ ...pubForm, doi: e.target.value })}
              className={inputCls}
              placeholder="10.xxxx/xxxxx"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Impact Factor
              </label>
              <input
                type="number"
                step="0.01"
                value={pubForm.impactFactor}
                onChange={(e) => setPubForm({ ...pubForm, impactFactor: e.target.value })}
                className={inputCls}
                placeholder="0.00"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">Citations</label>
              <input
                type="number"
                value={pubForm.citationCount}
                onChange={(e) => setPubForm({ ...pubForm, citationCount: e.target.value })}
                className={inputCls}
                placeholder="0"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">
              Division Code *
            </label>
            <input
              required
              value={pubForm.divisionCode}
              onChange={(e) => setPubForm({ ...pubForm, divisionCode: e.target.value })}
              className={inputCls}
              placeholder="DIV-001"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving ? 'Saving...' : pubModalMode === 'add' ? 'Add Publication' : 'Save Changes'}
            </Button>
            <Button type="button" variant="secondary" onClick={onClosePub}>
              Cancel
            </Button>
          </div>

          {pubModalMode === 'edit' && (
            <div className="border-t border-border pt-4 mt-2">
              {!deleteConfirm ? (
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => setDeleteConfirm(true)}
                  disabled={isSaving}
                >
                  <Trash2 size={14} className="mr-1" />
                  Delete Publication
                </Button>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-danger">Are you sure?</span>
                  <Button
                    type="button"
                    variant="danger"
                    onClick={onDeletePub}
                    disabled={isSaving}
                  >
                    Yes, Delete
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setDeleteConfirm(false)}
                    disabled={isSaving}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}
        </form>
      </Modal>

      <Modal
        isOpen={ipModalMode !== null}
        onClose={onCloseIP}
        title={ipModalMode === 'add' ? 'Add IP Asset' : 'Edit IP Asset'}
      >
        <form onSubmit={onSaveIP} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">Title *</label>
            <input
              required
              value={ipForm.title}
              onChange={(e) => setIPForm({ ...ipForm, title: e.target.value })}
              className={inputCls}
              placeholder="IP title"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">Type *</label>
              <select
                required
                value={ipForm.type}
                onChange={(e) => setIPForm({ ...ipForm, type: e.target.value })}
                className={inputCls}
              >
                <option value="Patent">Patent</option>
                <option value="Copyright">Copyright</option>
                <option value="Design">Design</option>
                <option value="Trademark">Trademark</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">Status *</label>
              <select
                required
                value={ipForm.status}
                onChange={(e) => setIPForm({ ...ipForm, status: e.target.value })}
                className={inputCls}
              >
                <option value="Filed">Filed</option>
                <option value="Published">Published</option>
                <option value="Granted">Granted</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Filing Date *
              </label>
              <input
                required
                type="date"
                value={ipForm.filingDate}
                onChange={(e) => setIPForm({ ...ipForm, filingDate: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1">
                Grant Date
              </label>
              <input
                type="date"
                value={ipForm.grantDate}
                onChange={(e) => setIPForm({ ...ipForm, grantDate: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">
              Inventors * (comma-separated)
            </label>
            <input
              required
              value={ipForm.inventors}
              onChange={(e) => setIPForm({ ...ipForm, inventors: e.target.value })}
              className={inputCls}
              placeholder="Inventor One, Inventor Two"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-text-muted mb-1">
              Division Code *
            </label>
            <input
              required
              value={ipForm.divisionCode}
              onChange={(e) => setIPForm({ ...ipForm, divisionCode: e.target.value })}
              className={inputCls}
              placeholder="DIV-001"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving ? 'Saving...' : ipModalMode === 'add' ? 'Add IP Asset' : 'Save Changes'}
            </Button>
            <Button type="button" variant="secondary" onClick={onCloseIP}>
              Cancel
            </Button>
          </div>

          {ipModalMode === 'edit' && (
            <div className="border-t border-border pt-4 mt-2">
              {!deleteConfirm ? (
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => setDeleteConfirm(true)}
                  disabled={isSaving}
                >
                  <Trash2 size={14} className="mr-1" />
                  Delete IP Asset
                </Button>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-danger">Are you sure?</span>
                  <Button
                    type="button"
                    variant="danger"
                    onClick={onDeleteIP}
                    disabled={isSaving}
                  >
                    Yes, Delete
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setDeleteConfirm(false)}
                    disabled={isSaving}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}
        </form>
      </Modal>
    </>
  );
}
