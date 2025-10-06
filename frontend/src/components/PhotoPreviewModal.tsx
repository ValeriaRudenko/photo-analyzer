import { AnimatePresence, motion } from 'framer-motion';
import type { Photo } from '../types';

interface PhotoPreviewModalProps {
  photo: Photo | null;
  imageUrl: string | null;
  onClose: () => void;
}

const PhotoPreviewModal = ({ photo, imageUrl, onClose }: PhotoPreviewModalProps) => (
  <AnimatePresence>
    {photo && imageUrl ? (
      <motion.div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="relative max-h-[90vh] w-[90vw] max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-black/60 p-4 shadow-2xl"
        >
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-full bg-white/10 px-3 py-1 text-sm text-white transition hover:bg-white/20"
          >
            Close
          </button>
          <img src={imageUrl} alt={photo.filename} className="mx-auto max-h-[75vh] w-auto rounded-xl object-contain" />
          <div className="mt-4 text-center text-sm text-white/70">
            <p className="font-medium text-white">{photo.filename}</p>
            <p className="text-xs uppercase tracking-wide text-white/50">{photo.folder}</p>
            <p className="text-xs text-white/50">Uploaded {new Date(photo.uploadedAt).toLocaleString()}</p>
          </div>
        </motion.div>
      </motion.div>
    ) : null}
  </AnimatePresence>
);

export default PhotoPreviewModal;
