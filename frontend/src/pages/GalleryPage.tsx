import axios from 'axios';
import { Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '../components/AppHeader';
import FolderSidebar from '../components/FolderSidebar';
import GalleryGrid from '../components/GalleryGrid';
import PhotoPreviewModal from '../components/PhotoPreviewModal';
import UploadModal from '../components/UploadModal';
import PaginationControls from '../components/PaginationControls';
import { useToast } from '../context/ToastContext';
import {
  deleteFolder,
  deletePhoto,
  deletePhotosBulk,
  fetchFolders,
  fetchPhotos,
  fetchDhashAnalysis,
  fetchAlbumQuality,
  getDownloadUrl,
  getPreviewUrl,
  downloadPhotosBulk,
  movePhotos,
  startDhashAnalysis,
  startQualityAnalysis,
} from '../lib/api';
import type {
  AlbumQuality,
  DhashAnalysis,
  Folder,
  Photo,
  QualityMetrics,
  PhotoIdentifier
} from '../types';

const FOLDER_STORAGE_KEY = 'photo-analyzer-active-folder';
const SERIES_PER_PAGE = 3;

const GalleryPage = () => {
  const { showToast } = useToast();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    return localStorage.getItem(FOLDER_STORAGE_KEY) ?? undefined;
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<Photo | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [hashAnalysis, setHashAnalysis] = useState<DhashAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isFetchingAnalysis, setIsFetchingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisPhotoMap, setAnalysisPhotoMap] = useState<Record<string, Photo>>({});
  const [deletingPhotoIds, setDeletingPhotoIds] = useState<Record<string, boolean>>({});
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);
  const [qualityData, setQualityData] = useState<AlbumQuality | null>(null);
  const [isQualityAnalyzing, setIsQualityAnalyzing] = useState(false);
  const [isFetchingQuality, setIsFetchingQuality] = useState(false);
  const [qualityError, setQualityError] = useState<string | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkDownloading, setIsBulkDownloading] = useState(false);
  const [isMovingPhotos, setIsMovingPhotos] = useState(false);
  const [seriesPage, setSeriesPage] = useState(1);
  const [isAnalysisDeleting, setIsAnalysisDeleting] = useState(false);

  const folderNames = useMemo(() => folders.map((folder) => folder.name), [folders]);

  const qualityMetricsMap = useMemo(() => {
    if (!qualityData?.items.length) return {} as Record<string, QualityMetrics>;
    return qualityData.items.reduce<Record<string, QualityMetrics>>((acc, item) => {
      acc[item.photoId] = item;
      return acc;
    }, {});
  }, [qualityData]);

  const buildIdentifierKey = useCallback(
    (identifier: PhotoIdentifier) => `${identifier.folder}|${identifier.filename}`,
    []
  );

  const getPhotoById = useCallback(
    (imageId: string) => analysisPhotoMap[imageId] ?? photos.find((photo) => photo.id === imageId),
    [analysisPhotoMap, photos]
  );

  const selectedPhotos = useMemo(
    () =>
      Array.from(selectedPhotoIds)
        .map((id) => getPhotoById(id))
        .filter((photo): photo is Photo => Boolean(photo)),
    [getPhotoById, selectedPhotoIds]
  );

  const hasSelection = selectedPhotoIds.size > 0;
  const showPagination = totalPages > 1 && photos.length > 0;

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

  const clearSelection = useCallback(() => {
    setSelectedPhotoIds(new Set());
  }, []);

  const toggleSelectPhoto = useCallback((photo: Photo) => {
    setSelectedPhotoIds((current) => {
      const updated = new Set(current);
      if (updated.has(photo.id)) {
        updated.delete(photo.id);
      } else {
        updated.add(photo.id);
      }
      return updated;
    });
  }, []);

  const toggleSelectImageId = useCallback(
    (imageId: string) => {
      const photo = getPhotoById(imageId);
      if (!photo) return;
      toggleSelectPhoto(photo);
    },
    [getPhotoById, toggleSelectPhoto]
  );

  const selectImageIds = useCallback(
    (imageIds: string[]) => {
      const photosToSelect = imageIds
        .map((id) => getPhotoById(id))
        .filter((photo): photo is Photo => Boolean(photo));

      if (!photosToSelect.length) return;

      setSelectedPhotoIds((current) => {
        const updated = new Set(current);
        photosToSelect.forEach((photo) => updated.add(photo.id));
        return updated;
      });
    },
    [getPhotoById]
  );

  useEffect(() => {
    setSelectedPhotoIds((current) => {
      const updated = new Set<string>();
      current.forEach((id) => {
        if (analysisPhotoMap[id] || photos.some((photo) => photo.id === id)) {
          updated.add(id);
        }
      });
      return updated;
    });
  }, [analysisPhotoMap, photos]);

  const buildIdentifierFromImageId = useCallback(
    (imageId: string): { key: string; identifier: PhotoIdentifier } | null => {
      const photo = getPhotoById(imageId);
      if (!photo) return null;
      const identifier = { folder: photo.folder, filename: photo.filename };
      return { key: buildIdentifierKey(identifier), identifier };
    },
    [buildIdentifierKey, getPhotoById]
  );

  const computeQualityScore = useCallback((metrics: QualityMetrics) => {
    const sharpness = metrics.sharpness ?? 0;
    const blur = metrics.blurExtent ?? 0;
    const over = metrics.overexposedRatio ?? 0;
    const under = metrics.underexposedRatio ?? 0;
    const brightness = metrics.brightness ?? 0;

    const sharpComponent = Math.log10(1 + sharpness) * 10;
    const blurPenalty = blur * 10;
    const exposurePenalty = (over + under) * 40;
    const targetBrightness = 140;
    const brightnessPenalty = Math.abs(brightness - targetBrightness) / 10;

    let score = sharpComponent - blurPenalty - exposurePenalty - brightnessPenalty;

    const facesCount = metrics.facesCount ?? 0;
    const closedEyes = metrics.closedEyesCount ?? 0;

    if (facesCount > 0) {
      if (closedEyes > 0) {
        score -= closedEyes * 5;
      } else if (metrics.allEyesOpen) {
        score += 5;
      }
    }

    return score;
  }, []);

  const rankImagesByQuality = useCallback(
    (imageIds: string[]) => {
      const scored = imageIds
        .map((id) => {
          const metrics = qualityMetricsMap[id];
          if (!metrics) return null;
          return { id, metrics, score: computeQualityScore(metrics) };
        })
        .filter((entry): entry is { id: string; metrics: QualityMetrics; score: number } => Boolean(entry));

      if (!scored.length) return { orderedIds: imageIds, best: undefined };

      const withFaces = scored.filter((item) => (item.metrics.facesCount ?? 0) > 0);
      const allEyesOpen = withFaces.filter((item) => (item.metrics.closedEyesCount ?? 0) === 0);

      let best: { id: string; metrics: QualityMetrics; score: number } | undefined;

      if (allEyesOpen.length) {
        best = allEyesOpen.reduce((prev, curr) => (curr.score > prev.score ? curr : prev));
      } else if (withFaces.length) {
        best = withFaces
          .slice()
          .sort((a, b) => {
            const aClosed = a.metrics.closedEyesCount ?? 0;
            const bClosed = b.metrics.closedEyesCount ?? 0;
            if (aClosed !== bClosed) return aClosed - bClosed;
            return b.score - a.score;
          })[0];
      } else {
        best = scored.slice().sort((a, b) => b.score - a.score)[0];
      }

      const remaining = scored
        .filter((item) => item.id !== best?.id)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.id);

      const missing = imageIds.filter((id) => !qualityMetricsMap[id]);

      const orderedIds = best ? [best.id, ...remaining, ...missing] : [...remaining, ...missing];

      return { orderedIds, best };
    },
    [computeQualityScore, qualityMetricsMap]
  );

  const loadFolders = useCallback(async () => {
    try {
      const data = await fetchFolders();
      setFolders(data);
    } catch (error) {
      showToast('Unable to load folders.', 'error');
    }
  }, [showToast]);

  const loadPhotos = useCallback(
    async (options?: { page?: number; folder?: string }) => {
      const { page, folder } = options ?? {};
      const folderToUse = folder ?? selectedFolder;
      const pageToUse = page ?? 1;
      setIsLoading(true);
      try {
        const data = await fetchPhotos({ folder: folderToUse, page: pageToUse, limit: 20 });
        setPhotos(data.items);
        setCurrentPage(data.page);
        const computedTotalPages = data.totalPages ?? Math.max(1, Math.ceil(data.total / 20));
        setTotalPages(computedTotalPages);
      } catch (error) {
        showToast('Unable to load photos.', 'error');
      } finally {
        setIsLoading(false);
      }
    },
    [selectedFolder, showToast]
  );

  const handlePageChange = useCallback(
    (page: number) => {
      clearSelection();
      void loadPhotos({ folder: selectedFolder, page });
    },
    [clearSelection, loadPhotos, selectedFolder]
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

  useEffect(() => {
    if (!hashAnalysis?.series?.length) {
      setSeriesPage(1);
      return;
    }

    const maxSeriesPage = Math.max(1, Math.ceil(hashAnalysis.series.length / SERIES_PER_PAGE));
    setSeriesPage((current) => Math.min(Math.max(1, current), maxSeriesPage));
  }, [hashAnalysis?.series?.length]);

  const handleFolderChange = useCallback(
    (folder?: string) => {
      setSelectedFolder(folder);
      setCurrentPage(1);
      setTotalPages(1);
      clearSelection();
      if (typeof window !== 'undefined') {
        if (folder) {
          localStorage.setItem(FOLDER_STORAGE_KEY, folder);
        } else {
          localStorage.removeItem(FOLDER_STORAGE_KEY);
        }
      }
    },
    [clearSelection]
  );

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

  const loadQualityMetrics = useCallback(
    async (folder: string) => {
      setIsFetchingQuality(true);
      setQualityError(null);
      try {
        const result = await fetchAlbumQuality(folder);
        setQualityData(result);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404) {
          setQualityData(null);
        } else {
          console.error('Unable to load quality metrics.', error);
          setQualityError('Failed to load quality metrics for this album.');
        }
      } finally {
        setIsFetchingQuality(false);
      }
    },
    []
  );

  useEffect(() => {
    setAnalysisPhotoMap({});
    setHashAnalysis(null);
    setAnalysisError(null);
    setQualityData(null);
    setQualityError(null);
    setSeriesPage(1);
    if (!selectedFolder) {
      setIsFetchingAnalysis(false);
      setIsFetchingQuality(false);
      return;
    }
    void fetchExistingAnalysis(selectedFolder);
    void loadQualityMetrics(selectedFolder);
  }, [selectedFolder, fetchExistingAnalysis, loadQualityMetrics]);

  const handleRefresh = useCallback(() => {
    setCurrentPage(1);
    setTotalPages(1);
    clearSelection();
    void loadFolders();
    void loadPhotos({ folder: selectedFolder, page: 1 });
    if (selectedFolder) {
      void fetchExistingAnalysis(selectedFolder);
      void loadQualityMetrics(selectedFolder);
    }
  }, [
    clearSelection,
    fetchExistingAnalysis,
    loadFolders,
    loadPhotos,
    loadQualityMetrics,
    selectedFolder
  ]);

  const handleUploadComplete = useCallback(
    (uploadedFolder?: string) => {
      if (uploadedFolder) {
        handleFolderChange(uploadedFolder);
        void loadFolders();
        return;
      }
      handleRefresh();
    },
    [handleFolderChange, handleRefresh, loadFolders]
  );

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
        setSelectedPhotoIds((current) => {
          const updated = new Set(current);
          updated.delete(photo.id);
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

  const identifiersFromPhotos = useCallback(
    (items: Photo[]): PhotoIdentifier[] =>
      items.map((item) => ({ folder: item.folder, filename: item.filename })),
    []
  );

  const removeDeletedFromState = useCallback(
    (deletedIds: Set<string>, deletedKeys: Set<string>) => {
      if (!deletedIds.size && !deletedKeys.size) return;

      setPhotos((current) => current.filter((photo) => !deletedKeys.has(buildIdentifierKey(photo))));
      setAnalysisPhotoMap((current) => {
        const updated = { ...current };
        deletedIds.forEach((id) => {
          delete updated[id];
        });
        return updated;
      });
      setSelectedPhotoIds((current) => {
        const updated = new Set(current);
        deletedIds.forEach((id) => updated.delete(id));
        return updated;
      });
      setHashAnalysis((current) => {
        if (!current) return current;
        const updatedSeries = current.series
          .map((series) => ({
            ...series,
            imageIds: series.imageIds.filter((id) => !deletedIds.has(id))
          }))
          .filter((series) => series.imageIds.length > 0);
        const updatedSingles = current.singles.filter((id) => !deletedIds.has(id));
        return { ...current, series: updatedSeries, singles: updatedSingles };
      });
    },
    [buildIdentifierKey]
  );

  const handleDeleteSelected = useCallback(async () => {
    if (!selectedPhotos.length) return;
    const confirmed = window.confirm(
      `Delete ${selectedPhotos.length} selected photo${selectedPhotos.length > 1 ? 's' : ''}? This cannot be undone.`
    );
    if (!confirmed) return;

    setIsBulkDeleting(true);
    try {
      const response = await deletePhotosBulk(identifiersFromPhotos(selectedPhotos));
      const deletedKeys = new Set(
        response.results
          .filter((item) => item.status === 'deleted')
          .map((item) => buildIdentifierKey({ folder: item.folder ?? '', filename: item.filename ?? '' }))
      );

      const deletedIds = new Set(
        selectedPhotos.filter((photo) => deletedKeys.has(buildIdentifierKey(photo))).map((photo) => photo.id)
      );

      if (deletedKeys.size && deletedIds.size) {
        removeDeletedFromState(deletedIds, deletedKeys);
        showToast('Selected photos deleted.', 'success');
        void loadFolders();
      } else if (deletedKeys.size) {
        showToast('No selected photos were deleted.', 'info');
      } else {
        showToast('No selected photos were deleted.', 'info');
      }
    } catch (error) {
      console.error(error);
      showToast('Failed to delete selected photos. Please try again.', 'error');
    } finally {
      clearSelection();
      setIsBulkDeleting(false);
    }
  }, [
    buildIdentifierKey,
    clearSelection,
    deletePhotosBulk,
    identifiersFromPhotos,
    loadFolders,
    removeDeletedFromState,
    selectedPhotos,
    showToast
  ]);

  const handleDownloadSelected = useCallback(async () => {
    if (!selectedPhotos.length) return;
    setIsBulkDownloading(true);
    try {
      const blob = await downloadPhotosBulk(identifiersFromPhotos(selectedPhotos));
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = selectedFolder ? `${selectedFolder}-photos.zip` : 'photos.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      showToast('Download started.', 'success');
    } catch (error) {
      console.error(error);
      showToast('Failed to download selected photos. Please try again.', 'error');
    } finally {
      setIsBulkDownloading(false);
    }
  }, [identifiersFromPhotos, selectedFolder, selectedPhotos, showToast]);

  const handleMoveSelected = useCallback(async () => {
    if (!selectedPhotos.length) return;
    const targetFolder = window.prompt('Move selected photos to folder:', selectedFolder ?? '')?.trim();

    if (!targetFolder) return;

    setIsMovingPhotos(true);
    try {
      const response = await movePhotos(identifiersFromPhotos(selectedPhotos), targetFolder);
      const movedKeys = new Set(
        response.results
          .filter((item) => item.status === 'moved' && item.folder && item.filename)
          .map((item) => buildIdentifierKey({ folder: item.folder!, filename: item.filename! }))
      );

      if (!movedKeys.size) {
        showToast('No photos were moved.', 'info');
        return;
      }

      setPhotos((current) => {
        const updated = current.map((photo) => {
          if (!movedKeys.has(buildIdentifierKey(photo))) return photo;

          const updatedFolder = targetFolder;
          return {
            ...photo,
            folder: updatedFolder,
            downloadPath: `/download/${photo.username}/${updatedFolder}/${photo.filename}`,
            previewPath: `/download_preview/${photo.username}/${updatedFolder}/${photo.filename}`
          };
        });

        if (!selectedFolder) return updated;
        return updated.filter((photo) => photo.folder === selectedFolder);
      });

      clearSelection();
      showToast('Selected photos moved.', 'success');
      void loadFolders();
    } catch (error) {
      console.error(error);
      showToast('Failed to move selected photos. Please try again.', 'error');
    } finally {
      setIsMovingPhotos(false);
    }
  }, [
    buildIdentifierKey,
    clearSelection,
    identifiersFromPhotos,
    loadFolders,
    movePhotos,
    selectedFolder,
    selectedPhotos,
    showToast
  ]);

  const handleAnalyzeAlbum = useCallback(async () => {
    if (!selectedFolder) {
      return;
    }
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      // For dHash, the maximum allowed distance between hashes, e.g. 10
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

  const handleAnalyzeQuality = useCallback(async () => {
    if (!selectedFolder) {
      return;
    }
    setIsQualityAnalyzing(true);
    setQualityError(null);
    try {
      await startQualityAnalysis(selectedFolder, { maxImages: 5000 });
      await loadQualityMetrics(selectedFolder);
      await loadAnalysisPhotoMetadata(selectedFolder);
      showToast('Quality metrics updated.', 'success');
    } catch (error) {
      console.error(error);
      setQualityError('Failed to analyze photo quality. Please try again.');
      showToast('Failed to analyze photo quality. Please try again.', 'error');
    } finally {
      setIsQualityAnalyzing(false);
    }
  }, [selectedFolder, loadAnalysisPhotoMetadata, loadQualityMetrics, showToast]);

  const handleViewPhoto = useCallback((photo: Photo) => {
    setPreviewPhoto(photo);
    setPreviewUrl(getDownloadUrl(photo));
  }, []);

  const handleViewImageId = useCallback(
    (imageId: string) => {
      const photo = getPhotoById(imageId);
      if (!photo) return;
      setPreviewPhoto(photo);
      setPreviewUrl(getDownloadUrl(photo));
    },
    [getPhotoById]
  );

  const renderThumbnails = (
    imageIds: string[],
    bestId?: string,
    options?: { disableActions?: boolean; showSelection?: boolean }
  ) => (
    <div className="flex flex-wrap gap-3">
      {imageIds.map((imageId) => {
        const photo = getPhotoById(imageId);
        const metrics = qualityMetricsMap[imageId];
        const isBestShot = Boolean(bestId && bestId === imageId && metrics);
        const isSelected = selectedPhotoIds.has(imageId);
        if (!photo) {
          return (
            <div key={imageId} className="relative">
              <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/5 text-[10px] text-white/60">
                Preview unavailable
              </div>
              {isBestShot ? (
                <span className="absolute left-1 top-1 rounded-full bg-emerald-500/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-50 shadow">
                  Best shot
                </span>
              ) : null}
            </div>
          );
        }
        return (
          <div
            key={imageId}
            onClick={() => handleViewImageId(imageId)}
            role="button"
            tabIndex={0}
            className="relative block bg-transparent p-0 text-left focus:outline-none focus:ring-2 focus:ring-emerald-400/70 focus:ring-offset-2 focus:ring-offset-black/60"
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handleViewImageId(imageId);
              }
            }}
          >
            <img
              src={getPreviewUrl(photo)}
              alt={photo.filename}
              title={photo.filename}
              className={`h-20 w-20 rounded-xl object-cover shadow-md transition hover:scale-[1.02] ${
                isBestShot ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black/40' : ''
              } ${
                isSelected ? 'outline outline-2 outline-emerald-300/80 outline-offset-2' : ''
              }`}
            />
            {isBestShot ? (
              <span className="absolute left-1 top-1 rounded-full bg-emerald-500/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-50 shadow">
                Best shot
              </span>
            ) : null}
            {options?.showSelection !== false ? (
              <button
                type="button"
                disabled={options?.disableActions}
                onClick={(event) => {
                  event.stopPropagation();
                  toggleSelectImageId(imageId);
                }}
                className={`absolute right-1 top-1 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 text-[10px] font-semibold transition ${
                  isSelected
                    ? 'bg-emerald-500/80 text-white shadow'
                    : 'bg-black/50 text-white/70 hover:bg-black/70'
                } ${options?.disableActions ? 'cursor-not-allowed opacity-50' : ''}`}
                aria-pressed={isSelected}
                aria-label={isSelected ? 'Deselect photo' : 'Select photo'}
              >
                {isSelected ? '✓' : ''}
              </button>
            ) : null}
            {metrics ? (
              <div className="absolute inset-x-1 bottom-1 rounded-lg bg-black/60 px-1 py-0.5 text-[10px] text-white/80 backdrop-blur">
                S {metrics.sharpness !== null ? Math.round(metrics.sharpness) : '–'} · Blur{' '}
                {metrics.blurExtent !== null ? Math.round(metrics.blurExtent * 100) : '–'}% · B{' '}
                {metrics.brightness !== null ? Math.round(metrics.brightness) : '–'}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  const handleDeleteImageIds = useCallback(
    async (imageIds: string[], contextLabel: string) => {
      if (!imageIds.length) return;

      const lookup = imageIds
        .map((id) => ({ id, mapped: buildIdentifierFromImageId(id) }))
        .filter((item): item is { id: string; mapped: { key: string; identifier: PhotoIdentifier } } => Boolean(item.mapped));

      if (!lookup.length) {
        showToast('Unable to delete because photo metadata is missing.', 'error');
        return;
      }

      const confirmed = window.confirm(
        `Delete ${lookup.length.toLocaleString()} photo${lookup.length > 1 ? 's' : ''} from ${contextLabel}? This cannot be undone.`
      );

      if (!confirmed) return;

      setIsAnalysisDeleting(true);
      try {
        const response = await deletePhotosBulk(lookup.map((item) => item.mapped.identifier));
        const deletedKeys = new Set(
          response.results
            .filter((item) => item.status === 'deleted' && item.folder && item.filename)
            .map((item) => buildIdentifierKey({ folder: item.folder!, filename: item.filename! }))
        );

        if (!deletedKeys.size) {
          showToast('No photos were deleted.', 'info');
          return;
        }

        const deletedIds = new Set(lookup.filter((item) => deletedKeys.has(item.mapped.key)).map((item) => item.id));

        if (!deletedIds.size) {
          showToast('No photos were deleted.', 'info');
          return;
        }

        removeDeletedFromState(deletedIds, deletedKeys);
        showToast(
          `Deleted ${deletedIds.size.toLocaleString()} photo${deletedIds.size > 1 ? 's' : ''} from ${contextLabel}.`,
          'success'
        );
        void loadFolders();
      } catch (error) {
        console.error(error);
        showToast('Failed to delete photos. Please try again.', 'error');
      } finally {
        setIsAnalysisDeleting(false);
      }
    },
    [
      buildIdentifierFromImageId,
      buildIdentifierKey,
      loadFolders,
      removeDeletedFromState,
      showToast
    ]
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
    const totalSeriesPages = Math.max(1, Math.ceil(hashAnalysis.series.length / SERIES_PER_PAGE));
    const seriesPageClamped = Math.min(seriesPage, totalSeriesPages);
    const paginatedSeries = hashAnalysis.series.slice(
      (seriesPageClamped - 1) * SERIES_PER_PAGE,
      seriesPageClamped * SERIES_PER_PAGE
    );
    const showSeriesPagination = hasSeries && totalSeriesPages > 1;
    const handleSeriesPageChange = (page: number) => {
      setSeriesPage(Math.min(Math.max(1, page), totalSeriesPages));
    };

    const qualityLoading = isQualityAnalyzing || isFetchingQuality;
    const hasQuality = Boolean(qualityData?.items.length);
    const qualityUpdatedAt = qualityData?.updatedAt
      ? new Date(qualityData.updatedAt).toLocaleString()
      : null;

    return (
      <div className="flex flex-col gap-5">
        <div className="rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-white/70">
          {qualityError ? (
            <span className="text-red-300">{qualityError}</span>
          ) : qualityLoading ? (
            <span>Analyzing photo quality...</span>
          ) : hasQuality ? (
            <span className="flex flex-col gap-1">
              <span>
                Series are sorted by sharpness, blur, and exposure. Latest update {qualityUpdatedAt ?? 'recently'}.
              </span>
              <span className="text-white/60">
                Best shots favor high sharpness, lower blur, balanced exposure, and brightness near 140;
                faces with open eyes boost the score while closed eyes reduce it.
              </span>
            </span>
          ) : (
            <span>Run quality analysis to rank photos and highlight the best shot in each series.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] uppercase tracking-wide text-white/70">
              Selected {selectedPhotos.length.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={() => {
                const allAnalysisImageIds = [
                  ...hashAnalysis.series.flatMap((series) => series.imageIds),
                  ...hashAnalysis.singles
                ];
                selectImageIds(allAnalysisImageIds);
              }}
              disabled={!hashAnalysis.series.length && !hashAnalysis.singles.length}
              className={`rounded-full px-3 py-1 font-semibold transition ${
                !hashAnalysis.series.length && !hashAnalysis.singles.length
                  ? 'cursor-not-allowed bg-white/5 text-white/40'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              Select all analysis photos
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleDownloadSelected}
              disabled={!hasSelection || isBulkDownloading}
              className={`rounded-full px-3 py-1 font-semibold transition ${
                !hasSelection || isBulkDownloading
                  ? 'cursor-not-allowed bg-white/5 text-white/40'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {isBulkDownloading ? 'Preparing…' : 'Download selected'}
            </button>
            <button
              onClick={handleDeleteSelected}
              disabled={!hasSelection || isBulkDeleting}
              className={`rounded-full px-3 py-1 font-semibold transition ${
                !hasSelection || isBulkDeleting
                  ? 'cursor-not-allowed bg-white/5 text-white/40'
                  : 'bg-red-500/80 text-white hover:bg-red-500'
              }`}
            >
              {isBulkDeleting ? 'Deleting…' : 'Delete selected'}
            </button>
            <button
              onClick={clearSelection}
              disabled={!hasSelection}
              className={`rounded-full px-3 py-1 font-semibold transition ${
                !hasSelection
                  ? 'cursor-not-allowed bg-white/5 text-white/40'
                  : 'border border-white/10 bg-white/5 text-white hover:bg-white/10'
              }`}
            >
              Clear selection
            </button>
          </div>
        </div>
        {hasSeries ? (
          <div className="flex flex-col gap-3">
            {showSeriesPagination ? (
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wide text-white/60">
                  Showing series {(
                    (seriesPageClamped - 1) * SERIES_PER_PAGE + 1
                  ).toLocaleString()}–{Math.min(
                    seriesPageClamped * SERIES_PER_PAGE,
                    hashAnalysis.series.length
                  ).toLocaleString()} of {hashAnalysis.series.length.toLocaleString()}
                </span>
                <PaginationControls
                  currentPage={seriesPageClamped}
                  totalPages={totalSeriesPages}
                  onPageChange={handleSeriesPageChange}
                />
              </div>
            ) : null}
            {paginatedSeries.map((series, index) => {
              const { orderedIds, best } = rankImagesByQuality(series.imageIds);
              const topCandidateId = best?.id;
              const topCandidate = topCandidateId ? getPhotoById(topCandidateId) : undefined;
              const topMetrics = best?.metrics;

            const facesLabel = (() => {
              if (!topMetrics) return null;
              const facesCount = topMetrics.facesCount ?? 0;
              const closedEyes = topMetrics.closedEyesCount ?? 0;

              if (facesCount === 0) {
                return 'Faces: 0 (not penalized)';
              }

              if (closedEyes > 0) {
                return `Faces: ${facesCount}, closed eyes: ${closedEyes}`;
              }

              if (topMetrics.allEyesOpen) {
                return `Faces: ${facesCount}, all eyes open`;
              }

              return `Faces: ${facesCount}`;
            })();

            const seriesNumber = (seriesPageClamped - 1) * SERIES_PER_PAGE + index + 1;

            return (
              <div key={series.seriesId} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-white">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">Series #{seriesNumber}</span>
                    {topMetrics ? (
                      <span className="text-xs text-emerald-200">
                        Best shot: {topCandidate?.filename ?? topCandidateId} · Sharpness{' '}
                        {topMetrics.sharpness !== null ? Math.round(topMetrics.sharpness) : '–'} · Blur{' '}
                        {topMetrics.blurExtent !== null ? Math.round(topMetrics.blurExtent * 100) : '–'}% · Brightness{' '}
                        {topMetrics.brightness !== null ? Math.round(topMetrics.brightness) : '–'}
                        {facesLabel ? ` · ${facesLabel}` : ''}
                      </span>
                    ) : (
                      <span className="text-xs text-white/60">Run quality analysis to pick the best shot.</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-white/70">{series.imageIds.length} similar photos</span>
                    <button
                      type="button"
                      onClick={() => selectImageIds(series.imageIds)}
                      disabled={isAnalysisDeleting}
                      className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition ${
                        isAnalysisDeleting
                          ? 'cursor-not-allowed bg-white/10 text-white/40'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      Select series
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteImageIds(series.imageIds, `Series #${seriesNumber}`)}
                      disabled={isAnalysisDeleting}
                      className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition ${
                        isAnalysisDeleting
                          ? 'cursor-not-allowed bg-white/10 text-white/40'
                          : 'bg-red-500/80 text-white hover:bg-red-500'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete series
                    </button>
                  </div>
                </div>
                  <div className="mt-4">
                  {renderThumbnails(orderedIds, topCandidateId, {
                    disableActions: isAnalysisDeleting
                  })}
                  </div>
                </div>
              );
            })}
            {showSeriesPagination ? (
              <div className="flex justify-end">
                <PaginationControls
                  currentPage={seriesPageClamped}
                  totalPages={totalSeriesPages}
                  onPageChange={handleSeriesPageChange}
                />
              </div>
            ) : null}
          </div>
        ) : (
          <p>No similar photo series were detected for this album.</p>
        )}
        {hashAnalysis.singles.length ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium text-white">Single photos (no similar images found)</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectImageIds(hashAnalysis.singles)}
                  disabled={isAnalysisDeleting}
                  className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    isAnalysisDeleting
                      ? 'cursor-not-allowed bg-white/10 text-white/40'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  Select singles
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteImageIds(hashAnalysis.singles, 'single photos')}
                  disabled={isAnalysisDeleting}
                  className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    isAnalysisDeleting
                      ? 'cursor-not-allowed bg-white/10 text-white/40'
                      : 'bg-red-500/80 text-white hover:bg-red-500'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete all singles
                </button>
              </div>
            </div>
            <div className="mt-4">
              {renderThumbnails(hashAnalysis.singles, undefined, {
                disableActions: isAnalysisDeleting
              })}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const analyzeDisabled =
    !selectedFolder || !photos.length || isAnalyzing || isLoading || isFetchingAnalysis || isQualityAnalyzing;
  const analyzeButtonLabel = isAnalyzing ? 'Analyzing similar photos...' : 'Analyze similar photos';
  const analyzeQualityDisabled =
    !selectedFolder || !photos.length || isQualityAnalyzing || isLoading || isFetchingQuality;
  const analyzeQualityLabel = isQualityAnalyzing ? 'Analyzing quality...' : 'Analyze quality';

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
      setQualityData(null);
      setAnalysisPhotoMap({});
      setCurrentPage(1);
      setTotalPages(1);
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
              <div className="flex flex-col gap-2">
                <h2 className="font-display text-2xl text-white">Similar photo analysis</h2>
                <p className="text-sm text-white/60">Find series of similar photos inside the selected album.</p>
                <p className="text-xs text-white/60">Quality metrics highlight and sort the best shot in each series.</p>
              </div>
              <div className="flex flex-wrap gap-2">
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
                <button
                  onClick={handleAnalyzeQuality}
                  disabled={analyzeQualityDisabled}
                  className={`rounded-2xl px-5 py-2 text-sm font-semibold transition ${
                    analyzeQualityDisabled
                      ? 'cursor-not-allowed bg-white/10 text-white/40'
                      : 'border border-emerald-300/60 bg-emerald-500/20 text-emerald-50 hover:bg-emerald-500/30'
                  }`}
                >
                  {analyzeQualityLabel}
                </button>
              </div>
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
            <div className="flex flex-col gap-3 rounded-2xl border border-white/5 bg-black/30 p-4 text-sm text-white/80">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs uppercase tracking-wide text-white/70">
                  Selected {selectedPhotos.length}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleDownloadSelected}
                    disabled={!hasSelection || isBulkDownloading}
                    className={`rounded-2xl px-4 py-2 text-xs font-semibold transition ${
                      !hasSelection || isBulkDownloading
                        ? 'cursor-not-allowed bg-white/5 text-white/40'
                        : 'bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    {isBulkDownloading ? 'Preparing download…' : 'Download selected'}
                  </button>
                  <button
                    onClick={handleMoveSelected}
                    disabled={!hasSelection || isMovingPhotos}
                    className={`rounded-2xl px-4 py-2 text-xs font-semibold transition ${
                      !hasSelection || isMovingPhotos
                        ? 'cursor-not-allowed bg-white/5 text-white/40'
                        : 'bg-amber-500/20 text-amber-50 hover:bg-amber-500/30'
                    }`}
                  >
                    {isMovingPhotos ? 'Moving…' : 'Move selected'}
                  </button>
                  <button
                    onClick={handleDeleteSelected}
                    disabled={!hasSelection || isBulkDeleting}
                    className={`rounded-2xl px-4 py-2 text-xs font-semibold transition ${
                      !hasSelection || isBulkDeleting
                        ? 'cursor-not-allowed bg-white/5 text-white/40'
                        : 'bg-red-500/80 text-white hover:bg-red-500'
                    }`}
                  >
                    {isBulkDeleting ? 'Deleting…' : 'Delete selected'}
                  </button>
                  <button
                    onClick={clearSelection}
                    disabled={!hasSelection}
                    className={`rounded-2xl px-4 py-2 text-xs font-semibold transition ${
                      !hasSelection
                        ? 'cursor-not-allowed bg-white/5 text-white/40'
                        : 'border border-white/10 bg-white/5 text-white hover:bg-white/10'
                    }`}
                  >
                    Clear selection
                  </button>
                </div>
              </div>
            </div>
            {isLoading ? (
              <div className="flex min-h-[300px] items-center justify-center text-white/70">Loading photos...</div>
            ) : photos.length ? (
              <>
                {showPagination ? (
                  <div className="flex items-center justify-between gap-4">
                    <PaginationControls
                      currentPage={currentPage}
                      totalPages={totalPages}
                      onPageChange={handlePageChange}
                      disabled={isLoading}
                    />
                  </div>
                ) : null}
                <GalleryGrid
                  photos={photos}
                  onView={handleViewPhoto}
                  onDownload={handleDownloadPhoto}
                  onDelete={handleDeletePhoto}
                  deletingPhotoIds={deletingPhotoIds}
                  getPreview={(photo) => getPreviewUrl(photo)}
                  selectedIds={selectedPhotoIds}
                  onToggleSelect={toggleSelectPhoto}
                />
                {showPagination ? (
                  <div className="mt-6 flex justify-center">
                    <PaginationControls
                      currentPage={currentPage}
                      totalPages={totalPages}
                      onPageChange={handlePageChange}
                      disabled={isLoading}
                    />
                  </div>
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
        onUploaded={handleUploadComplete}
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
