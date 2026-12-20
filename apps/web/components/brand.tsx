import Link from 'next/link';
import Image from 'next/image';

export function Brand({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="brand">
      <Image unoptimized src="/icon.svg" alt="" width={39} height={39} />
      SellerPulse
    </Link>
  );
}
