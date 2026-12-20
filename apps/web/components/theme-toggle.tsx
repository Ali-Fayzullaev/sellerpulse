'use client';

import { Check, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { applyTheme, readTheme, type ThemeChoice } from '@/lib/theme';

const OPTIONS: { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Светлая', icon: Sun },
  { value: 'dark', label: 'Тёмная', icon: Moon },
  { value: 'system', label: 'Как в системе', icon: Monitor },
];

export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>('system');

  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  function position() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || !menu.current) return;
    const style = menu.current.style;
    style.setProperty('--anchor-right', rect.right + 'px');
    const above =
      window.innerHeight - rect.bottom < 210 && rect.top > window.innerHeight - rect.bottom;
    style.top = above ? 'auto' : rect.bottom + 8 + 'px';
    style.bottom = above ? window.innerHeight - rect.top + 8 + 'px' : 'auto';
    style.maxHeight =
      Math.max(0, (above ? rect.top : window.innerHeight - rect.bottom) - 16) + 'px';
  }

  useEffect(() => {
    const reposition = () => {
      if (menu.current?.matches(':popover-open')) position();
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, []);

  useEffect(() => {
    setChoice(readTheme());
    // Follow the OS while the choice is "system".
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (readTheme() === 'system') applyTheme('system');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="theme-picker"
        aria-label="Тема"
        title={`Тема · ${OPTIONS.find((o) => o.value === choice)?.label}`}
        popoverTarget={id}
        onClick={position}
      >
        <Moon className="dark:hidden" size={20} aria-hidden />
        <Sun className="hidden dark:block" size={20} aria-hidden />
      </button>
      <div
        className="theme-list"
        ref={menu}
        id={id}
        popover="auto"
        role="group"
        aria-label="Оформление"
      >
        {OPTIONS.map(({ value, label, icon: Icon }) => (
          <button
            type="button"
            key={value}
            aria-pressed={choice === value}
            onClick={() => {
              setChoice(value);
              applyTheme(value);
              menu.current?.hidePopover();
              trigger.current?.focus({ preventScroll: true });
            }}
          >
            <Icon size={18} aria-hidden />
            {label}
            {choice === value && <Check size={17} strokeWidth={2.6} aria-hidden />}
          </button>
        ))}
      </div>
    </>
  );
}
