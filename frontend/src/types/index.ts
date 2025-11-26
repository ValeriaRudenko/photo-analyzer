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

export interface Folder {
  name: string;
  photoCount: number;
}

export interface PaginatedPhotos {
  items: Photo[];
  page: number;
  total: number;
  nextPage?: number;
}

/**
 * Серія схожих фото (dHash)
 */
export interface DhashSeries {
  seriesId: string;
  imageIds: string[];
}

/**
 * Результат аналізу альбому на основі dHash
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
