import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
});

// In-memory only access token cache (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initGoogleAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export function formatGoogleWorkspaceError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const combined = `${code} ${raw}`.toLowerCase();

  if (combined.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized for Google Sign-In yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
  }

  if (combined.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }

  if (combined.includes('auth/popup-closed-by-user') || combined.includes('cancelled-popup-request')) {
    return 'Google Sign-In was closed before finishing. Click the button again to sign in.';
  }

  if (
    combined.includes('access_denied') ||
    combined.includes('org_internal') ||
    combined.includes('disallowed_useragent')
  ) {
    return 'Google blocked this email because the Google Cloud OAuth Consent Screen is still in Testing mode. Ask the app owner to set OAuth Consent Screen → Publishing status to "In production" (or add your email under Test users) in Google Cloud Console.';
  }

  if (
    combined.includes('403') ||
    combined.includes('caller does not have permission') ||
    combined.includes('insufficient') ||
    combined.includes('forbidden')
  ) {
    return 'Google returned Permission Denied (403). If opening a shared sheet, ask the sheet owner to Share it with your Google email as Editor. If creating a new sheet with another email, ensure the Google Cloud OAuth Consent Screen is published to Production (not Testing) and Google Sheets/Drive APIs are enabled.';
  }

  return raw || 'Google Sign-In failed. Check popup permissions and try again.';
}

export const signInWithGoogleWorkspace = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google access token was not returned. Please grant Google Sheets and Drive permissions when prompted.'
      );
    }
    cachedAccessToken = credential.accessToken;
    return {
      user: result.user,
      accessToken: cachedAccessToken,
    };
  } catch (err) {
    throw new Error(formatGoogleWorkspaceError(err));
  } finally {
    isSigningIn = false;
  }
};

export const getWorkspaceAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const signOutGoogleWorkspace = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};
