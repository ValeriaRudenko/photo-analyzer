import { motion } from 'framer-motion';
import { useState } from 'react';
import LoginForm from '../components/LoginForm';
import RegisterForm from '../components/RegisterForm';

const LandingPage = () => {
  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-12 px-6 py-16 md:flex-row md:items-center">
      <div className="flex-1 space-y-6 text-center md:text-left">
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="font-display text-4xl text-white md:text-5xl"
        >
          Photo Analyzer
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1, duration: 0.6 }}
          className="text-lg text-white/70"
        >
          Upload, organize, and explore your visual stories with a luminous interface designed for creators.
        </motion.p>
        <div className="grid grid-cols-2 gap-6 text-left">
          {[
            'Secure JWT authentication',
            'Drag & drop uploads with progress',
            'Folder-aware gallery filtering',
            'Immersive previews & downloads'
          ].map((feature) => (
            <motion.div
              key={feature}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.4 }}
              className="rounded-2xl border border-white/10 bg-card/60 p-4 text-sm text-white/80 shadow-lg backdrop-blur"
            >
              {feature}
            </motion.div>
          ))}
        </div>
      </div>
      <div className="flex-1 rounded-2xl border border-white/10 bg-card/80 p-8 shadow-2xl backdrop-blur">
        <div className="mb-8 flex gap-3 rounded-2xl bg-white/5 p-1 text-sm font-medium">
          {(
            [
              { id: 'login', label: 'Login' },
              { id: 'register', label: 'Register' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 rounded-2xl px-4 py-2 transition ${
                activeTab === tab.id ? 'bg-gradient-to-r from-accentStart to-accentEnd text-white shadow-glow' : 'text-white/60'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="space-y-6"
        >
          {activeTab === 'login' ? <LoginForm /> : <RegisterForm onSuccess={() => setActiveTab('login')} />}
        </motion.div>
      </div>
    </div>
  );
};

export default LandingPage;
