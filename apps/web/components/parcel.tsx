import Image from 'next/image';
import { ArrowUpRight, Check } from 'lucide-react';

export function Parcel() {
  return (
    <div className="parcel" aria-hidden="true">
      <svg className="orbit" viewBox="0 0 600 500" fill="none">
        <ellipse
          cx="300"
          cy="254"
          rx="304"
          ry="131"
          transform="rotate(-26 300 254)"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeDasharray="6 7"
        />
        <path d="M122 57q0 24-23 24 23 0 23 24 0-24 23-24-23 0-23-24Z" fill="#8853ff" />
        <path d="M152 45q0 12-12 12 12 0 12 12 0-12 12-12-12 0-12-12Z" fill="#b595ff" />
        <path
          d="M503 342q0 34-33 34 33 0 33 34 0-34 33-34-33 0-33-34Z"
          fill="#b8f733"
          transform="rotate(12 503 376)"
        />
        <circle cx="33" cy="309" r="6" fill="#9762ff" />
        <circle cx="565" cy="216" r="7" fill="#9762ff" />
      </svg>
      <Image
        unoptimized
        src="/parcel.webp"
        alt=""
        width={1254}
        height={1254}
        preload
        className="box-art"
      />
      <div className="float-card revenue">
        <div className="flex items-center justify-between">
          Выручка{' '}
          <span>
            <ArrowUpRight size="1.15em" strokeWidth={2.6} />
            9,2%
          </span>
        </div>
        <strong>284 650 ₽</strong>
        <svg viewBox="0 0 178 49" fill="none">
          <defs>
            <linearGradient id="glow" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#955fff" stopOpacity=".42" />
              <stop offset="1" stopColor="#955fff" stopOpacity="0" />
            </linearGradient>
            <path
              id="trend"
              d="M2 40C14 39 15 27 23 29S36 41 49 29 62 10 75 20 94 32 106 20 118 6 128 12 141 25 153 14Q166 2 176 3"
            />
          </defs>
          <path
            d="M2 40C14 39 15 27 23 29S36 41 49 29 62 10 75 20 94 32 106 20 118 6 128 12 141 25 153 14Q166 2 176 3V49H2Z"
            fill="url(#glow)"
          />
          <use href="#trend" stroke="#8550ff" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
      <div className="float-card order">
        <span>
          <Check size="1.65em" strokeWidth={2.8} />
        </span>
        <div>
          Новый заказ<strong>+ 3 490 ₽</strong>
        </div>
      </div>
    </div>
  );
}
