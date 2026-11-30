/**
 * services/auth.ts
 * Replaces the localStorage-based auth service.
 * All calls go to /api/auth/* and /api/users/*.
 */

import { api, setToken, clearToken, getToken } from '../api';
import { User, UserRole } from '../types';
import { initCacheKey, clearCacheKey, clearAllCache } from '../secureCache';
import { setSignature } from '../storage';

// Shape returned by the backend login/register endpoints
interface AuthResponse {
  token: string;
  user: BackendUser;
}

// Backend user shape (snake_case → camelCase mapping happens here)
interface BackendUser {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
  assigned_classes?: unknown[];
  signature_url?: string;
  created_at: string;
}

function mapUser(u: BackendUser): User {
  // Keep the local signature cache (used synchronously by the PDF generator)
  // in sync with whatever the backend has on file for this user, so a
  // signature saved from another device still shows up here.
  if (u.signature_url) {
    setSignature(u.id, u.signature_url);
  }
  return {
    $id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    phone: u.phone || '',
    assignedClasses: JSON.stringify(u.assigned_classes || []),
    signatureUrl: u.signature_url || '',
    createdAt: u.created_at,
  };
}

export const authService = {
  async login(email: string, password: string): Promise<User> {
    const data = await api.post<AuthResponse>('/auth/login', { email, password }, { skipAuth: true });
    setToken(data.token);
    await initCacheKey(data.token);
    // Persist user for getCurrentUser
    localStorage.setItem('rgs_current_user', JSON.stringify(mapUser(data.user)));
    return mapUser(data.user);
  },

  async register(
    email: string,
    password: string,
    name: string,
    role: UserRole,
    authCode: string,
    phone?: string,
    extras?: {
      schoolName?: string;
      schoolLogo?: string;
      schoolAddress?: string;
      schoolMotto?: string;
      signatureDataUrl?: string;
      // Admin/School Owner/School Proprietor only:
      plan?: string;
      paymentReference?: string;
      studentCount?: number;
    }
  ): Promise<User> {
    const body = {
      name,
      email,
      password,
      role,
      authCode,
      phone,
      schoolName: extras?.schoolName,
      schoolLogo: extras?.schoolLogo,
      schoolAddress: extras?.schoolAddress,
      schoolMotto: extras?.schoolMotto,
      signatureDataUrl: extras?.signatureDataUrl,
      plan: extras?.plan,
      paymentReference: extras?.paymentReference,
      studentCount: extras?.studentCount,
    };

    const data = await api.post<AuthResponse>('/auth/register', body, { skipAuth: true });
    setToken(data.token);
    await initCacheKey(data.token);
    localStorage.setItem('rgs_current_user', JSON.stringify(mapUser(data.user)));
    return mapUser(data.user);
  },

  // ── Admin/School Owner/School Proprietor: email verification during signup ──

  async requestAdminSignupCode(email: string): Promise<{ message: string; devMode?: boolean; cooldownSeconds: number }> {
    return api.post('/admin-signup/request-code', { email }, { skipAuth: true });
  },

  async verifyAdminSignupCode(email: string, code: string): Promise<{ verified: boolean }> {
    return api.post('/admin-signup/verify-code', { email, code }, { skipAuth: true });
  },

  // ── Forgot password: emailed 6-digit code, then set a new password ─────────

  async requestPasswordResetCode(email: string): Promise<{ message: string; devMode?: boolean; cooldownSeconds: number }> {
    return api.post('/password-reset/request-code', { email }, { skipAuth: true });
  },

  async resetPassword(email: string, code: string, newPassword: string): Promise<{ message: string }> {
    return api.post('/password-reset/reset', { email, code, newPassword }, { skipAuth: true });
  },

  async getCurrentUser(): Promise<User | null> {
    if (typeof window === 'undefined') return null;
    const token = getToken();
    if (!token) return null;
    await initCacheKey(token);
    try {
      const data = await api.get<{ user: BackendUser }>('/auth/me');
      const user = mapUser(data.user);
      localStorage.setItem('rgs_current_user', JSON.stringify(user));
      return user;
    } catch {
      clearToken();
      return null;
    }
  },

  async logout(): Promise<void> {
    clearToken();
    localStorage.removeItem('rgs_current_user');
    clearCacheKey();
    await clearAllCache();
  },

  // ── Admin: auth codes ──────────────────────────────────────────────────────

  async generateAuthCode(role: UserRole, _createdBy: string): Promise<unknown> {
    return api.post('/auth-codes', { role });
  },

  async getAuthCodes(): Promise<unknown[]> {
    const rows = await api.get<unknown[]>('/auth-codes');
    // Normalise to the shape the UI expects ($id, useCount, expiresAt, createdAt)
    return (rows as any[]).map((c) => ({
      $id: c.id,
      code: c.code,
      role: c.role,
      useCount: c.use_count ?? 0,
      usedBy: c.used_by,
      lastUsedAt: c.last_used_at,
      expiresAt: c.expires_at,
      createdAt: c.created_at,
      createdBy: c.created_by,
    }));
  },

  async deleteAuthCode(id: string): Promise<void> {
    await api.del(`/auth-codes/${id}`);
  },

  // ── Admin: user management ─────────────────────────────────────────────────

  async getAllUsers(): Promise<User[]> {
    const rows = await api.get<BackendUser[]>('/users');
    return (rows as any[]).map(mapUser);
  },

  /**
   * Parents/guardians who registered under the caller's own school — i.e. with
   * a parent registration code issued by the same admin. Available to admins
   * AND teachers (unlike getAllUsers, which is admin-only and therefore always
   * came back empty for a teacher, leaving the "Parent/Guardian" dropdown blank).
   */
  async getSchoolParents(): Promise<User[]> {
    const rows = await api.get<BackendUser[]>('/users/parents');
    return (rows as any[]).map(mapUser);
  },

  async deleteUser(userId: string): Promise<void> {
    await api.del(`/users/${userId}`);
  },

  async updateUser(userId: string, data: Partial<User> & { signatureDataUrl?: string }): Promise<User> {
    const body: Record<string, unknown> = {};
    if (data.name) body.name = data.name;
    if (data.phone !== undefined) body.phone = data.phone;
    if (data.signatureDataUrl) body.signatureDataUrl = data.signatureDataUrl;
    const res = await api.patch<BackendUser>(`/users/${userId}`, body);
    return mapUser(res);
  },
};