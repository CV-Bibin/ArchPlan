import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { ProjectState, StageId } from '../types/architecture';
import { getEffectiveFloorAreaSqM, getShapeAreaSqM, isExcludedVoidRoom, SQFT_PER_SQM, WALL_ALLOWANCE_FACTOR } from '../utils/cadCompiler';

export interface FirebaseConfigValues {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  collectionName: string;
}

export interface FirebaseStatus {
  configured: boolean;
  source: 'env' | 'localStorage' | 'none';
  config: FirebaseConfigValues;
}

export interface SavedProjectMeta {
  id: string;
  name: string;
  clientName: string;
  location: string;
  floorsCount: 1 | 2;
  activeFloor: 'ground' | 'first';
  stage: StageId;
  totalSqFt: number;
  roomsCount: number;
  updatedAt: string;
  source: 'firebase' | 'local';
}

interface StoredProjectRecord {
  meta: Omit<SavedProjectMeta, 'source'>;
  project: ProjectState;
}

const FB_OVERRIDE_KEY = 'archistudio_firebase_override_v8';
const LOCAL_VAULT_KEY = 'archistudio_local_saved_projects_v8';

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedSignature = '';

export function loadFirebaseStatus(): FirebaseStatus {
  let override: Partial<FirebaseConfigValues> = {};
  try {
    const raw = localStorage.getItem(FB_OVERRIDE_KEY);
    if (raw) override = JSON.parse(raw);
  } catch {
    // ignore
  }

  const envCfg: FirebaseConfigValues = {
    apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
    authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
    projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
    storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
    messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
    appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
    collectionName: (import.meta.env.VITE_FIREBASE_COLLECTION || 'archistudio_projects').trim() || 'archistudio_projects',
  };

  const hasLocal = Boolean(override.apiKey?.trim() && override.projectId?.trim());
  const hasEnv = Boolean(envCfg.apiKey && envCfg.projectId);

  const config: FirebaseConfigValues = hasLocal
    ? {
        apiKey: (override.apiKey || '').trim(),
        authDomain: (override.authDomain || '').trim() || `${(override.projectId || '').trim()}.firebaseapp.com`,
        projectId: (override.projectId || '').trim(),
        storageBucket: (override.storageBucket || '').trim(),
        messagingSenderId: (override.messagingSenderId || '').trim(),
        appId: (override.appId || '').trim(),
        collectionName: (override.collectionName || envCfg.collectionName || 'archistudio_projects').trim(),
      }
    : envCfg;

  const source: FirebaseStatus['source'] = hasLocal ? 'localStorage' : hasEnv ? 'env' : 'none';
  return {
    configured: Boolean(config.apiKey && config.projectId),
    source,
    config,
  };
}

export function saveFirebaseOverrides(cfg: Partial<FirebaseConfigValues> | null) {
  if (!cfg || (!cfg.apiKey?.trim() && !cfg.projectId?.trim())) {
    localStorage.removeItem(FB_OVERRIDE_KEY);
  } else {
    localStorage.setItem(FB_OVERRIDE_KEY, JSON.stringify(cfg));
  }
  cachedDb = null;
  cachedSignature = '';
}

