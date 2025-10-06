import type { AxiosRequestConfig } from 'axios';
import { authClient, uploaderClient, getUploaderBaseUrl } from './httpClient';
import type { Folder, PaginatedPhotos, Photo, User } from '../types';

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

type CheckTokenResponse = User | { logged_in_as?: string; email?: string } | null;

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
  if (!data) {
    return null;
  }

  if ('email' in data && data.email) {
    return { email: data.email };
  }

  if ('logged_in_as' in data && data.logged_in_as) {
    return { email: data.logged_in_as };
  }

  return null;
};

const mapPhoto = (photo: RawPhoto): Photo => ({
  id: photo.hash ?? `${photo.username}-${photo.folder}-${photo.orig_filename}`,
  filename: photo.orig_filename,
  folder: photo.folder,
  uploadedAt: photo.uploaded_at,
  username: photo.username,
  downloadPath: `/download/${photo.username}/${photo.folder}/${photo.orig_filename}`,
  previewPath: `/download_preview/${photo.username}/${photo.folder}/${photo.orig_filename}`
});

export const fetchPhotos = async ({ folder, page = 1, limit = 20 }: PhotosParams): Promise<PaginatedPhotos> => {
  const config: AxiosRequestConfig = {
    params: {
      folder,
      page,
      limit
    }
  };

  const { data } = await uploaderClient.get<PhotosResponse>('/photos', config);
  const items = data.data.map(mapPhoto);
  const nextPage = data.page < data.pages ? data.page + 1 : undefined;

  return {
    items,
    page: data.page,
    total: data.total,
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

export const uploadPhoto = async (file: File, folder?: string, onUploadProgress?: (progress: number) => void) => {
  const formData = new FormData();
  formData.append('photo', file);
  if (folder) {
    formData.append('folder', folder);
  }
  await uploaderClient.post('/upload', formData, {
    onUploadProgress: (event) => {
      if (!onUploadProgress) return;
      const progress = event.total ? Math.round((event.loaded / event.total) * 100) : 0;
      onUploadProgress(progress);
    }
  });
};

export const uploadBatch = async (files: File[], folder?: string, onUploadProgress?: (progress: number, file: File) => void) => {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('files', file);
  });
  if (folder) {
    formData.append('folder', folder);
  }
  await uploaderClient.post('/upload_batch', formData, {
    onUploadProgress: (event) => {
      if (!onUploadProgress) return;
      const progress = event.total ? Math.round((event.loaded / event.total) * 100) : 0;
      files.forEach((file) => onUploadProgress(progress, file));
    }
  });
};

export const getDownloadUrl = (photo: Photo) => `${getUploaderBaseUrl()}${photo.downloadPath}`;
export const getPreviewUrl = (photo: Photo) => `${getUploaderBaseUrl()}${photo.previewPath}`;
