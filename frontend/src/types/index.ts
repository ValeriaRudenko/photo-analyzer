export interface User {
  email: string;
}

export interface Photo {
  id: string;
  filename: string;
  folder: string;
  uploadedAt: string;
  username: string;
  downloadPath: string;
  previewPath: string;
}

export interface PhotoIdentifier {
  folder: string;
  filename: string;
}

export interface QualityMetrics {
  photoId: string;
  sharpness: number | null;
  blurExtent: number | null;
  brightness: number | null;
  overexposedRatio: number | null;
  underexposedRatio: number | null;
  facesCount?: number | null;
  closedEyesCount?: number | null;
  allEyesOpen?: boolean | null;
}

export interface AlbumQuality {
  albumId: string;
  items: QualityMetrics[];
  updatedAt?: string | null;
}

export interface Folder {
  name: string;
  photoCount: number;
}

export interface PaginatedPhotos {
  items: Photo[];
  page: number;
  total: number;
  totalPages?: number;
  nextPage?: number;
}

/**
 * A series of similar photos (dHash)
 */
export interface DhashSeries {
  seriesId: string;
  imageIds: string[];
}

/**
 * Result of album analysis based on dHash
 */
export interface DhashAnalysis {
  albumId: string;
  series: DhashSeries[];
  singles: string[];
  totalImages?: number;
  comparedPairs?: number;
  meanDistance?: number;
  maxDistance?: number;
  maxImages?: number;
  updatedAt?: string | null;
}
