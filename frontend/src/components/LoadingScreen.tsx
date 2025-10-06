import { motion } from 'framer-motion';

const LoadingScreen = () => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background text-center">
    <motion.div
      className="h-16 w-16 rounded-full border-4 border-accentStart/40 border-t-accentEnd"
      animate={{ rotate: 360 }}
      transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
    />
    <p className="font-display text-xl tracking-wide text-white">Preparing your gallery...</p>
  </div>
);

export default LoadingScreen;
