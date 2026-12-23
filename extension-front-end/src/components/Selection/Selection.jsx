import { useState } from 'react';
import PropTypes from 'prop-types';
import './Selection.css';

export function useSelection() {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState(() => new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  const toggle = (id, post) => setSelected(current => {
    const next = new Map(current);
    if (next.has(id)) next.delete(id);
    else next.set(id, post);
    return next;
  });
  const cancel = () => {
    setActive(false);
    setSelected(new Map());
    setMessage('');
  };
  const run = async (action, label, confirmation) => {
    if (confirmation && !window.confirm(confirmation)) return;
    setBusy(true);
    setMessage('');
    const failures = new Map();
    for (const [id, post] of selected) {
      try {
        await action(post);
      } catch (error) {
        console.error(`Could not ${label} post:`, error);
        failures.set(id, post);
      }
    }
    const succeeded = selected.size - failures.size;
    setSelected(failures);
    setFailed(failures.size > 0);
    setMessage(`${succeeded} ${label === 'remove' ? 'removed' : 'bookmarked'}${failures.size ? `; ${failures.size} failed and remain selected. Please retry.` : '.'}`);
    setBusy(false);
  };
  return { active, setActive, selected, setSelected, busy, message, failed, toggle, cancel, run };
}

export default function Selection({ selection, visible, onRemove, onBookmark, removeDescription }) {
  const { active, setActive, selected, setSelected, busy, message, failed, cancel, run } = selection;
  const visibleIds = new Set(visible.map(([id]) => id));
  const hidden = [...selected.keys()].filter(id => !visibleIds.has(id)).length;
  return (
    <section className="selection-controls" aria-label="Post selection">
      {!active ? (
        <button type="button" onClick={() => setActive(true)}>Select posts</button>
      ) : (
        <>
          <div role="status">{selected.size} selected{hidden > 0 && ` (${hidden} hidden by filters or collapsed replies)`}</div>
          <div className="selection-actions">
            <button type="button" disabled={busy || !visible.length} onClick={() => setSelected(current => new Map([...current, ...visible]))}>Select all visible</button>
            <button type="button" disabled={busy || !selected.size} onClick={() => run(onBookmark, 'bookmark')}>Bookmark selected</button>
            <button type="button" disabled={busy || !selected.size} onClick={() => run(onRemove, 'remove', `Remove ${selected.size} selected ${selected.size === 1 ? 'post' : 'posts'}? ${removeDescription}`)}>Remove selected</button>
            <button type="button" disabled={busy} onClick={cancel}>Cancel selection</button>
          </div>
        </>
      )}
      {message && <div role={failed ? 'alert' : 'status'}>{message}</div>}
    </section>
  );
}

Selection.propTypes = {
  selection: PropTypes.object.isRequired,
  visible: PropTypes.array.isRequired,
  onRemove: PropTypes.func.isRequired,
  onBookmark: PropTypes.func.isRequired,
  removeDescription: PropTypes.string.isRequired
};
