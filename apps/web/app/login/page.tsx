import { Suspense } from 'react';
import { AuthCard } from '@/components/auth-card';
import { LoginForm } from './login-form';

export const metadata = { title: 'Вход · SellerPulse' };

export default function LoginPage() {
  return (
    <AuthCard title="Вход">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}
