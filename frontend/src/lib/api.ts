import type { AxiosRequestConfig } from 'axios';
import {
  analyzerClient,
  authClient,
  getUploaderBaseUrl,
  uploaderClient
} from './httpClient';
import type {
  Folder,
  PaginatedPhotos,
  Photo,
  DhashAnalysis,
  AlbumQuality,
  QualityMetrics,
  User
} from '../types';

type LoginResponse = {
  token: string;
  user?: User;
};

type RegisterPayload = {
  email: string;
  password: string;
};

type LoginPayload = RegisterPayload;

type PhotosParams = {
  folder?: string;
  page?: number;
  limit?: number;
};

export type PhotoIdentifier = {
  folder: string;
  filename: string;
};

type BulkActionResult = {
  folder: string | null;
  filename: string | null;
  status: string;
  target_folder?: string;
};

type RawPhoto = {
  username: string;
  folder: string;
  orig_filename: string;
  saved_filename: string;
  preview_filename: string;
  hash?: string;
  uploaded_at: string;
};

type PhotosResponse = {
  page: number;
  pages: number;
  total: number;
  data: RawPhoto[];
};

type FoldersResponse = {
  total_folders: number;
  folders: Array<{ folder: string; count: number }>;
};

// === dHash analysis types (backend JSON) ===
type DhashSeriesResponse = {
  series_id: string;
  image_ids: string[];
};

type DhashAnalysisResponse = {
  album_id: string;
  series: DhashSeriesResponse[];
  singles: string[];
  total_images?: number;
  compared_pairs?: number;
  mean_distance?: number;
  max_distance?: number;
  max_images?: number;
  updated_at?: string | null;
};

type QualityMetricsResponse = {
  photo_id: string;
  sharpness: number | null;
  blur_extent: number | null;
  brightness: number | null;
  overexposed_ratio: number | null;
  underexposed_ratio: number | null;
  faces_count?: number | null;
  closed_eyes_count?: number | null;
  all_eyes_open?: boolean | null;
};

type AlbumQualityResponse = {
  album_id: string;
  items: QualityMetricsResponse[];
  updated_at?: string | null;
};

type CheckTokenResponse =
  | User
  | { logged_in_as?: string; email?: string }
  | null;

// options for starting dHash analysis
type AnalyzeAlbumOptions = {
  maxDistance?: number;
  maxImages?: number;
};

// === AUTH ===
export const register = async (payload: RegisterPayload) => {
  await authClient.post('/register', payload);
};

export const login = async (payload: LoginPayload): Promise<LoginResponse> => {
  const { data } = await authClient.post<LoginResponse>('/login', payload);
  return data;
};

export const logout = async () => {
  await authClient.post('/logout');
};

export const checkToken = async (): Promise<User | null> => {
  const { data } = await authClient.get<CheckTokenResponse>('/check_token');

  if (!data) return null;

  if ('email' in data && data.email) {
    return { email: data.email };
  }

  if ('logged_in_as' in data && data.logged_in_as) {
    return { email: data.logged_in_as };
  }

  return null;
};

// === PHOTOS ===
const mapPhoto = (photo: RawPhoto): Photo => ({
  id: photo.hash ?? `${photo.username}-${photo.folder}-${photo.orig_filename}`,
  filename: photo.orig_filename,
  folder: photo.folder,
  uploadedAt: photo.uploaded_at,
  username: photo.username,
  downloadPath: `/download/${photo.username}/${photo.folder}/${photo.orig_filename}`,
  previewPath: `/download_preview/${photo.username}/${photo.folder}/${photo.orig_filename}`
});

export const fetchPhotos = async ({
  folder,
  page = 1,
  limit = 20
}: PhotosParams): Promise<PaginatedPhotos> => {
  const config: AxiosRequestConfig = {
    params: { folder, page, limit }
  };

  const { data } = await uploaderClient.get<PhotosResponse>('/photos', config);
  const items = data.data.map(mapPhoto);
  const nextPage = data.page < data.pages ? data.page + 1 : undefined;

  return {
    items,
    page: data.page,
    total: data.total,
    totalPages: data.pages,
    nextPage
  };
};

export const fetchFolders = async (): Promise<Folder[]> => {
  const { data } = await uploaderClient.get<FoldersResponse>('/folders');

  return data.folders.map((folder) => ({
    name: folder.folder ?? 'default',
    photoCount: folder.count
  }));
};

// === dHash analysis mapping ===
const mapDhashAnalysis = (data: DhashAnalysisResponse): DhashAnalysis => ({
  albumId: data.album_id,
  series: (data.series ?? []).map((s) => ({
    seriesId: s.series_id,
    imageIds: s.image_ids
  })),
  singles: data.singles ?? [],
  totalImages: data.total_images,
  comparedPairs: data.compared_pairs,
  meanDistance: data.mean_distance,
  maxDistance: data.max_distance,
  maxImages: data.max_images,
  updatedAt: data.updated_at ?? null
});

