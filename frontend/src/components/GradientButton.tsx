import clsx from 'clsx';
import React from 'react';

interface GradientButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  fullWidth?: boolean;
}

const GradientButton: React.FC<GradientButtonProps> = ({ children, className, fullWidth, ...props }) => (
  <button
    className={clsx(
      'bg-gradient-to-r from-accentStart to-accentEnd px-6 py-3 font-medium uppercase tracking-wide text-white shadow-md transition-all hover:scale-[1.03] hover:shadow-glow focus:outline-none focus:ring-2 focus:ring-accentEnd/50 rounded-2xl',
      fullWidth && 'w-full justify-center',
      className
    )}
    {...props}
  >
    {children}
  </button>
);

export default GradientButton;
