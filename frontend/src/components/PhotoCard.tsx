import { motion } from 'framer-motion';
import { Download, Maximize2, Trash2 } from 'lucide-react';
import type { Photo } from '../types';

interface PhotoCardProps {
  photo: Photo;
  previewUrl: string;
  onView: (photo: Photo) => void;
  onDownload: (photo: Photo) => void;
  onDelete: (photo: Photo) => void;
  isDeleting?: boolean;
  selected?: boolean;
  onToggleSelect?: (photo: Photo) => void;
}

const PhotoCard = ({
  photo,
  previewUrl,
  onView,
  onDownload,
  onDelete,
  isDeleting = false,
  selected = false,
  onToggleSelect
}: PhotoCardProps) => (
  <motion.div
    whileHover={{ y: -4, scale: 1.01 }}
    className="group relative overflow-hidden rounded-2xl border border-white/10 bg-card/70 shadow-lg backdrop-blur"
  >
    <img src={previewUrl} alt={photo.filename} className="h-56 w-full object-cover" loading="lazy" />
    <button
      type="button"
      onClick={() => onToggleSelect?.(photo)}
      className={`absolute left-3 top-3 z-20 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-black/40 text-xs font-semibold text-white transition hover:scale-105 ${
        selected ? 'bg-emerald-500/80 text-white shadow' : ''
      }`}
      aria-pressed={selected}
      aria-label={selected ? 'Deselect photo' : 'Select photo'}
    >
      {selected ? '✓' : ''}
    </button>
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/60 opacity-0 transition pointer-events-none group-hover:pointer-events-auto group-hover:opacity-100">
      <button
        onClick={() => onView(photo)}
        className="flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-2 text-sm text-white transition hover:bg-white/20"
      >
        <Maximize2 className="h-4 w-4" /> View Full
      </button>
      <button
        onClick={() => onDownload(photo)}
        className="flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-2 text-sm text-white transition hover:bg-white/20"
      >
        <Download className="h-4 w-4" /> Download
      </button>
      <button
        onClick={() => onDelete(photo)}
        disabled={isDeleting}
        className={`flex items-center gap-2 rounded-2xl px-4 py-2 text-sm transition ${
          isDeleting ? 'cursor-not-allowed bg-white/5 text-white/50' : 'bg-red-500/80 text-white hover:bg-red-500'
        }`}
      >
        {isDeleting ? 'Deleting…' : (<><Trash2 className="h-4 w-4" /> Delete</>)}
      </button>
    </div>
    <div className="space-y-1 p-4 text-sm text-white/80">
      <p className="truncate font-medium text-white">{photo.filename}</p>
      <p className="text-xs uppercase tracking-wide text-white/60">{photo.folder}</p>
      <p className="text-xs text-white/50">Uploaded {new Date(photo.uploadedAt).toLocaleString()}</p>
    </div>
  </motion.div>
);

export default PhotoCard;
