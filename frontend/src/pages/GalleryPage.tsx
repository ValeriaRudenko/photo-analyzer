import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '../components/AppHeader';
import FolderSidebar from '../components/FolderSidebar';
import GalleryGrid from '../components/GalleryGrid';
import PhotoPreviewModal from '../components/PhotoPreviewModal';
import UploadModal from '../components/UploadModal';
import { useToast } from '../context/ToastContext';
import { fetchFolders, fetchPhotos, getDownloadUrl, getPreviewUrl } from '../lib/api';
import type { Folder, Photo } from '../types';

const FOLDER_STORAGE_KEY = 'photo-analyzer-active-folder';

const GalleryPage = () => {
  const { showToast } = useToast();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    return localStorage.getItem(FOLDER_STORAGE_KEY) ?? undefined;
  });
  const [nextPage, setNextPage] = useState<number | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<Photo | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const folderNames = useMemo(() => folders.map((folder) => folder.name), [folders]);

  const loadFolders = useCallback(async () => {
    try {
      const data = await fetchFolders();
      setFolders(data);
    } catch (error) {
      showToast('Unable to load folders.', 'error');
    }
  }, [showToast]);

  const loadPhotos = useCallback(
    async (options?: { page?: number; append?: boolean; folder?: string }) => {
      const { page, append, folder } = options ?? {};
      const folderToUse = folder ?? selectedFolder;
      const pageToUse = page ?? 1;
      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }
      try {
        const data = await fetchPhotos({ folder: folderToUse, page: pageToUse, limit: 20 });
        setPhotos((current) => (append ? [...current, ...data.items] : data.items));
        setNextPage(data.nextPage);
      } catch (error) {
        showToast('Unable to load photos.', 'error');
      } finally {
        if (append) {
          setIsLoadingMore(false);
        } else {
          setIsLoading(false);
        }
      }
    },
    [selectedFolder, showToast]
  );

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    void loadPhotos({ page: 1 });
  }, [loadPhotos]);

  const handleFolderChange = useCallback(
    (folder?: string) => {
      setSelectedFolder(folder);
      setNextPage(undefined);
      if (typeof window !== 'undefined') {
        if (folder) {
          localStorage.setItem(FOLDER_STORAGE_KEY, folder);
        } else {
          localStorage.removeItem(FOLDER_STORAGE_KEY);
        }
      }
    },
    []
  );

  const handleRefresh = useCallback(() => {
    setNextPage(undefined);
    void loadFolders();
    void loadPhotos({ append: false, folder: selectedFolder, page: 1 });
  }, [loadFolders, loadPhotos, selectedFolder]);

  const handleViewPhoto = useCallback((photo: Photo) => {
    setPreviewPhoto(photo);
    setPreviewUrl(getDownloadUrl(photo));
  }, []);

  const handleDownloadPhoto = useCallback((photo: Photo) => {
    const url = getDownloadUrl(photo);
    window.open(url, '_blank');
  }, []);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-8 px-6 py-10 lg:flex-row">
      <FolderSidebar folders={folders} activeFolder={selectedFolder} onSelect={handleFolderChange} />
      <div className="flex flex-1 flex-col gap-6">
        <AppHeader onUploadClick={() => setIsModalOpen(true)} />
        <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-card/70 p-6 shadow-xl backdrop-blur">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl text-white">Gallery</h2>
              <p className="text-sm text-white/60">
                {selectedFolder ? `Showing photos from ${selectedFolder}` : 'All your uploaded photos'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={selectedFolder ?? ''}
                onChange={(event) => handleFolderChange(event.target.value || undefined)}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white outline-none"
              >
                <option value="">All folders</option>
                {folderNames.map((name) => (
                  <option key={name} value={name} className="text-black">
                    {name}
                  </option>
                ))}
              </select>
              <button
                onClick={handleRefresh}
                className="rounded-2xl bg-white/10 px-4 py-2 text-sm text-white/80 transition hover:bg-white/20"
              >
                Refresh
              </button>
            </div>
          </div>
          {isLoading ? (
            <div className="flex min-h-[300px] items-center justify-center text-white/70">Loading photos...</div>
          ) : photos.length ? (
            <>
              <GalleryGrid
                photos={photos}
                onView={handleViewPhoto}
                onDownload={handleDownloadPhoto}
                getPreview={(photo) => getPreviewUrl(photo)}
              />
              {nextPage ? (
                <button
                  onClick={() => loadPhotos({ page: nextPage, append: true })}
                  className="mt-6 self-center rounded-2xl bg-white/10 px-5 py-2 text-sm text-white transition hover:bg-white/20"
                  disabled={isLoadingMore}
                >
                  {isLoadingMore ? 'Loading...' : 'Load more'}
                </button>
              ) : null}
            </>
          ) : (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-4 text-center text-white/60">
              <p>No photos yet. Start by uploading your first memories.</p>
              <button
                onClick={() => setIsModalOpen(true)}
                className="rounded-2xl bg-gradient-to-r from-accentStart to-accentEnd px-5 py-2 text-sm uppercase text-white shadow-glow"
              >
                Upload Photos
              </button>
            </div>
          )}
        </div>
      </div>
      <UploadModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onUploaded={handleRefresh}
        availableFolders={folderNames}
        defaultFolder={selectedFolder}
      />
      <PhotoPreviewModal
        photo={previewPhoto}
        imageUrl={previewUrl}
        onClose={() => {
          setPreviewPhoto(null);
          setPreviewUrl(null);
        }}
      />
    </div>
  );
};

export default GalleryPage;
