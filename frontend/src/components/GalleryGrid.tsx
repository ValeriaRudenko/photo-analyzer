import PhotoCard from './PhotoCard';
import type { Photo } from '../types';

interface GalleryGridProps {
  photos: Photo[];
  onView: (photo: Photo) => void;
  onDownload: (photo: Photo) => void;
  getPreview: (photo: Photo) => string;
  onDelete: (photo: Photo) => void;
  deletingPhotoIds?: Record<string, boolean>;
  selectedIds: Set<string>;
  onToggleSelect: (photo: Photo) => void;
}

const GalleryGrid = ({
  photos,
  onView,
  onDownload,
  getPreview,
  onDelete,
  deletingPhotoIds = {},
  selectedIds,
  onToggleSelect
}: GalleryGridProps) => (
  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
    {photos.map((photo) => (
      <PhotoCard
        key={photo.id}
        photo={photo}
        onView={onView}
        onDownload={onDownload}
        onDelete={onDelete}
        isDeleting={Boolean(deletingPhotoIds[photo.id])}
        previewUrl={getPreview(photo)}
        selected={selectedIds.has(photo.id)}
        onToggleSelect={onToggleSelect}
      />
    ))}
  </div>
);

export default GalleryGrid;
