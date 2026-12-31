import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import {
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
  getDownloadURL
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-storage.js';

export const ADMIN_BOOTSTRAP_EMAILS = [
  'jefferson.feb1987@gmail.com',
  'orillaneda.james@gmail.com'
];

export const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif'
};

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

let initPromise = null;
let cached = null;

export async function getFirebase() {
  if (cached) return cached;
  if (!initPromise) {
    initPromise = (async () => {
      const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Could not load Firebase configuration.');
      }
      const cfg = await res.json();
      const app = getApps().length ? getApp() : initializeApp(cfg);
      const db = getFirestore(app, cfg.firestoreDatabaseId);
      const auth = getAuth(app);
      const storage = getStorage(app);
      const googleProvider = new GoogleAuthProvider();
      cached = { app, db, auth, storage, googleProvider, cfg };
      // Startup connectivity check (falls back cleanly when offline check triggers permission-denied)
      if (typeof window !== 'undefined') {
        testConnection(db);
      }
      return cached;
    })();
  }
  return initPromise;
}

async function testConnection(db) {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function handleFirestoreError(error, operationType, path) {
  const user = cached?.auth?.currentUser || null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo: (user?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        email: provider.email
      }))
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isListedAdminEmail(email) {
  return typeof email === 'string' && ADMIN_BOOTSTRAP_EMAILS.includes(email.toLowerCase());
}

export async function checkIsAdmin(user) {
  if (!user || !user.emailVerified) return false;
  if (isListedAdminEmail(user.email)) return true;
  const { db } = await getFirebase();
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

function cleanFileStem(name) {
  return String(name || 'photo')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'photo';
}

export async function uploadCmsImage(file, onProgress = null) {
  if (!file) throw new Error('No image file selected.');
  const ext = ALLOWED_IMAGE_TYPES[file.type];
  if (!ext) {
    throw new Error('Unsupported format. Please upload JPG, PNG, WebP, GIF, or AVIF images (SVG/HTML are blocked for security).');
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image must be between 1 byte and 5 MB.');
  }

  const { storage, auth } = await getFirebase();
  if (!auth.currentUser) {
    throw new Error('You must be signed in as an admin to upload photos.');
  }
  await auth.currentUser.getIdToken();

  const stem = cleanFileStem(file.name);
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fileName = `${unique}-${stem}.${ext}`;
  const path = `cms-media/${fileName}`;
  const fileRef = storageRef(storage, path);

  const task = uploadBytesResumable(fileRef, file, {
    contentType: file.type,
    cacheControl: 'public,max-age=31536000,immutable'
  });

  await new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => {
        if (typeof onProgress === 'function' && snap.totalBytes > 0) {
          onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => {
        const code = err?.code || '';
        if (code === 'storage/unauthorized') {
          reject(new Error('Storage permission denied. Publish storage.rules in Firebase Console → Storage → Rules and confirm your email is verified.'));
        } else if (code === 'storage/canceled') {
          reject(new Error('Upload canceled.'));
        } else {
          reject(new Error(err?.message || 'Upload failed.'));
        }
      },
      resolve
    );
  });

  const url = await getDownloadURL(task.snapshot.ref);
  if (url.length > 500) {
    throw new Error('Uploaded image URL exceeded length limit.');
  }
  const title = String(file.name || stem)
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 100) || 'Uploaded photo';

  return { url, path, title, fileName, size: file.size, contentType: file.type };
}

export {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut
};
