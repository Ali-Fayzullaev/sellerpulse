import { Suspense } from 'react';
import { AuthCard } from '@/components/auth-card';
import { VerifyEmail } from './verify-email';

export const metadata = { title: 'Подтверждение email · SellerPulse' };

export default function VerifyEmailPage() {
  return (
    <AuthCard title="Подтверждение email">
      <Suspense>
        <VerifyEmail />
      </Suspense>
    </AuthCard>
  );
}
