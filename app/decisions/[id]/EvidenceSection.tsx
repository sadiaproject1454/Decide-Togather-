'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import {
  createEvidenceAction,
  deleteEvidenceAction,
  updateEvidenceAction,
} from '@/app/actions/evidence';
import Button from '@/app/components/Button';
import {
  formatReadableUrlLabel,
  getSafeHttpUrl,
  MAX_EVIDENCE_URL_LENGTH,
  MAX_EVIDENCE_URLS,
  validateEvidenceInputs,
} from '@/app/lib/evidence-validation';
import type { EvidenceItem } from '@/app/lib/types';

interface EvidenceSectionProps {
  decisionId: number;
  workspaceId: number;
  evidence: EvidenceItem[];
}

const URL_PLACEHOLDERS = [
  'https://asana.com/',
  'https://trello.com/',
  'https://notion.so/',
  'https://example.com/research',
];

function validateEvidenceClient(
  title: string,
  description: string,
  sourceUrls: string[]
): string | null {
  const result = validateEvidenceInputs(title, description, sourceUrls);
  return 'error' in result ? result.error : null;
}

function SourceUrlsEditor({
  urls,
  onChange,
  idPrefix,
  disabled = false,
}: {
  urls: string[];
  onChange: (next: string[]) => void;
  idPrefix: string;
  disabled?: boolean;
}) {
  function handleUpdate(index: number, value: string) {
    const next = [...urls];
    next[index] = value;
    onChange(next);
  }

  function handleRemove(index: number) {
    onChange(urls.filter((_, i) => i !== index));
  }

  function handleAdd() {
    if (urls.length < MAX_EVIDENCE_URLS) {
      onChange([...urls, '']);
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-xs font-medium text-gray-700">
          Source URLs (optional)
        </span>
        <span className="text-[11px] text-gray-400">
          {urls.filter((u) => u.trim().length > 0).length}/{MAX_EVIDENCE_URLS} links
        </span>
      </div>

      {urls.length === 0 ? (
        <p className="text-xs text-gray-400 border border-dashed border-gray-200 rounded-lg px-3 py-2 bg-white">
          No source links added. You can save without links or add one below.
        </p>
      ) : (
        <div className="space-y-2">
          {urls.map((urlValue, index) => (
            <div key={index} className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center text-[11px] font-semibold shrink-0">
                {index + 1}
              </span>
              <input
                id={`${idPrefix}-url-${index}`}
                name="sourceUrls"
                type="url"
                maxLength={MAX_EVIDENCE_URL_LENGTH}
                value={urlValue}
                disabled={disabled}
                aria-label={`Source URL ${index + 1}`}
                onChange={(e) => handleUpdate(index, e.target.value)}
                placeholder={URL_PLACEHOLDERS[index % URL_PLACEHOLDERS.length]}
                className="flex-1 min-w-0 px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleRemove(index)}
                aria-label={`Remove URL ${index + 1}`}
                title="Remove URL"
                className="w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors text-base leading-none shrink-0 cursor-pointer disabled:opacity-50"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {urls.length < MAX_EVIDENCE_URLS ? (
          <button
            type="button"
            disabled={disabled}
            onClick={handleAdd}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer disabled:opacity-50"
          >
            + Add Another Link
          </button>
        ) : (
          <span className="text-[11px] text-amber-600 font-medium">
            Maximum of {MAX_EVIDENCE_URLS} source URLs reached.
          </span>
        )}
        <span className="text-[11px] text-gray-400">Only http:// or https:// links</span>
      </div>
    </div>
  );
}

function EditEvidenceForm({
  item,
  decisionId,
  onClose,
}: {
  item: EvidenceItem;
  decisionId: number;
  onClose: () => void;
}) {
  const [clientError, setClientError] = useState('');
  const [urls, setUrls] = useState<string[]>(() =>
    item.source_urls.length > 0 ? [...item.source_urls] : ['']
  );
  const [editState, editAction, editPending] = useActionState(updateEvidenceAction, undefined);

  const errorMessage = clientError || editState?.error;

  function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    const formData = new FormData(e.currentTarget);
    const err = validateEvidenceClient(
      String(formData.get('title') ?? ''),
      String(formData.get('description') ?? ''),
      urls
    );
    if (err) {
      e.preventDefault();
      setClientError(err);
      return;
    }
    setClientError('');
  }

  return (
    <form
      key={`${item.id}-${item.updated_at}`}
      action={editAction}
      onSubmit={handleEditSubmit}
      noValidate
      className="space-y-3 bg-white border border-gray-200 rounded-xl p-4"
    >
      <input type="hidden" name="evidenceId" value={item.id} />
      <input type="hidden" name="decisionId" value={decisionId} />

      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-gray-900">Edit Evidence</h4>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg"
        >
          {errorMessage}
        </div>
      )}

      {editState?.success && !clientError && (
        <div
          role="status"
          className="bg-green-50 border border-green-200 text-green-700 text-xs px-3 py-2 rounded-lg"
        >
          ✅ {editState.success}
        </div>
      )}

      <div>
        <label
          htmlFor={`ev-edit-title-${item.id}`}
          className="block text-xs font-medium text-gray-700 mb-1"
        >
          Title <span className="text-red-500">*</span>
        </label>
        <input
          id={`ev-edit-title-${item.id}`}
          name="title"
          type="text"
          required
          aria-required="true"
          maxLength={200}
          defaultValue={item.title}
          onChange={() => {
            if (clientError) setClientError('');
          }}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <div>
        <label
          htmlFor={`ev-edit-desc-${item.id}`}
          className="block text-xs font-medium text-gray-700 mb-1"
        >
          Description (optional)
        </label>
        <textarea
          id={`ev-edit-desc-${item.id}`}
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={item.description ?? ''}
          onChange={() => {
            if (clientError) setClientError('');
          }}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
        />
      </div>

      <SourceUrlsEditor
        idPrefix={`ev-edit-${item.id}`}
        urls={urls}
        disabled={editPending}
        onChange={(nextUrls) => {
          setUrls(nextUrls);
          if (clientError) setClientError('');
        }}
      />

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" size="sm" disabled={editPending}>
          {editPending ? 'Saving…' : 'Save Changes'}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={editPending} onClick={onClose}>
          Done
        </Button>
      </div>
    </form>
  );
}

function EvidenceCard({
  item,
  decisionId,
  onRequestDelete,
}: {
  item: EvidenceItem;
  decisionId: number;
  onRequestDelete: (item: EvidenceItem) => void;
}) {
  const [editing, setEditing] = useState(false);

  const safeLinks = item.source_urls
    .map((url) => getSafeHttpUrl(url))
    .filter((url): url is string => Boolean(url));

  return (
    <li className="rounded-xl border border-gray-200 bg-gray-50/50 p-4 sm:p-5">
      {!editing ? (
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900 break-words min-w-0 flex-1">
              {item.title}
            </h3>

            {item.canManage && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label={`Edit evidence ${item.title}`}
                  className="text-xs font-medium text-gray-600 hover:text-indigo-600 px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:border-indigo-200 transition-colors cursor-pointer"
                >
                  ✏️ Edit
                </button>
                <button
                  type="button"
                  onClick={() => onRequestDelete(item)}
                  aria-label={`Delete evidence ${item.title}`}
                  className="text-xs font-medium text-red-600 hover:text-red-700 px-2.5 py-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 transition-colors cursor-pointer"
                >
                  🗑️ Delete
                </button>
              </div>
            )}
          </div>

          {item.description && (
            <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line break-words">
              {item.description}
            </p>
          )}

          {safeLinks.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {safeLinks.map((safeHref, idx) => (
                <a
                  key={`${safeHref}-${idx}`}
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={safeHref}
                  aria-label={`Open source link ${safeHref} in a new tab`}
                  className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg border border-indigo-200/80 bg-white text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50/50 transition-colors"
                >
                  <span aria-hidden="true" className="shrink-0">
                    🔗
                  </span>
                  <span className="truncate">{formatReadableUrlLabel(safeHref)}</span>
                  <span aria-hidden="true" className="shrink-0">
                    ↗
                  </span>
                </a>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-400 pt-1">
            <span>👤 Added by {item.creatorName}</span>
            <span>
              📅{' '}
              {new Date(item.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          </div>
        </div>
      ) : (
        <EditEvidenceForm
          item={item}
          decisionId={decisionId}
          onClose={() => setEditing(false)}
        />
      )}
    </li>
  );
}

function AddEvidenceFields({
  disabled,
  onClearError,
}: {
  disabled: boolean;
  onClearError: () => void;
}) {
  const [urls, setUrls] = useState<string[]>(['']);

  return (
    <>
      <div>
        <label htmlFor="ev-add-title" className="block text-xs font-medium text-gray-700 mb-1">
          Title <span className="text-red-500">*</span>
        </label>
        <input
          id="ev-add-title"
          name="title"
          type="text"
          required
          aria-required="true"
          maxLength={200}
          disabled={disabled}
          onChange={onClearError}
          placeholder="e.g. Q3 Performance Benchmark Report"
          className="w-full px-3.5 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <div>
        <label htmlFor="ev-add-desc" className="block text-xs font-medium text-gray-700 mb-1">
          Description (optional)
        </label>
        <textarea
          id="ev-add-desc"
          name="description"
          rows={3}
          maxLength={2000}
          disabled={disabled}
          onChange={onClearError}
          placeholder="Summarize key findings or why this matters..."
          className="w-full px-3.5 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
        />
      </div>

      <SourceUrlsEditor
        idPrefix="ev-add"
        urls={urls}
        disabled={disabled}
        onChange={(nextUrls) => {
          setUrls(nextUrls);
          onClearError();
        }}
      />
    </>
  );
}

function AddEvidenceForm({
  decisionId,
  workspaceId,
  onClose,
}: {
  decisionId: number;
  workspaceId: number;
  onClose: () => void;
}) {
  const [addClientError, setAddClientError] = useState('');
  const [addState, addAction, addPending] = useActionState(createEvidenceAction, undefined);

  function handleAddSubmit(e: React.FormEvent<HTMLFormElement>) {
    const formData = new FormData(e.currentTarget);
    const err = validateEvidenceClient(
      String(formData.get('title') ?? ''),
      String(formData.get('description') ?? ''),
      formData.getAll('sourceUrls').map((v) => String(v))
    );
    if (err) {
      e.preventDefault();
      setAddClientError(err);
      return;
    }
    setAddClientError('');
  }

  const addErrorMessage = addClientError || addState?.error;

  return (
    <form
      action={addAction}
      onSubmit={handleAddSubmit}
      noValidate
      className="bg-gray-50 border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4"
    >
      <input type="hidden" name="decisionId" value={decisionId} />
      <input type="hidden" name="workspaceId" value={workspaceId} />

      <h3 className="text-sm font-semibold text-gray-900">Add New Evidence</h3>

      {addErrorMessage && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg"
        >
          {addErrorMessage}
        </div>
      )}

      {addState?.success && !addClientError && (
        <div
          role="status"
          className="bg-green-50 border border-green-200 text-green-700 text-xs px-3 py-2 rounded-lg"
        >
          ✅ {addState.success}
        </div>
      )}

      <AddEvidenceFields
        key={addState?.actionId ?? 'initial'}
        disabled={addPending}
        onClearError={() => {
          if (addClientError) setAddClientError('');
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={addPending}>
          {addPending ? 'Adding evidence…' : 'Save Evidence'}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={addPending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function EvidenceSection({
  decisionId,
  workspaceId,
  evidence,
}: EvidenceSectionProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EvidenceItem | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteSuccess, setDeleteSuccess] = useState('');
  const [deletePending, startDeleteTransition] = useTransition();

  useEffect(() => {
    if (!deleteTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !deletePending) {
        setDeleteTarget(null);
        setDeleteError('');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, deletePending]);

  function handleConfirmDelete(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!deleteTarget || deletePending) return;
    setDeleteError('');
    setDeleteSuccess('');

    const formData = new FormData(e.currentTarget);
    startDeleteTransition(async () => {
      const res = await deleteEvidenceAction(undefined, formData);
      if (res?.error) {
        setDeleteError(res.error);
        return;
      }
      setDeleteTarget(null);
      setDeleteSuccess(res?.success ?? 'Evidence deleted successfully.');
    });
  }

  return (
    <section
      aria-labelledby="evidence-section-heading"
      className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 id="evidence-section-heading" className="font-semibold text-gray-900">
            📚 Supporting Evidence ({evidence.length})
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Share research, links, and context to inform this decision.
          </p>
        </div>

        <Button
          variant={showAddForm ? 'secondary' : 'outline'}
          size="sm"
          onClick={() => {
            setDeleteSuccess('');
            setShowAddForm((prev) => !prev);
          }}
        >
          {showAddForm ? 'Close Form' : '+ Add Evidence'}
        </Button>
      </div>

      {/* Delete success feedback */}
      {deleteSuccess && (
        <div
          role="status"
          className="bg-green-50 border border-green-200 text-green-700 text-xs px-3.5 py-2.5 rounded-lg"
        >
          ✅ {deleteSuccess}
        </div>
      )}

      {/* Add Evidence Form */}
      {showAddForm && (
        <AddEvidenceForm
          decisionId={decisionId}
          workspaceId={workspaceId}
          onClose={() => setShowAddForm(false)}
        />
      )}

      {/* Evidence List or Empty State */}
      {evidence.length === 0 ? (
        <div className="border border-dashed border-gray-200 rounded-xl p-8 text-center">
          <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center text-lg mx-auto mb-3">
            📎
          </div>
          <p className="text-sm font-medium text-gray-900 mb-1">No evidence added yet</p>
          <p className="text-xs text-gray-500 mb-4 max-w-sm mx-auto">
            Add links, notes, or research findings to support this decision.
          </p>
          {!showAddForm && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDeleteSuccess('');
                setShowAddForm(true);
              }}
            >
              + Add first evidence
            </Button>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {evidence.map((item) => (
            <EvidenceCard
              key={item.id}
              item={item}
              decisionId={decisionId}
              onRequestDelete={(target) => {
                setDeleteError('');
                setDeleteSuccess('');
                setDeleteTarget(target);
              }}
            />
          ))}
        </ul>
      )}

      {/* Accessible Confirmation Dialog for Deletion */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-evidence-dialog-title"
        >
          <form
            onSubmit={handleConfirmDelete}
            className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <input type="hidden" name="evidenceId" value={deleteTarget.id} />
            <input type="hidden" name="decisionId" value={decisionId} />

            <div>
              <h3 id="delete-evidence-dialog-title" className="text-base font-bold text-gray-900">
                Delete Evidence?
              </h3>
              <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">
                Are you sure you want to delete{' '}
                <strong className="text-gray-900">&ldquo;{deleteTarget.title}&rdquo;</strong>? This
                action cannot be undone.
              </p>
            </div>

            {deleteError && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg"
              >
                {deleteError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deletePending}
                onClick={() => {
                  setDeleteError('');
                  setDeleteTarget(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="danger" size="sm" disabled={deletePending}>
                {deletePending ? 'Deleting…' : 'Confirm Delete'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
