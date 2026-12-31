import { useHome } from '../../../contexts/HomeContext';

/** One line for a to-do list that did not load in full; nothing when it did. */
export function TodoIncomplete() {
  const { todoIncomplete, refreshHome } = useHome();
  if (!todoIncomplete) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-text">
      <span>Some items did not load</span>
      <button
        type="button"
        onClick={() => void refreshHome()}
        className="px-2.5 py-1 rounded-md border border-border font-medium text-text hover:bg-surface-hover"
      >
        Try again
      </button>
    </div>
  );
}
