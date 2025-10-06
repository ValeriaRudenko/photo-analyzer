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
