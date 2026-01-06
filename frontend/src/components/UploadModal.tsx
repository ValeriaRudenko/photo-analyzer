import { ChangeEvent, DragEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CloudUpload, FolderPlus, ImagePlus } from 'lucide-react';
import GradientButton from './GradientButton';
import { uploadBatch, uploadPhoto } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: (folder?: string) => void;
  availableFolders: string[];
  defaultFolder?: string;
}

const UploadModal = ({ isOpen, onClose, onUploaded, availableFolders, defaultFolder }: UploadModalProps) => {
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [folder, setFolder] = useState(defaultFolder ?? '');
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const { showToast } = useToast();

  const resetState = useCallback(() => {
    setFiles([]);
    setProgressMap({});
    setUploading(false);
  }, []);

  useEffect(() => {
    setFolder(defaultFolder ?? '');
  }, [defaultFolder, isOpen]);

  const closeModal = useCallback(() => {
    if (uploading) return;
    resetState();
    onClose();
  }, [onClose, resetState, uploading]);

  const handleFiles = useCallback((incoming: FileList | File[]) => {
    const accepted = Array.from(incoming).filter((file) => file.type.startsWith('image/'));
    if (!accepted.length) {
      showToast('Please select image files only.', 'error');
      return;
    }
    setFiles(accepted);
    setProgressMap(Object.fromEntries(accepted.map((file) => [file.name, 0])));
  }, [showToast]);

  const onDrop = useCallback((event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    handleFiles(event.dataTransfer.files);
  }, [handleFiles]);

  const onBrowse = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (!list?.length) return;
    handleFiles(list);
  }, [handleFiles]);

  const totalProgress = useMemo(() => {
    if (!files.length) return 0;
    const total = files.reduce((sum, file) => sum + (progressMap[file.name] ?? 0), 0);
    return Math.round(total / files.length);
  }, [files, progressMap]);

  const performUpload = useCallback(async () => {
    if (!files.length) {
      showToast('Select images to upload.', 'error');
      return;
    }
    setUploading(true);
    try {
      if (files.length === 1) {
        const file = files[0];
        await uploadPhoto(file, folder || undefined, (progress) => {
          setProgressMap((current) => ({ ...current, [file.name]: progress }));
        });
      } else {
        await uploadBatch(files, folder || undefined, (progress, file) => {
          setProgressMap((current) => ({ ...current, [file.name]: progress }));
        });
      }
      showToast('Upload complete! ✨', 'success');
      onUploaded(folder || "default");
      resetState();
      onClose();
    } catch (error) {
      showToast('Upload failed. Please try again.', 'error');
      setUploading(false);
    }
  }, [files, folder, onClose, onUploaded, resetState, showToast]);

  const folderOptions = useMemo(() => Array.from(new Set([...availableFolders, folder].filter(Boolean))), [availableFolders, folder]);

  return (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 180, damping: 20 }}
            className="w-full max-w-2xl rounded-2xl border border-white/10 bg-card/90 p-8 text-white shadow-2xl backdrop-blur"
          >
            <div className="mb-6 flex items-center justify-between">
              <h2 className="font-display text-2xl">Upload Photos</h2>
              <button onClick={closeModal} className="text-white/60 transition hover:text-white">Close</button>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              <label
                onDragOver={(event) => event.preventDefault()}
                onDrop={onDrop}
                className="flex h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-white/5 text-center transition hover:border-accentEnd hover:bg-white/10"
              >
                <CloudUpload className="mb-3 h-10 w-10 text-accentEnd" />
                <p className="font-medium">Drag & drop images here</p>
                <p className="text-sm text-white/60">or click to browse</p>
                <input type="file" multiple className="hidden" accept="image/*" onChange={onBrowse} />
              </label>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-white/70">
                  <ImagePlus className="h-4 w-4" /> Selected Files
                </p>
                <div className="flex max-h-40 flex-col gap-3 overflow-y-auto pr-2 text-sm text-white/70">
                  {files.length ? (
                    files.map((file) => (
                      <div key={file.name} className="space-y-1 rounded-xl bg-black/20 p-3">
                        <div className="flex items-center justify-between">
                          <span className="truncate font-medium text-white">{file.name}</span>
                          <span>{progressMap[file.name] ?? 0}%</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-accentStart to-accentEnd"
                            style={{ width: `${progressMap[file.name] ?? 0}%` }}
                          />
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-white/50">No images selected yet.</p>
                  )}
                </div>
              </div>
            </div>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
                <FolderPlus className="h-5 w-5 text-accentEnd" />
                <input
                  type="text"
                  value={folder}
                  onChange={(event) => setFolder(event.target.value)}
                  placeholder="Folder name (optional)"
                  className="flex-1 bg-transparent outline-none"
                />
              </label>
              {folderOptions.length ? (
                <select
                  value={folder}
                  onChange={(event) => setFolder(event.target.value)}
                  className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none"
                >
                  <option value="">Select existing folder</option>
                  {folderOptions.map((name) => (
                    <option key={name} value={name} className="text-black">
                      {name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            {files.length ? (
              <div className="mt-6">
                <div className="mb-3 h-2 w-full rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-accentStart to-accentEnd"
                    style={{ width: `${totalProgress}%` }}
                  />
                </div>
                <p className="text-xs text-white/60">Overall progress: {totalProgress}%</p>
              </div>
            ) : null}
            <div className="mt-8 flex justify-end gap-3">
              <button
                onClick={closeModal}
                disabled={uploading}
                className="rounded-2xl px-4 py-2 text-sm text-white/70 transition hover:text-white disabled:cursor-not-allowed"
              >
                Cancel
              </button>
              <GradientButton onClick={performUpload} disabled={uploading}>
                {uploading ? 'Uploading...' : 'Start Upload'}
              </GradientButton>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

export default UploadModal;
