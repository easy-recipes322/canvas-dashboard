import { api } from './client';
import type { ApiResponse } from '@/types';

export interface AuthUser {
  id: string;
  email: string;
  role: 'admin' | 'user';
  apiKey: string;
  createdAt?: string;
}

export interface AuthSessionPayload {
  user: AuthUser;
  token: string;
  claimed?: {
    templates: number;
    assets: number;
    folders: number;
  };
}

export const authApi = {
  status: () =>
    api.get<ApiResponse<{ hasUsers: boolean }>>('/api/auth/status', undefined, { skipAuthRedirect: true }),

  me: () =>
    api.get<ApiResponse<AuthSessionPayload>>('/api/auth/me', undefined, { skipAuthRedirect: true }),

  register: (email: string, password: string) =>
    api.post<ApiResponse<AuthSessionPayload>>('/api/auth/register', { email, password }, { skipAuthRedirect: true }),

  login: (email: string, password: string) =>
    api.post<ApiResponse<AuthSessionPayload>>('/api/auth/login', { email, password }, { skipAuthRedirect: true }),

  logout: () =>
    api.post<ApiResponse<void>>('/api/auth/logout', undefined, { skipAuthRedirect: true }),

  regenerateApiKey: () =>
    api.post<ApiResponse<{ apiKey: string }>>('/api/auth/api-key/regenerate'),
};
