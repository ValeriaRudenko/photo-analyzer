import axios from 'axios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '../components/AppHeader';
import FolderSidebar from '../components/FolderSidebar';
import GalleryGrid from '../components/GalleryGrid';
import PhotoPreviewModal from '../components/PhotoPreviewModal';
import UploadModal from '../components/UploadModal';
import { useToast } from '../context/ToastContext';
import {
  deleteFolder,
  deletePhoto,
  fetchFolders,
  fetchPhotos,
  fetchDhashAnalysis,
  getDownloadUrl,
  getPreviewUrl,
  startDhashAnalysis,
} from '../lib/api';
import type { Folder, Photo, DhashAnalysis } from '../types';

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
  const [hashAnalysis, setHashAnalysis] = useState<DhashAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isFetchingAnalysis, setIsFetchingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisPhotoMap, setAnalysisPhotoMap] = useState<Record<string, Photo>>({});
  const [deletingPhotoIds, setDeletingPhotoIds] = useState<Record<string, boolean>>({});
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);

  const folderNames = useMemo(() => folders.map((folder) => folder.name), [folders]);

  const updateAnalysisPhotoMap = useCallback((items: Photo[]) => {
    if (!items.length) return;
    setAnalysisPhotoMap((current) => {
      const updated = { ...current };
      items.forEach((photo) => {
        updated[photo.id] = photo;
      });
      return updated;
    });
  }, []);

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

  useEffect(() => {
    updateAnalysisPhotoMap(photos);
  }, [photos, updateAnalysisPhotoMap]);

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

  const loadAnalysisPhotoMetadata = useCallback(
    async (folder: string) => {
      try {
        const data = await fetchPhotos({ folder, page: 1, limit: 5000 });
        updateAnalysisPhotoMap(data.items);
      } catch (error) {
        console.error('Unable to load analysis previews.', error);
      }
    },
    [updateAnalysisPhotoMap]
  );

  const fetchExistingAnalysis = useCallback(
    async (folder: string) => {
      setIsFetchingAnalysis(true);
      setAnalysisError(null);
      try {
        const result = await fetchDhashAnalysis(folder);
        setHashAnalysis(result);
        await loadAnalysisPhotoMetadata(folder);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404) {
          setHashAnalysis(null);
        } else {
          console.error(error);
          setAnalysisError('Failed to load analysis for this album.');
        }
      } finally {
        setIsFetchingAnalysis(false);
      }
    },
    [loadAnalysisPhotoMetadata]
  );

  useEffect(() => {
    setAnalysisPhotoMap({});
    setHashAnalysis(null);
    setAnalysisError(null);
    if (!selectedFolder) {
      setIsFetchingAnalysis(false);
      return;
    }
    void fetchExistingAnalysis(selectedFolder);
  }, [selectedFolder, fetchExistingAnalysis]);

  const handleDeletePhoto = useCallback(
    async (photo: Photo) => {
      const confirmed = window.confirm(`Delete ${photo.filename}? This cannot be undone.`);
      if (!confirmed) {
        return;
      }
      setDeletingPhotoIds((current) => ({ ...current, [photo.id]: true }));
      try {
        await deletePhoto(photo);
        showToast('Photo deleted successfully.', 'success');
        setPhotos((current) => current.filter((item) => item.id !== photo.id));
        setAnalysisPhotoMap((current) => {
          const updated = { ...current };
          delete updated[photo.id];
          return updated;
        });
        void loadFolders();
        if (selectedFolder === photo.folder) {
          try {
            await fetchExistingAnalysis(photo.folder);
          } catch (error) {
            console.error('Failed to refresh analysis after deletion', error);
          }
        }
      } catch (error) {
        console.error(error);
        showToast('Failed to delete photo. Please try again.', 'error');
      } finally {
        setDeletingPhotoIds((current) => {
          const updated = { ...current };
          delete updated[photo.id];
          return updated;
        });
      }
    },
    [fetchExistingAnalysis, loadFolders, selectedFolder, showToast]
  );

  const handleAnalyzeAlbum = useCallback(async () => {
    if (!selectedFolder) {
      return;
    }
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      // Для dHash максимум допустимої відстані між хешами, наприклад 10
      await startDhashAnalysis(selectedFolder, { maxDistance: 10, maxImages: 5000 });
      const result = await fetchDhashAnalysis(selectedFolder);
      setHashAnalysis(result);
      await loadAnalysisPhotoMetadata(selectedFolder);
    } catch (error) {
      console.error(error);
      setAnalysisError('Failed to analyze images. Please try again.');
      showToast('Failed to analyze images. Please try again.', 'error');
    } finally {
      setIsAnalyzing(false);
    }
  }, [selectedFolder, loadAnalysisPhotoMetadata, showToast]);

  const getPhotoById = useCallback(
    (imageId: string) => analysisPhotoMap[imageId] ?? photos.find((photo) => photo.id === imageId),
    [analysisPhotoMap, photos]
  );

  const renderThumbnails = (imageIds: string[]) => (
    <div className="flex flex-wrap gap-3">
      {imageIds.map((imageId) => {
        const photo = getPhotoById(imageId);
        if (!photo) {
          return (
            <div
              key={imageId}
              className="flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/5 text-[10px] text-white/60"
            >
              Preview unavailable
            </div>
          );
        }
        return (
          <img
            key={imageId}
            src={getPreviewUrl(photo)}
            alt={photo.filename}
            title={photo.filename}
            className="h-20 w-20 rounded-xl object-cover shadow-md"
          />
        );
      })}
    </div>
  );

  const renderAnalysisContent = () => {
    if (!selectedFolder) {
      return <p>Select a folder to analyze similar photos.</p>;
    }
    if (isLoading) {
      return <p>Loading photos...</p>;
    }
    if (!photos.length) {
      return <p>No photos yet. Upload some images to analyze.</p>;
    }
    if (analysisError) {
      return <p className="text-red-300">{analysisError}</p>;
    }
    if (isAnalyzing) {
      return <p>Analyzing similar photos...</p>;
    }
    if (isFetchingAnalysis) {
      return <p>Loading analysis results...</p>;
    }
    if (!hashAnalysis) {
      return <p>No analysis performed yet. Press Analyze to find similar photos.</p>;
    }

    const hasSeries = hashAnalysis.series.length > 0;

    return (
      <div className="flex flex-col gap-5">
        {hasSeries ? (
          hashAnalysis.series.map((series, index) => (
            <div key={series.seriesId} className="rounded-xl border border-white/10 bg-white/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-white">
                <span className="font-medium">Series #{index + 1}</span>
                <span className="text-sm text-white/70">{series.imageIds.length} similar photos</span>
              </div>
              <div className="mt-4">{renderThumbnails(series.imageIds)}</div>
            </div>
          ))
        ) : (
          <p>No similar photo series were detected for this album.</p>
        )}
        {hashAnalysis.singles.length ? (
          <div>
            <p className="font-medium text-white">Single photos (no similar images found)</p>
            <div className="mt-4">{renderThumbnails(hashAnalysis.singles)}</div>
          </div>
        ) : null}
      </div>
    );
  };

  const analyzeDisabled = !selectedFolder || !photos.length || isAnalyzing || isLoading || isFetchingAnalysis;
  const analyzeButtonLabel = isAnalyzing ? 'Analyzing similar photos...' : 'Analyze similar photos';

  const handleDeleteFolder = useCallback(async () => {
    if (!selectedFolder) {
      return;
    }
    const confirmed = window.confirm(`Delete folder "${selectedFolder}" and all of its photos? This cannot be undone.`);
    if (!confirmed) {
      return;
    }
    setIsDeletingFolder(true);
    try {
      await deleteFolder(selectedFolder);
      showToast(`Folder ${selectedFolder} deleted.`, 'success');
      setSelectedFolder(undefined);
      setPhotos([]);
      setHashAnalysis(null);
      setAnalysisPhotoMap({});
      setNextPage(undefined);
      void loadFolders();
    } catch (error) {
      console.error(error);
      showToast('Failed to delete folder. Please try again.', 'error');
    } finally {
      setIsDeletingFolder(false);
    }
  }, [loadFolders, selectedFolder, showToast]);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-8 px-6 py-10 lg:flex-row">
      <FolderSidebar folders={folders} activeFolder={selectedFolder} onSelect={handleFolderChange} />
      <div className="flex flex-1 flex-col gap-6">
        <AppHeader onUploadClick={() => setIsModalOpen(true)} />
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-card/70 p-6 shadow-xl backdrop-blur">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-2xl text-white">Similar photo analysis</h2>
                <p className="text-sm text-white/60">Find series of similar photos inside the selected album.</p>
              </div>
              <button
                onClick={handleAnalyzeAlbum}
                disabled={analyzeDisabled}
                className={`rounded-2xl px-5 py-2 text-sm font-semibold transition ${
                  analyzeDisabled
                    ? 'cursor-not-allowed bg-white/10 text-white/40'
                    : 'bg-gradient-to-r from-accentStart to-accentEnd text-white shadow-glow hover:opacity-90'
                }`}
              >
                {analyzeButtonLabel}
              </button>
            </div>
            <div className="rounded-2xl border border-white/5 bg-black/20 p-4 text-sm text-white/70">
              {renderAnalysisContent()}
            </div>
          </div>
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
                {selectedFolder ? (
                  <button
                    onClick={handleDeleteFolder}
                    disabled={isDeletingFolder}
                    className={`rounded-2xl px-4 py-2 text-sm transition ${
                      isDeletingFolder
                        ? 'cursor-not-allowed bg-red-500/20 text-white/50'
                        : 'bg-red-500/80 text-white hover:bg-red-500'
                    }`}
                  >
                    {isDeletingFolder ? 'Deleting folder…' : 'Delete folder'}
                  </button>
                ) : null}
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
                  onDelete={handleDeletePhoto}
                  deletingPhotoIds={deletingPhotoIds}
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
