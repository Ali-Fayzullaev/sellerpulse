'use client';

import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FeedItem } from '@sellerpulse/shared';

function play(context: AudioContext) {
  const now = context.currentTime;
  for (const [offset, hz] of [
    [0, 659],
    [0.115, 988],
  ] as const) {
    const tone = context.createOscillator(),
      gain = context.createGain();
    tone.frequency.value = hz;
    gain.gain.setValueAtTime(0, now + offset);
    gain.gain.linearRampToValueAtTime(0.085, now + offset + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.36);
    tone.connect(gain).connect(context.destination);
    tone.start(now + offset);
    tone.stop(now + offset + 0.38);
  }
}

export function OrderSound({ userId, events }: { userId: string; events: FeedItem[] | null }) {
  const key = 'sp:order-sound:' + userId;
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const previous = useRef<Set<string> | null>(null);
  const latest = useRef('');
  useEffect(() => {
    try {
      setEnabled(localStorage.getItem(key) === 'on');
    } catch {
      /* Private mode */
    }
    return () => {
      void audio.current?.close();
      audio.current = null;
    };
  }, [key]);
  async function unlock() {
    try {
      const ctx = (audio.current ??= new AudioContext());
      if (ctx.state !== 'running') await ctx.resume();
      setError(false);
      return ctx;
    } catch {
      setError(true);
      return null;
    }
  }
  useEffect(() => {
    if (!enabled) return;
    const resume = () => {
      if (!audio.current || audio.current.state === 'suspended') void unlock();
    };
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
    return () => {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
    };
  }, [enabled]);
  useEffect(() => {
    if (!events) return;
    const orders = events.filter((e) => e.kind === 'order');
    const known = previous.current;
    const fresh = known && orders.some((e) => !known.has(e.id) && e.time >= latest.current);
    const ids = [...orders.map((e) => e.id), ...(known ?? [])];
    previous.current = new Set([...new Set(ids)].slice(0, 100));
    if (orders[0] && orders[0].time > latest.current) latest.current = orders[0].time;
    if (enabled && fresh && audio.current?.state === 'running') play(audio.current);
  }, [events, enabled]);
  async function toggle() {
    if (!enabled) {
      const ctx = await unlock();
      if (!ctx) return;
      play(ctx);
    }
    setEnabled(!enabled);
    try {
      localStorage.setItem(key, enabled ? 'off' : 'on');
    } catch {
      /* Active tab only */
    }
  }
  return (
    <>
      <div className="sound-controls">
        <button
          type="button"
          role="switch"
          aria-label="Звук новых заказов"
          aria-checked={enabled}
          onClick={() => void toggle()}
        >
          {enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}Звук заказов <i />
        </button>
        {enabled && (
          <button
            className="text-[var(--accent)]"
            onClick={() => void unlock().then((ctx) => ctx && play(ctx))}
          >
            Проверить
          </button>
        )}
      </div>
      {error ? (
        <p role="alert" className="hint">
          Браузер заблокировал звук.
        </p>
      ) : (
        enabled && (
          <p className="hint">
            Работает в открытом кабинете после нажатия на странице. В фоне браузер может
            приостановить звук.
          </p>
        )
      )}
    </>
  );
}