function getFirestoreInstance(customConfig?: FirebaseConfigValues): { db: Firestore; collectionName: string } | null {
  const status = loadFirebaseStatus();
  const cfg = customConfig || status.config;
  if (!cfg.apiKey || !cfg.projectId) return null;

  const sig = `${cfg.apiKey}|${cfg.projectId}|${cfg.appId}`;
  if (cachedDb && cachedSignature === sig) {
    return { db: cachedDb, collectionName: cfg.collectionName || 'archistudio_projects' };
  }

  const appName = `archistudio_${cfg.projectId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const existing = getApps().find((a) => a.name === appName);
  cachedApp =
    existing ||
    initializeApp(
      {
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain || `${cfg.projectId}.firebaseapp.com`,
        projectId: cfg.projectId,
        storageBucket: cfg.storageBucket || `${cfg.projectId}.appspot.com`,
        messagingSenderId: cfg.messagingSenderId || undefined,
        appId: cfg.appId || undefined,
      },
      appName
    );
  cachedDb = getFirestore(cachedApp);
  cachedSignature = sig;
  return { db: cachedDb, collectionName: cfg.collectionName || 'archistudio_projects' };
}

/**
 * Recursively strips `undefined` values because Firestore rejects `undefined` fields in setDoc().
 */
function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return val;
}

function estimateTotalBuiltUp(project: ProjectState): number {
  const calc = (
    cadRooms: ProjectState['cad']['rooms'],
    cutouts: ProjectState['cad']['cutouts'],
    massing: ProjectState['massing'],
    rooms: ProjectState['rooms'],
    fl: 'ground' | 'first'
  ) => {
    if (cadRooms.length) {
      const eff = getEffectiveFloorAreaSqM(cadRooms, cutouts, fl);
      return Math.round(eff.netSlabSqM * SQFT_PER_SQM * WALL_ALLOWANCE_FACTOR);
    }
    if (massing.length) {
      const rmMap = new Map(rooms.map((r) => [r.id, r]));
      const m2 = massing.reduce((s, b) => {
        const rm = rmMap.get(b.roomId);
        if (b.hidden || rm?.hidden || isExcludedVoidRoom({ category: rm?.category, floor: rm?.floor ?? fl, isStairVoid: b.isStairVoid ?? rm?.isStairVoid, excludeFromArea: b.excludeFromArea ?? rm?.excludeFromArea }, fl)) return s;
        return s + getShapeAreaSqM(b);
      }, 0);
      return Math.round(m2 * SQFT_PER_SQM * WALL_ALLOWANCE_FACTOR);
    }
    return Math.round(rooms.reduce((s, r) => (isExcludedVoidRoom(r, fl) ? s : s + (r.targetSqFt || 0)), 0) * WALL_ALLOWANCE_FACTOR);
  };

  const cur = calc(project.cad.rooms, project.cad.cutouts, project.massing, project.rooms, project.activeFloor);
  const otherKey = project.activeFloor === 'ground' ? 'first' : 'ground';
  const other = project.site.floorsCount === 2 ? project.floorStore[otherKey] : undefined;
  const otherVal = other ? calc(other.cad?.rooms || [], other.cad?.cutouts, other.massing || [], other.rooms || [], otherKey) : 0;
  return cur + otherVal;
}

// Local Browser Vault Helpers (always works offline / without Firebase keys too!)
function readLocalVault(): Record<string, StoredProjectRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_VAULT_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, StoredProjectRecord>;
  } catch {
    return {};
  }
}

function writeLocalVault(map: Record<string, StoredProjectRecord>) {
  try {
    localStorage.setItem(LOCAL_VAULT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export async function saveProjectProgress(
  project: ProjectState,
  stage: StageId,
  existingId?: string | null,
  customName?: string
): Promise<{ ok: boolean; id: string; savedTo: 'firebase' | 'local'; updatedAt: string; warning?: string }> {
  const id = existingId || `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const updatedAt = new Date().toISOString();
  const displayName = (customName || project.site.projectName || 'Untitled Residence').trim();

  const meta: Omit<SavedProjectMeta, 'source'> = {
    id,
    name: displayName,
    clientName: project.site.clientName || '',
    location: project.site.location || '',
    floorsCount: project.site.floorsCount,
    activeFloor: project.activeFloor,
    stage,
    totalSqFt: estimateTotalBuiltUp(project),
    roomsCount: project.rooms.length,
    updatedAt,
  };

  const cleanRecord = stripUndefined<StoredProjectRecord>({
    meta,
    project: {
      ...project,
      site: { ...project.site, projectName: displayName },
    },
  });

  // Always save a fast local backup copy too
  const vault = readLocalVault();
  vault[id] = cleanRecord;
  writeLocalVault(vault);

  const fb = getFirestoreInstance();
  if (!fb) {
    return { ok: true, id, savedTo: 'local', updatedAt };
  }

  try {
    const ref = doc(fb.db, fb.collectionName, id);
    await setDoc(ref, {
      ...cleanRecord.meta,
      payloadJson: JSON.stringify(cleanRecord.project),
    });
    return { ok: true, id, savedTo: 'firebase', updatedAt };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: true,
      id,
      savedTo: 'local',
      updatedAt,
      warning: `Saved locally; Firebase Cloud sync failed (${msg}). Check Firestore rules & .env credentials.`,
    };
  }
}

