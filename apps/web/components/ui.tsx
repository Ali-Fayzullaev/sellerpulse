import type { ReactNode } from 'react';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
      {children && (
        <div className="page-actions flex max-w-full flex-wrap items-center gap-3">{children}</div>
      )}
    </div>
  );
}

export function Card({
  title,
  children,
  className = '',
  action,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={`panel p-4 sm:p-6 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-bold tracking-tight">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export const selectClass = 'field select-field';
export const secondaryButtonClass = 'btn outline-btn';

export function PeriodPicker({
  value,
  onChange,
}: {
  value: '7' | '30' | null;
  onChange: (period: '7' | '30') => void;
}) {
  return (
    <div role="group" aria-label="Период" className="period-picker">
      {(['7', '30'] as const).map((p) => (
        <button key={p} type="button" aria-pressed={value === p} onClick={() => onChange(p)}>
          {p} дней
        </button>
      ))}
    </div>
  );
}

export function Skeleton() {
  return (
    <div className="skeleton" role="status" aria-label="Загрузка данных">
      <i />
      <i />
      <i />
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="empty-state">{children}</p>;
}

export const MARKETPLACE_LABELS = { WB: 'Wildberries', OZON: 'Ozon' } as const;