// === dHash ANALYSIS ===
export const startDhashAnalysis = async (albumId: string, options?: AnalyzeAlbumOptions) => {
  const payload: Record<string, number | undefined> = {};

  if (typeof options?.maxDistance === 'number')
    payload.max_distance = options.maxDistance;

  if (typeof options?.maxImages === 'number')
    payload.max_images = options.maxImages;

  await analyzerClient.post(`/api/albums/${albumId}/analyze-dhash`, payload);
};

export const fetchDhashAnalysis = async (albumId: string): Promise<DhashAnalysis> => {
  const { data } = await analyzerClient.get<DhashAnalysisResponse>(
    `/api/albums/${albumId}/analysis-dhash`
  );

  return mapDhashAnalysis(data);
};

const mapQualityMetrics = (item: QualityMetricsResponse): QualityMetrics => ({
  photoId: item.photo_id,
  sharpness: item.sharpness,
  blurExtent: item.blur_extent,
  brightness: item.brightness,
  overexposedRatio: item.overexposed_ratio,
  underexposedRatio: item.underexposed_ratio,
  facesCount: item.faces_count ?? null,
  closedEyesCount: item.closed_eyes_count ?? null,
  allEyesOpen: item.all_eyes_open ?? null
});

// === QUALITY ANALYSIS ===
export const startQualityAnalysis = async (albumId: string, options?: { maxImages?: number }) => {
  const payload: Record<string, number | undefined> = {};

  if (typeof options?.maxImages === 'number') {
    payload.max_images = options.maxImages;
  }

  await analyzerClient.post(`/api/albums/${albumId}/analyze-quality`, payload);
};

export const fetchAlbumQuality = async (albumId: string): Promise<AlbumQuality> => {
  const { data } = await analyzerClient.get<AlbumQualityResponse>(`/api/albums/${albumId}/quality`);

  return {
    albumId: data.album_id,
    items: (data.items ?? []).map(mapQualityMetrics),
    updatedAt: data.updated_at ?? null
  };
};

// === PHOTOS & FOLDERS ===
export const uploadPhoto = async (
  file: File,
  folder?: string,
  onUploadProgress?: (progress: number) => void
) => {
  const formData = new FormData();
  formData.append('photo', file);
  if (folder) formData.append('folder', folder);

  await uploaderClient.post('/upload', formData, {
    onUploadProgress: (event) => {
      if (!onUploadProgress) return;
      const progress = event.total
        ? Math.round((event.loaded / event.total) * 100)
        : 0;
      onUploadProgress(progress);
    }
  });
};

export const uploadBatch = async (
  files: File[],
  folder?: string,
  onUploadProgress?: (progress: number, file: File) => void
) => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  if (folder) formData.append('folder', folder);

  await uploaderClient.post('/upload_batch', formData, {
    onUploadProgress: (event) => {
      if (!onUploadProgress) return;
      const progress = event.total
        ? Math.round((event.loaded / event.total) * 100)
        : 0;
      files.forEach((file) => onUploadProgress(progress, file));
    }
  });
};

export const deletePhoto = async (photo: Photo) => {
  const folder = encodeURIComponent(photo.folder);
  const filename = encodeURIComponent(photo.filename);
  await uploaderClient.delete(`/photos/${folder}/${filename}`);
};

export const deletePhotosBulk = async (photos: PhotoIdentifier[]) => {
  const { data } = await uploaderClient.post<{ deleted: number; results: BulkActionResult[] }>(
    '/photos/bulk-delete',
    { photos }
  );

  return data;
};

export const movePhotos = async (photos: PhotoIdentifier[], targetFolder: string) => {
  const { data } = await uploaderClient.post<{ moved: number; results: BulkActionResult[] }>(
    '/photos/move',
    { photos, target_folder: targetFolder }
  );

  return data;
};

export const downloadPhotosBulk = async (photos: PhotoIdentifier[]) => {
  const response = await uploaderClient.post<Blob>(
    '/download/bulk',
    { photos },
    { responseType: 'blob' }
  );

  return response.data;
};

export const deleteFolder = async (folder: string) => {
  await uploaderClient.delete(`/folders/${encodeURIComponent(folder)}`);
};

// === URL HELPERS ===
export const getDownloadUrl = (photo: Photo) =>
  `${getUploaderBaseUrl()}${photo.downloadPath}`;

export const getPreviewUrl = (photo: Photo) =>
  `${getUploaderBaseUrl()}${photo.previewPath}`;
