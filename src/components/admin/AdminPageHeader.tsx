import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function AdminPageHeader({ icon: Icon, title, description, children }: {
  icon: LucideIcon;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-slate-100 bg-linear-to-br from-slate-50 via-white to-white p-5 shadow-xs sm:p-7">
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-800 sm:size-12">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-neutral-950 sm:text-3xl">{title}</h1>
          {description && <p className="mt-1 max-w-xl text-sm leading-relaxed text-neutral-600">{description}</p>}
        </div>
      </div>
      {children}
    </header>
  );
}
