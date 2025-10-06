import clsx from 'clsx';
import React from 'react';

interface InputFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
}

const InputField = React.forwardRef<HTMLInputElement, InputFieldProps>(
  ({ label, error, className, ...props }, ref) => (
    <label className="flex flex-col gap-2 text-sm font-medium">
      <span className="text-textPrimary/80">{label}</span>
      <input
        ref={ref}
        className={clsx(
          'rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-accentEnd focus:ring-2 focus:ring-accentEnd/40',
          error && 'border-error/60 focus:border-error focus:ring-error/30',
          className
        )}
        {...props}
      />
      {error ? <span className="text-xs text-error">{error}</span> : null}
    </label>
  )
);

InputField.displayName = 'InputField';

export default InputField;
