import { motion } from 'framer-motion';
import { LogOut } from 'lucide-react';
import GradientButton from './GradientButton';
import { useAuth } from '../context/AuthContext';

interface AppHeaderProps {
  onUploadClick: () => void;
}

const AppHeader = ({ onUploadClick }: AppHeaderProps) => {
  const { user, logout } = useAuth();
  const initials = user?.email?.[0]?.toUpperCase() ?? 'U';

  return (
    <header className="flex flex-col gap-6 rounded-2xl border border-white/10 bg-card/80 p-6 shadow-xl backdrop-blur lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-4">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="rounded-full bg-gradient-to-r from-accentStart to-accentEnd p-3 shadow-glow"
        >
          <span className="font-display text-lg text-white">PA</span>
        </motion.div>
        <div>
          <h1 className="font-display text-2xl text-white">Photo Analyzer</h1>
          <p className="text-sm text-white/60">Hello, {user?.email}</p>
        </div>
      </div>
      <div className="flex flex-col gap-3 text-sm text-white/70 sm:flex-row sm:items-center">
        <button
          onClick={onUploadClick}
          className="rounded-2xl bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/20"
        >
          Upload Photos
        </button>
        <div className="flex items-center gap-3 rounded-2xl bg-white/10 px-4 py-2 text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 font-semibold">{initials}</span>
          <div className="hidden flex-col text-xs text-white/70 sm:flex">
            <span className="text-white">{user?.email}</span>
            <span>Logged in</span>
          </div>
          <GradientButton onClick={logout} className="flex items-center gap-2 px-4 py-2 text-xs uppercase">
            <LogOut className="h-4 w-4" /> Logout
          </GradientButton>
        </div>
      </div>
    </header>
  );
};

export default AppHeader;
