import { FormEvent, useState } from 'react';
import GradientButton from './GradientButton';
import InputField from './InputField';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

interface LoginFormProps {
  onSuccess?: () => void;
}

const LoginForm = ({ onSuccess }: LoginFormProps) => {
  const { login } = useAuth();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    try {
      await login(email, password);
      onSuccess?.();
    } catch (error) {
      showToast('Invalid email or password', 'error');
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
      <GradientButton type="submit" disabled={isSubmitting} fullWidth>
        {isSubmitting ? 'Signing In...' : 'Login'}
      </GradientButton>
    </form>
  );
};

export default LoginForm;