export async function listSavedProjects(): Promise<{
  items: SavedProjectMeta[];
  firebaseConnected: boolean;
  error?: string;
}> {
  const localVault = readLocalVault();
  const localItems: SavedProjectMeta[] = Object.values(localVault).map((rec) => ({
    ...rec.meta,
    source: 'local',
  }));

  const fb = getFirestoreInstance();
  if (!fb) {
    return {
      items: localItems.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      firebaseConnected: false,
    };
  }

  try {
    const q = query(collection(fb.db, fb.collectionName), orderBy('updatedAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    const cloudItems: SavedProjectMeta[] = [];
    const cloudIds = new Set<string>();

    snap.forEach((docSnap) => {
      const d = docSnap.data();
      cloudIds.add(docSnap.id);
      cloudItems.push({
        id: docSnap.id,
        name: String(d.name || 'Untitled Project'),
        clientName: String(d.clientName || ''),
        location: String(d.location || ''),
        floorsCount: d.floorsCount === 2 ? 2 : 1,
        activeFloor: d.activeFloor === 'first' ? 'first' : 'ground',
        stage: (Number(d.stage) >= 1 && Number(d.stage) <= 5 ? Number(d.stage) : 1) as StageId,
        totalSqFt: Number(d.totalSqFt) || 0,
        roomsCount: Number(d.roomsCount) || 0,
        updatedAt: String(d.updatedAt || new Date().toISOString()),
        source: 'firebase',
      });
    });

    // Include any local-only drafts that haven't been synced to cloud yet
    const merged = [
      ...cloudItems,
      ...localItems.filter((li) => !cloudIds.has(li.id)),
    ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return { items: merged, firebaseConnected: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      items: localItems.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      firebaseConnected: false,
      error: `Could not list Firebase projects (${msg}). Showing local saved projects.`,
    };
  }
}

export async function openSavedProject(
  id: string,
  source: 'firebase' | 'local'
): Promise<{ project: ProjectState; stage: StageId; name: string } | null> {
  if (source === 'firebase') {
    const fb = getFirestoreInstance();
    if (fb) {
      const snap = await getDoc(doc(fb.db, fb.collectionName, id));
      if (snap.exists()) {
        const d = snap.data();
        const parsed = typeof d.payloadJson === 'string' ? (JSON.parse(d.payloadJson) as ProjectState) : (d.project as ProjectState);
        if (parsed?.site) {
          return {
            project: parsed,
            stage: (Number(d.stage) >= 1 && Number(d.stage) <= 5 ? Number(d.stage) : 1) as StageId,
            name: String(d.name || parsed.site.projectName || 'Project'),
          };
        }
      }
    }
  }

  const vault = readLocalVault();
  const rec = vault[id];
  if (!rec) return null;
  return {
    project: rec.project,
    stage: rec.meta.stage || 1,
    name: rec.meta.name,
  };
}

export async function deleteSavedProject(id: string, source: 'firebase' | 'local'): Promise<{ ok: boolean; error?: string }> {
  const vault = readLocalVault();
  if (vault[id]) {
    delete vault[id];
    writeLocalVault(vault);
  }

  if (source === 'firebase') {
    const fb = getFirestoreInstance();
    if (fb) {
      try {
        await deleteDoc(doc(fb.db, fb.collectionName, id));
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }
  return { ok: true };
}

export async function testFirebaseConnection(cfg: FirebaseConfigValues): Promise<{ ok: boolean; message: string }> {
  if (!cfg.apiKey.trim() || !cfg.projectId.trim()) {
    return { ok: false, message: 'Enter at least VITE_FIREBASE_API_KEY and VITE_FIREBASE_PROJECT_ID.' };
  }
  try {
    const inst = getFirestoreInstance(cfg);
    if (!inst) return { ok: false, message: 'Firebase could not initialize with the provided config.' };
    const q = query(collection(inst.db, inst.collectionName), limit(1));
    const snap = await getDocs(q);
    return {
      ok: true,
      message: `Connected to Firestore project "${cfg.projectId}" (collection "${inst.collectionName}", ${snap.size ? 'accessible & readable' : 'ready for first save'})!`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      return {
        ok: false,
        message: `Firestore connected, but Security Rules blocked read ("${msg}"). Allow read/write on /${cfg.collectionName}/{docId} in Firebase Console -> Firestore -> Rules.`,
      };
    }
    return { ok: false, message: `Firebase connection failed: ${msg}` };
  }
}
