import { Suspense } from 'react';
import { AuthCard } from '@/components/auth-card';
import { ResetPasswordForm } from './reset-password-form';

export const metadata = { title: 'Новый пароль · SellerPulse' };

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Новый пароль">
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </AuthCard>
  );
}
