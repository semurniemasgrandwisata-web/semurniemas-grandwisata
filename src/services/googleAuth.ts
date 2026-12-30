import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
];

function createWorkspaceProvider(options?: {
  selectAccount?: boolean;
  loginHint?: string | null;
}): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    p.addScope(scope);
  }
  const params: Record<string, string> = {};
  if (options?.selectAccount) {
    params.prompt = 'select_account';
  }
  if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  if (Object.keys(params).length > 0) {
    p.setCustomParameters(params);
  }
  return p;
}

const provider = createWorkspaceProvider({ selectAccount: true });

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
const TOKEN_TTL_MS = 55 * 60 * 1000;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let isSigningIn = false;

export function getValidCachedAccessToken(): string | null {
  if (!cachedAccessToken) return null;
  if (cachedTokenExpiresAt > 0 && Date.now() >= cachedTokenExpiresAt) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    return null;
  }
  return cachedAccessToken;
}

function setCachedAccessToken(token: string | null): void {
  cachedAccessToken = token;
  cachedTokenExpiresAt = token ? Date.now() + TOKEN_TTL_MS : 0;
}

export function initGoogleAuth(
  onAuthState: (user: User | null, token: string | null, authReady: boolean) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onAuthState(user, getValidCachedAccessToken(), true);
    } else if (!isSigningIn) {
      setCachedAccessToken(null);
      onAuthState(null, null, true);
    }
  });
}

function formatGoogleAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname || window.location.protocol : '';

  if (code === 'auth/unauthorized-domain') {
    const hostLabel = host || 'localhost';
    return new Error(
      `Domain "${hostLabel}" ditolak oleh Firebase Auth. Jika baru saja ditambahkan, tekan Ctrl+R atau tutup lalu buka ulang aplikasi. Jika belum, tambahkan "${hostLabel}" di Firebase Console → Authentication → Settings → Authorized domains.`
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Jendela login Google diblokir. Izinkan popup untuk aplikasi ini lalu coba masuk ulang.'
    );
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error(
      'Jendela login Google tertutup sebelum proses selesai. Silakan coba masuk kembali.'
    );
  }
  if (code === 'auth/cancelled-popup-request') {
    return new Error(
      'Ada jendela login Google lain yang masih terbuka. Tutup jendela tersebut lalu coba lagi.'
    );
  }
  if (code === 'auth/network-request-failed') {
    return new Error(
      'Koneksi internet terputus atau diblokir firewall. Periksa jaringan lalu coba lagi.'
    );
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return new Error(
      'Login Google tidak didukung pada mode file lokal (file://). Gunakan installer .exe versi terbaru atau buka lewat Chrome/Edge.'
    );
  }
  if (code === 'auth/web-storage-unsupported') {
    return new Error(
      'Penyimpanan browser (cookies/localStorage) diblokir. Aktifkan cookies dan penyimpanan situs lalu coba lagi.'
    );
  }
  if (code === 'auth/internal-error') {
    return new Error(
      'Terjadi kendala internal saat membuka login Google. Pastikan koneksi internet stabil dan coba ulang, atau gunakan Chrome/Edge.'
    );
  }
  const fallback = err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
  return new Error(code ? `${fallback} (${code})` : fallback);
}

export async function signInWithGoogle(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    setCachedAccessToken(token);
    return { user: result.user, accessToken: token };
  } catch (err) {
    throw formatGoogleAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

/**
 * Returns a valid in-memory Sheets/Drive access token immediately if still fresh,
 * or refreshes it using the signed-in user's login_hint without forcing account selection.
 */
export async function ensureGoogleSheetsAccessToken(loginHint?: string | null): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const existingUser = auth.currentUser;
  const cached = getValidCachedAccessToken();
  if (existingUser && cached) {
    return { user: existingUser, accessToken: cached };
  }

  isSigningIn = true;
  try {
    const hint = loginHint ?? existingUser?.email ?? null;
    const hintProvider = createWorkspaceProvider({
      selectAccount: !existingUser && !hint,
      loginHint: hint,
    });
    const result = existingUser
      ? await reauthenticateWithPopup(existingUser, hintProvider)
      : await signInWithPopup(auth, hintProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    setCachedAccessToken(token);
    return { user: result.user, accessToken: token };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/user-mismatch' || code === 'auth/requires-recent-login') {
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      setCachedAccessToken(token);
      return { user: result.user, accessToken: token };
    }
    throw formatGoogleAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export function clearCachedAccessToken(): void {
  setCachedAccessToken(null);
}

export async function signOutGoogle(): Promise<void> {
  setCachedAccessToken(null);
  await signOut(auth);
}
