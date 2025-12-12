import type { FC } from 'react';

interface PaginationControlsProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}

const PaginationControls: FC<PaginationControlsProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  disabled = false
}) => {
  const safeTotalPages = Math.max(1, totalPages);
  const safeCurrentPage = Math.min(Math.max(1, currentPage), safeTotalPages);
  const canGoPrev = safeCurrentPage > 1;
  const canGoNext = safeCurrentPage < safeTotalPages;

  const handlePrev = () => {
    if (disabled || !canGoPrev) return;
    onPageChange(safeCurrentPage - 1);
  };

  const handleNext = () => {
    if (disabled || !canGoNext) return;
    onPageChange(safeCurrentPage + 1);
  };

  return (
    <div className="flex items-center gap-3 text-white/80">
      <button
        type="button"
        onClick={handlePrev}
        disabled={!canGoPrev || disabled}
        className={`rounded-xl px-3 py-1 text-sm font-semibold transition ${
          !canGoPrev || disabled
            ? 'cursor-not-allowed bg-white/5 text-white/40'
            : 'bg-white/10 text-white hover:bg-white/20'
        }`}
      >
        Previous
      </button>
      <div className="flex items-center gap-2 text-sm">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs uppercase tracking-wide text-white/70">
          Page {safeCurrentPage} of {safeTotalPages}
        </span>
        <label className="flex items-center gap-2 text-xs uppercase tracking-wide text-white/60">
          Go to
          <input
            type="number"
            min={1}
            max={safeTotalPages}
            value={safeCurrentPage}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isNaN(value)) return;
              const nextPage = Math.min(Math.max(1, value), safeTotalPages);
              if (nextPage !== safeCurrentPage) {
                onPageChange(nextPage);
              }
            }}
            className="w-20 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-white focus:border-accentStart focus:outline-none"
            disabled={disabled}
          />
        </label>
      </div>
      <button
        type="button"
        onClick={handleNext}
        disabled={!canGoNext || disabled}
        className={`rounded-xl px-3 py-1 text-sm font-semibold transition ${
          !canGoNext || disabled
            ? 'cursor-not-allowed bg-white/5 text-white/40'
            : 'bg-white/10 text-white hover:bg-white/20'
        }`}
      >
        Next
      </button>
    </div>
  );
};

export default PaginationControls;
