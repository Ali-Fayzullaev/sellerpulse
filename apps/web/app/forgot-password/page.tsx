import { AuthCard } from '@/components/auth-card';
import { ForgotPasswordForm } from './forgot-password-form';

export const metadata = { title: 'Восстановление пароля · SellerPulse' };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Восстановление пароля">
      <ForgotPasswordForm />
    </AuthCard>
  );
}
