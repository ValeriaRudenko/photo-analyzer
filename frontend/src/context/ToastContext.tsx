import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

type ToastStatus = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  status: ToastStatus;
}

interface ToastContextValue {
  showToast: (message: string, status?: ToastStatus) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const statusStyles: Record<ToastStatus, string> = {
  success: 'bg-success/20 border-success text-success',
  error: 'bg-error/20 border-error text-error',
  info: 'bg-white/10 border-white/20 text-white'
};

export const ToastProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const createToastId = useCallback(() => {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback((message: string, status: ToastStatus = 'info') => {
    const id = createToastId();
    setToasts((current) => [...current, { id, message, status }]);
    setTimeout(() => removeToast(id), 4000);
  }, [createToastId, removeToast]);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed top-6 right-6 z-50 flex flex-col gap-3">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className={`rounded-2xl border px-5 py-3 font-body shadow-lg backdrop-blur ${statusStyles[toast.status]}`}
            >
              {toast.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
