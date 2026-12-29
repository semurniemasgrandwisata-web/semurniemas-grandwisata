import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
];

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function initGoogleAuth(
  onAuthState: (user: User | null, token: string | null, authReady: boolean) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onAuthState(user, cachedAccessToken, true);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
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
    return new Error(
      `Domain "${host}" belum diizinkan di Firebase Auth. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains, atau gunakan versi web di Chrome/Edge.`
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
    cachedAccessToken = credential?.accessToken ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    throw formatGoogleAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export function clearCachedAccessToken(): void {
  cachedAccessToken = null;
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function signOutGoogle(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}
