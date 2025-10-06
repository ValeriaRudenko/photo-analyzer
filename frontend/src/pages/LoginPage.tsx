import { Link, useLocation, useNavigate } from 'react-router-dom';
import LoginForm from '../components/LoginForm';

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-card/80 p-10 shadow-2xl backdrop-blur">
        <h1 className="mb-2 text-center font-display text-3xl text-white">Welcome back</h1>
        <p className="mb-8 text-center text-sm text-white/70">Log in to continue exploring your Photo Analyzer gallery.</p>
        <LoginForm onSuccess={() => navigate(location.state?.from?.pathname ?? '/')} />
        <p className="mt-8 text-center text-sm text-white/60">
          Don’t have an account?{' '}
          <Link to="/register" className="font-medium text-white">
            Register
          </Link>
        </p>
      </div>
    </div>
  );
};

export default LoginPage;
