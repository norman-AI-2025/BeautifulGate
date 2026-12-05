'use client';

import { useEffect, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import type { GeocodeItem } from '@/lib/transitDestinations';
import { useLanguage } from '@/context/LanguageContext';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange: (address: string) => void;
};

export function AddressSuggestions({ value, onChange, disabled, ...inputProps }: Props) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<{ query: string; items: GeocodeItem[] }>();
  const query = value.trim();
  const items = open && !disabled && results?.query === query ? results.items : [];

  useEffect(() => {
    if (!open || disabled || query.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&kind=address`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && Array.isArray(data)) setResults({ query, items: data });
      } catch {
        // Manual entry remains available when address search is offline.
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, open, disabled]);

  return (
    <div className="relative" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        setOpen(false);
      }
    }}>
      <input {...inputProps} type="text" value={value} disabled={disabled} autoComplete="off"
        onChange={event => { onChange(event.target.value); setOpen(true); }} />
      {items.length > 0 && (
        <ul aria-label={t('profile.addressSuggestions', 'Address suggestions')}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-xl border border-neutral-200 bg-white shadow-lg">
          {items.map(item => (
            <li key={item.id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm text-neutral-900 hover:bg-orange-50 focus-visible:bg-orange-50"
                onMouseDown={event => event.preventDefault()}
                onClick={() => { onChange(item.display_name); setOpen(false); }}>
                {item.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
