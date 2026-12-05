'use client';

import { useEffect, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import { CURATED_MALAYSIAN_DESTINATIONS, type GeocodeItem } from '@/lib/transitDestinations';
import { useLanguage } from '@/context/LanguageContext';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange: (address: string) => void;
  inline?: boolean;
};

export function AddressSuggestions({ value, onChange, disabled, inline, onFocus, ...inputProps }: Props) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<{ query: string; items: GeocodeItem[] }>();
  const query = value.trim();
  const matches = results?.query === query ? results.items : [];
  const items = matches.length || !inline || query.length < 2 ? matches
    : CURATED_MALAYSIAN_DESTINATIONS.filter(item => item.display_name.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    if (!open || disabled || query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&kind=address`, {
          signal: controller.signal,
        });
        const data = response.ok ? await response.json() : [];
        if (!controller.signal.aborted && Array.isArray(data)) setResults({ query, items: data });
      } catch {
        // Manual entry remains available when address search is offline.
        if (!controller.signal.aborted) setResults({ query, items: [] });
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, open, disabled]);

  return (
    <div className="relative min-w-0 flex-1" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        setOpen(false);
      }
    }}>
      <input {...inputProps} type="text" value={value} disabled={disabled} autoComplete="off"
        onFocus={event => { setOpen(true); onFocus?.(event); }}
        onChange={event => { onChange(event.target.value); setOpen(true); }} />
      {open && !disabled && query.length >= 2 && (items.length > 0 || (inline && results?.query !== query)) && (
        <ul aria-label={t('profile.addressSuggestions', 'Address suggestions')}
          className={`mt-1 max-h-44 overflow-y-auto rounded-xl border border-neutral-200 bg-white ${inline ? '' : 'absolute inset-x-0 top-full z-20 shadow-lg'}`}>
          {inline && results?.query !== query && (
            <li role="status" className="p-2 text-sm">{t('bookingFlow.searching', 'Searching addresses…')}</li>
          )}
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
