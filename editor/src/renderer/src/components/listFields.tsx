// Editors for list fields (`textList`, `numberList`): one item per line, so dialogue
// lines, shop stock and prices are typed the way they read. Registered with the
// field-widget registry, like every other field type.

import { useEffect, useState } from 'react';
import { registerFieldWidget, type FieldWidgetProps } from './fields';

function ListEditor({ value, onChange, numbers }: FieldWidgetProps & { numbers: boolean }) {
  const items = Array.isArray(value) ? (value as (string | number)[]) : [];
  const text = items.map(String).join('\n');
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const commit = () => {
    const lines = draft.split('\n').map((l) => l.trim()).filter((l, i, all) => l !== '' || i < all.length - 1);
    const next = numbers ? lines.map(Number).filter(Number.isFinite) : lines.filter((l) => l !== '');
    if (JSON.stringify(next) !== JSON.stringify(items)) onChange(next);
    else setDraft(text);
  };
  return (
    <div className="list-field">
      <textarea
        className="text-input list-input"
        value={draft}
        rows={Math.min(8, Math.max(2, draft.split('\n').length))}
        spellCheck={!numbers}
        placeholder={numbers ? 'One number per line' : 'One item per line'}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) commit();
          if (e.key === 'Escape') setDraft(text);
        }}
      />
      <span className="list-count">{items.length} {items.length === 1 ? 'item' : 'items'}</span>
    </div>
  );
}

registerFieldWidget('textList', (p) => <ListEditor {...p} numbers={false} />);
registerFieldWidget('numberList', (p) => <ListEditor {...p} numbers />);
