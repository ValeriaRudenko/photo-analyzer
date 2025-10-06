import { Link, useNavigate } from 'react-router-dom';
import RegisterForm from '../components/RegisterForm';

const RegisterPage = () => {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-card/80 p-10 shadow-2xl backdrop-blur">
        <h1 className="mb-2 text-center font-display text-3xl text-white">Create an account</h1>
        <p className="mb-8 text-center text-sm text-white/70">Join Photo Analyzer to upload, analyze, and enjoy your imagery.</p>
        <RegisterForm onSuccess={() => navigate('/login')} />
        <p className="mt-8 text-center text-sm text-white/60">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-white">
            Login
          </Link>
        </p>
      </div>
    </div>
  );
};

export default RegisterPage;
