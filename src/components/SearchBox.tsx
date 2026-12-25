// A search field over a long list: what is typed shows at once, the list follows when it can.
import { startTransition, useState, type ComponentProps } from 'react';

export function SearchBox({ onSearch, ...rest }: { onSearch: (q: string) => void } & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [text, setText] = useState('');
  return (
    <input
      {...rest}
      value={text}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        startTransition(() => onSearch(next));
      }}
    />
  );
}
