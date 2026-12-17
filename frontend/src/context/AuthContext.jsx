import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  firebaseAuth,
  isFirebaseConfigured,
  missingFirebaseKeys,
} from '@/firebase/firebase';

export const AuthContext = createContext(null);

function mapFirebaseError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your administrator.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please verify your credentials.';
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Check your internet connection.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication settings.';
    default:
      return error?.message || 'Authentication request failed. Please try again.';
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(isFirebaseConfigured);

  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      setUser(null);
      setAuthLoading(false);
      return undefined;
    }

    const unsubscribe = onAuthStateChanged(firebaseAuth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const ensureConfigured = useCallback(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      const error = new Error(
        `Firebase is not configured. Missing environment variables: ${missingFirebaseKeys.join(', ')}`
      );
      error.code = 'firebase/not-configured';
      throw error;
    }
  }, []);

  const login = useCallback(
    async ({ email, password, rememberSession = true }) => {
      ensureConfigured();
      try {
        await setPersistence(
          firebaseAuth,
          rememberSession ? browserLocalPersistence : browserSessionPersistence
        );
        const credential = await signInWithEmailAndPassword(
          firebaseAuth,
          email.trim(),
          password
        );
        return credential.user;
      } catch (error) {
        throw new Error(mapFirebaseError(error));
      }
    },
    [ensureConfigured]
  );

  const register = useCallback(
    async ({ fullName, email, password }) => {
      ensureConfigured();
      try {
        const credential = await createUserWithEmailAndPassword(
          firebaseAuth,
          email.trim(),
          password
        );
        if (fullName?.trim()) {
          await updateProfile(credential.user, {
            displayName: fullName.trim(),
          });
          await credential.user.reload();
          setUser({ ...firebaseAuth.currentUser });
        }
        return firebaseAuth.currentUser || credential.user;
      } catch (error) {
        throw new Error(mapFirebaseError(error));
      }
    },
    [ensureConfigured]
  );

  const logout = useCallback(async () => {
    ensureConfigured();
    try {
      await signOut(firebaseAuth);
      setUser(null);
    } catch (error) {
      throw new Error(mapFirebaseError(error));
    }
  }, [ensureConfigured]);

  const resetPassword = useCallback(
    async (email) => {
      ensureConfigured();
      try {
        await sendPasswordResetEmail(firebaseAuth, email.trim());
      } catch (error) {
        throw new Error(mapFirebaseError(error));
      }
    },
    [ensureConfigured]
  );

  const value = useMemo(
    () => ({
      user,
      authLoading,
      isAuthenticated: Boolean(user),
      isFirebaseConfigured,
      missingFirebaseKeys,
      login,
      register,
      logout,
      resetPassword,
    }),
    [user, authLoading, login, register, logout, resetPassword]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
