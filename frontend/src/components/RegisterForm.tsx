import { FormEvent, useMemo, useState } from 'react';
import GradientButton from './GradientButton';
import InputField from './InputField';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

interface RegisterFormProps {
  onSuccess?: () => void;
}

const passwordStrength = (password: string) => {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return score;
};

const strengthLabels = ['Too weak', 'Weak', 'Okay', 'Strong', 'Ultra'];

const RegisterForm = ({ onSuccess }: RegisterFormProps) => {
  const { register } = useAuth();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const strengthScore = useMemo(() => passwordStrength(password), [password]);
  const strengthPercentage = (strengthScore / 4) * 100;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      showToast('Passwords do not match', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      await register(email, password);
      onSuccess?.();
    } catch (error) {
      showToast('Unable to register. Please try again.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <InputField
        label="Email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        required
        placeholder="you@example.com"
      />
      <InputField
        label="Password"
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        required
        placeholder="••••••••"
      />
      <div className="space-y-2">
        <div className="h-2 w-full rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-accentStart to-accentEnd transition-all"
            style={{ width: `${Math.max(10, strengthPercentage)}%` }}
          />
        </div>
        <p className="text-xs text-white/70">Strength: {strengthLabels[strengthScore]}</p>
      </div>
      <InputField
        label="Confirm Password"
        type="password"
        value={confirmPassword}
        onChange={(event) => setConfirmPassword(event.target.value)}
        required
        placeholder="••••••••"
      />
      <GradientButton type="submit" disabled={isSubmitting} fullWidth>
        {isSubmitting ? 'Creating Account...' : 'Register'}
      </GradientButton>
    </form>
  );
};

export default RegisterForm;
