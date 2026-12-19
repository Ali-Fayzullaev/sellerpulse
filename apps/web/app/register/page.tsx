import { AuthCard } from '@/components/auth-card';
import { RegisterForm } from './register-form';

export const metadata = { title: 'Регистрация · SellerPulse' };

export default function RegisterPage() {
  return (
    <AuthCard title="Регистрация">
      <RegisterForm />
    </AuthCard>
  );
}
