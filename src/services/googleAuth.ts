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

const selectAccountProvider = createWorkspaceProvider({ selectAccount: true });

// Strictly in-memory OAuth access token cache bound to the signed-in email
const TOKEN_TTL_MS = 55 * 60 * 1000;
let cachedAccessToken: string | null = null;
let cachedTokenEmail: string | null = null;
let cachedTokenExpiresAt = 0;
let isSigningIn = false;

export function getValidCachedAccessToken(expectedEmail?: string | null): string | null {
  if (!cachedAccessToken) return null;
  if (cachedTokenExpiresAt > 0 && Date.now() >= cachedTokenExpiresAt) {
    clearCachedAccessToken();
    return null;
  }
  if (
    expectedEmail &&
    cachedTokenEmail &&
    expectedEmail.trim().toLowerCase() !== cachedTokenEmail.trim().toLowerCase()
  ) {
    return null;
  }
  return cachedAccessToken;
}

function setCachedAccessToken(token: string | null, email?: string | null): void {
  cachedAccessToken = token;
  cachedTokenEmail = token && email ? email.trim().toLowerCase() : null;
  cachedTokenExpiresAt = token ? Date.now() + TOKEN_TTL_MS : 0;
}

export function initGoogleAuth(
  onAuthState: (user: User | null, token: string | null, authReady: boolean) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      const token = getValidCachedAccessToken(user.email);
      onAuthState(user, token, true);
    } else if (!isSigningIn) {
      clearCachedAccessToken();
      onAuthState(null, null, true);
    }
  });
}

function formatGoogleAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const host =
    typeof window !== 'undefined' ? window.location.hostname || window.location.protocol : '';

  if (code === 'auth/unauthorized-domain') {
    const hostLabel = host || 'localhost';
    return new Error(
      `Domain "${hostLabel}" ditolak oleh Firebase Auth. Jika baru saja ditambahkan, tekan Ctrl+R atau tutup lalu buka ulang aplikasi. Jika belum, tambahkan "${hostLabel}" di Firebase Console → Authentication → Settings → Authorized domains.`
    );
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return new Error(
      'Email ini sudah terdaftar dengan metode masuk berbeda. Silakan pilih akun Gmail tersebut kembali.'
    );
  }
  if (code === 'auth/user-disabled') {
    return new Error('Akun Google ini sedang dinonaktifkan pada sistem autentikasi.');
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

/**
 * Signs in with Google and always displays the account chooser so any Gmail can log in.
 */
export async function signInWithGoogle(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, selectAccountProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    setCachedAccessToken(token, result.user.email);
    return { user: result.user, accessToken: token };
  } catch (err) {
    throw formatGoogleAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

/**
 * Switches cleanly to a different Gmail account without requiring a manual sign-out first.
 */
export async function switchGoogleAccount(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  clearCachedAccessToken();
  return signInWithGoogle();
}

/**
 * Returns a valid in-memory Sheets/Drive access token for the current account,
 * or refreshes it. If the user selects a different Gmail account in the popup,
 * switches cleanly instead of failing with auth/user-mismatch.
 */
export async function ensureGoogleSheetsAccessToken(loginHint?: string | null): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const existingUser = auth.currentUser;
  const cached = getValidCachedAccessToken(existingUser?.email);
  if (existingUser && cached) {
    return { user: existingUser, accessToken: cached };
  }

  isSigningIn = true;
  try {
    const hint = loginHint ?? existingUser?.email ?? null;
    const hintProvider = createWorkspaceProvider({
      selectAccount: true,
      loginHint: hint,
    });
    const result = existingUser
      ? await reauthenticateWithPopup(existingUser, hintProvider)
      : await signInWithPopup(auth, hintProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    setCachedAccessToken(token, result.user.email);
    return { user: result.user, accessToken: token };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/user-mismatch' || code === 'auth/requires-recent-login') {
      try {
        const result = await signInWithPopup(auth, selectAccountProvider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const token = credential?.accessToken ?? null;
        setCachedAccessToken(token, result.user.email);
        return { user: result.user, accessToken: token };
      } catch (switchErr) {
        throw formatGoogleAuthError(switchErr);
      }
    }
    throw formatGoogleAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export function clearCachedAccessToken(): void {
  setCachedAccessToken(null, null);
}

export async function signOutGoogle(): Promise<void> {
  clearCachedAccessToken();
  await signOut(auth);
}
