import axios, { AxiosError } from 'axios';

const TOKEN_KEY = 'photo-analyzer-token';
const AUTH_BASE_URL = import.meta.env.VITE_AUTH_API_URL ?? 'http://localhost:5003';
const UPLOADER_BASE_URL = import.meta.env.VITE_UPLOADER_API_URL ?? 'http://localhost:5000';
const ANALYZER_BASE_URL = import.meta.env.VITE_ANALYZER_API_URL ?? 'http://localhost:5001';

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

const getToken = (): string | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  return localStorage.getItem(TOKEN_KEY);
};

const withInterceptors = (instance: ReturnType<typeof axios.create>) => {
  instance.interceptors.request.use((config) => {
    const token = getToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    (error: AxiosError) => {
      if (error.response?.status === 401) {
        unauthorizedHandler?.();
      }
      return Promise.reject(error);
    }
  );

  return instance;
};

export const authClient = withInterceptors(
  axios.create({
    baseURL: AUTH_BASE_URL,
    headers: {
      'Content-Type': 'application/json'
    }
  })
);

export const uploaderClient = withInterceptors(
  axios.create({
    baseURL: UPLOADER_BASE_URL
  })
);

export const analyzerClient = withInterceptors(
  axios.create({
    baseURL: ANALYZER_BASE_URL
  })
);

export const setUnauthorizedHandler = (handler: UnauthorizedHandler) => {
  unauthorizedHandler = handler;
};

export const saveToken = (token: string) => {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, token);
};

export const clearToken = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
};

export const getStoredToken = (): string | null => getToken();

export const getAuthBaseUrl = () => AUTH_BASE_URL;
export const getUploaderBaseUrl = () => UPLOADER_BASE_URL;
export const getAnalyzerBaseUrl = () => ANALYZER_BASE_URL;
