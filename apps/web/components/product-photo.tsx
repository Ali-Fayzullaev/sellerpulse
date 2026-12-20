'use client';

import Image from 'next/image';
import { Package } from 'lucide-react';
import { useState } from 'react';

const names = [/футболк/i, /носки/i, /кружк/i, /рюкзак/i, /шапк/i, /чехол/i];

export function ProductPhoto({ title, imageUrl }: { title: string; imageUrl?: string | null }) {
  const [broken, setBroken] = useState('');
  const index = names.findIndex((pattern) => pattern.test(title));
  if (imageUrl?.startsWith('https://') && imageUrl !== broken)
    return (
      <Image
        unoptimized
        alt=""
        className="product-photo"
        width={44}
        height={44}
        src={imageUrl}
        referrerPolicy="no-referrer"
        onError={() => setBroken(imageUrl)}
      />
    );
  if (index === -1)
    return (
      <span className="product-photo">
        <Package size={19} />
      </span>
    );
  return (
    <span
      aria-hidden
      className="product-photo"
      style={{
        backgroundImage: 'url(/products.webp)',
        backgroundSize: '300% 200%',
        backgroundPosition: (index % 3) * 50 + '% ' + (index > 2 ? 100 : 0) + '%',
      }}
    />
  );
}
