import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Eksplisit menggunakan Database ID yang diminta (bukan database default)
export const FIRESTORE_DATABASE_ID =
  'ai-studio-inventarisproinv-cf5fc78d-c200-490d-ad59-8f3f4551f51a';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  code?: string;
  databaseId: string;
  operationType: OperationType;
  path: string | null;
  timestamp: string;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

type FirestoreErrorListener = (errInfo: FirestoreErrorInfo | null) => void;
const errorListeners = new Set<FirestoreErrorListener>();
let latestFirestoreError: FirestoreErrorInfo | null = null;

export function subscribeFirestoreErrors(listener: FirestoreErrorListener): () => void {
  errorListeners.add(listener);
  if (latestFirestoreError) {
    listener(latestFirestoreError);
  }
  return () => {
    errorListeners.delete(listener);
  };
}

export function clearFirestoreError(): void {
  latestFirestoreError = null;
  for (const listener of errorListeners) {
    listener(null);
  }
}

export function formatRawFirestoreError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: string }).code;
    return code ? `[${code}] ${error.message}` : `${error.name}: ${error.message}`;
  }
  return String(error);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawMessage = formatRawFirestoreError(error);
  const code = (error as { code?: string })?.code;
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    code,
    databaseId: FIRESTORE_DATABASE_ID,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
    timestamp: new Date().toISOString(),
  };

  latestFirestoreError = errInfo;
  for (const listener of errorListeners) {
    listener(errInfo);
  }

  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(
    `Firestore Error (${operationType.toUpperCase()} ${path || ''}): ${rawMessage}`
  );
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'app_settings', 'companyName'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      handleFirestoreError(error, OperationType.GET, 'app_settings/companyName');
    }
  }
}

export type CollectionName =
  | 'users'
  | 'categories'
  | 'items'
  | 'stock_transactions'
  | 'purchases'
  | 'purchase_items'
  | 'asset_categories'
  | 'asset_locations'
  | 'assets'
  | 'asset_histories'
  | 'activity_logs'
  | 'app_settings';

export async function fsListAll<T extends { id: number }>(
  collectionName: CollectionName
): Promise<T[]> {
  try {
    const q = query(collection(db, collectionName), where('id', '>', 0));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function fsGetDoc<T>(
  collectionName: CollectionName,
  docId: string
): Promise<T | null> {
  const path = `${collectionName}/${docId}`;
  try {
    const snap = await getDoc(doc(db, collectionName, docId));
    if (!snap.exists()) return null;
    return snap.data() as T;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fsCreateDoc<T extends object>(
  collectionName: CollectionName,
  docId: string,
  payload: T
): Promise<void> {
  const path = `${collectionName}/${docId}`;
  try {
    await setDoc(doc(db, collectionName, docId), payload as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsUpdateDoc(
  collectionName: CollectionName,
  docId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const path = `${collectionName}/${docId}`;
  try {
    await updateDoc(doc(db, collectionName, docId), fields);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsDeleteDoc(
  collectionName: CollectionName,
  docId: string
): Promise<void> {
  const path = `${collectionName}/${docId}`;
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
