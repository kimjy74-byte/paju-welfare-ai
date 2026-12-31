import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  Firestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import { WelfareDocument } from '../types/welfare';
import { INITIAL_WELFARE_DOCUMENTS } from '../data/initialWelfareData';

const COLLECTION_NAME = 'welfare_knowledge';
const LOCAL_STORAGE_KEY = 'paju_welfare_knowledge_v2';
const LEGACY_LOCAL_STORAGE_KEY = 'paju_welfare_knowledge_v1';
const LOCAL_CHANGE_EVENT = 'paju-welfare-local-update';

export type StorageBackendMode = 'firebase' | 'demo-local';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

let firebaseApp: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;

function getDb(): Firestore | null {
  if (!isFirebaseConfigured) return null;
  if (!firestoreDb) {
    try {
      firebaseApp = initializeApp(firebaseConfig);
      firestoreDb = getFirestore(firebaseApp);
    } catch (err) {
      console.error('[파주 복지비서] Firebase 초기화 실패, 로컬 데모 모드로 폴백합니다:', err);
      return null;
    }
  }
  return firestoreDb;
}

// ---------- LocalStorage Demo Mode Helpers ----------
function readLocalDocuments(): WelfareDocument[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      // 구버전(v1)에서 관리자가 직접 추가한 비시드 문서만 보존하고, 2026 공식 31개 병원 포함 최신 시드로 초기화
      const merged = [...INITIAL_WELFARE_DOCUMENTS];
      try {
        const legacyRaw = localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
        if (legacyRaw) {
          const legacyParsed = JSON.parse(legacyRaw);
          if (Array.isArray(legacyParsed)) {
            const seedIds = new Set(INITIAL_WELFARE_DOCUMENTS.map((d) => d.id));
            const oldSamples = new Set([
              'hospital-ilsan-nhis',
              'hospital-ilsan-paik',
              'hospital-dongguk-ilsan',
              'hospital-paju-medical',
              'hospital-kangbuk-samsung',
            ]);
            for (const doc of legacyParsed as WelfareDocument[]) {
              if (
                doc?.id &&
                !seedIds.has(doc.id) &&
                !oldSamples.has(doc.id) &&
                !doc.id.startsWith('hospital-2026-')
              ) {
                merged.push(doc);
              }
            }
          }
        }
      } catch {
        // ignore legacy parse error
      }
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
      return merged;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(INITIAL_WELFARE_DOCUMENTS));
      return [...INITIAL_WELFARE_DOCUMENTS];
    }
    // 기본 시드 문서(장례·통근버스·건강검진 11개 병원)가 구버전이면 최신 공식 데이터로 자동 동기화
    const updatedFuneralSeed = INITIAL_WELFARE_DOCUMENTS.find((d) => d.id === 'funeral-paju-main');
    const updatedShuttleSeed = INITIAL_WELFARE_DOCUMENTS.find((d) => d.id === 'shuttle-paju-2026');
    const updatedInsuranceSeed = INITIAL_WELFARE_DOCUMENTS.find((d) => d.id === 'insurance-paju-2026');
    const newHospitalSeeds = INITIAL_WELFARE_DOCUMENTS.filter((d) => d.id.startsWith('hospital-2026-'));
    const OLD_SAMPLE_HOSPITAL_IDS = new Set([
      'hospital-ilsan-nhis',
      'hospital-ilsan-paik',
      'hospital-dongguk-ilsan',
      'hospital-paju-medical',
      'hospital-kangbuk-samsung',
    ]);

    let migrated = false;
    let next = parsed.map((d: WelfareDocument) => {
      if (
        updatedFuneralSeed &&
        d.id === 'funeral-paju-main' &&
        !d.summaryMarkdown.includes('당직실(031-940-4222)')
      ) {
        migrated = true;
        return updatedFuneralSeed;
      }
      if (
        updatedShuttleSeed &&
        d.id === 'shuttle-paju-2026' &&
        (d.shuttleData?.routes?.length ?? 0) < 10
      ) {
        migrated = true;
        return updatedShuttleSeed;
      }
      return d;
    });

    // 구버전 5개 샘플 병원 또는 구버전 2026 병원 목록이 남아있으면 최신 31개 공식 협약병원으로 중복 없이 자동 동기화
    const newHospitalIds = new Set(newHospitalSeeds.map((nh) => nh.id));
    const currentSeedHospitals = next.filter((d: WelfareDocument) => d.id.startsWith('hospital-2026-'));
    const hasOldSampleHospitals = next.some((d: WelfareDocument) => OLD_SAMPLE_HOSPITAL_IDS.has(d.id));
    const needsHospitalSync =
      hasOldSampleHospitals ||
      currentSeedHospitals.length !== newHospitalSeeds.length ||
      newHospitalSeeds.some((nh) => {
        const existing = currentSeedHospitals.find((c: WelfareDocument) => c.id === nh.id);
        return !existing || existing.updatedAt !== nh.updatedAt;
      }) ||
      currentSeedHospitals.some((c: WelfareDocument) => !newHospitalIds.has(c.id));

    if (needsHospitalSync) {
      // 관리자 직접 업로드 문서는 보존하고, 기본/이전 협약병원 시드만 최신 31개소로 깔끔히 교체
      const nonSeedDocs = next.filter(
        (d: WelfareDocument) => !OLD_SAMPLE_HOSPITAL_IDS.has(d.id) && !d.id.startsWith('hospital-2026-')
      );
      const funeralIdx = nonSeedDocs.findIndex((d: WelfareDocument) => d.id === 'funeral-paju-main');
      if (funeralIdx >= 0) {
        next = [
          ...nonSeedDocs.slice(0, funeralIdx + 1),
          ...newHospitalSeeds,
          ...nonSeedDocs.slice(funeralIdx + 1),
        ];
      } else {
        next = [...newHospitalSeeds, ...nonSeedDocs];
      }
      migrated = true;
    }

    // 신규 복지 항목(직원 단체보험)이 기존 로컬 캐시에 없으면 자동 추가
    if (updatedInsuranceSeed && !next.some((d: WelfareDocument) => d.id === updatedInsuranceSeed.id)) {
      next = [...next, updatedInsuranceSeed];
      migrated = true;
    }

    if (migrated) {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      return next;
    }
    return parsed;
  } catch {
    return [...INITIAL_WELFARE_DOCUMENTS];
  }
}

function writeLocalDocuments(docs: WelfareDocument[]): void {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(docs));
  window.dispatchEvent(new CustomEvent(LOCAL_CHANGE_EVENT));
}

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

function sortDocuments(docs: WelfareDocument[]): WelfareDocument[] {
  return [...docs].sort((a, b) => {
    const timeA = new Date(a.updatedAt).getTime() || 0;
    const timeB = new Date(b.updatedAt).getTime() || 0;
    return timeB - timeA;
  });
}

/**
 * 실시간 구독: Firestore가 설정되어 있으면 `welfare_knowledge` 컬렉션을 실시간 구독(초기 비어있으면 시드 데이터 자동 업로드)하고,
 * 미설정 또는 오류 시 LocalStorage 데모 모드로 즉시 폴백합니다.
 */
export function subscribeWelfareKnowledge(
  onUpdate: (docs: WelfareDocument[], mode: StorageBackendMode) => void,
  onError?: (message: string) => void
): () => void {
  const db = getDb();

  if (db) {
    let seededOnce = false;
    const colRef = collection(db, COLLECTION_NAME);

    const unsubscribe = onSnapshot(
      colRef,
      async (snapshot) => {
        if (snapshot.empty && !seededOnce) {
          seededOnce = true;
          try {
            const batch = writeBatch(db);
            for (const item of INITIAL_WELFARE_DOCUMENTS) {
              batch.set(doc(db, COLLECTION_NAME, item.id), stripUndefined(item));
            }
            await batch.commit();
            return;
          } catch (seedErr) {
            console.warn('[파주 복지비서] 초기 시드 데이터 업로드 실패, 로컬 폴백:', seedErr);
            onUpdate(sortDocuments(readLocalDocuments()), 'demo-local');
            return;
          }
        }

        const fetched: WelfareDocument[] = [];
        snapshot.forEach((docSnap) => {
          fetched.push(docSnap.data() as WelfareDocument);
        });
        onUpdate(sortDocuments(fetched), 'firebase');
      },
      (err) => {
        console.warn('[파주 복지비서] Firestore 실시간 연결 오류, 로컬 데모 모드 폴백:', err);
        onError?.('Firestore 연결 권한 또는 설정 오류로 인해 로컬 데모 저장소로 동작 중입니다.');
        onUpdate(sortDocuments(readLocalDocuments()), 'demo-local');
      }
    );

    return unsubscribe;
  }

  // LocalStorage 데모 모드 실시간 동기화 (동일 탭 + 다른 탭 동시 반영)
  onUpdate(sortDocuments(readLocalDocuments()), 'demo-local');

  const handleLocalChange = () => {
    onUpdate(sortDocuments(readLocalDocuments()), 'demo-local');
  };
  const handleStorageEvent = (e: StorageEvent) => {
    if (e.key === LOCAL_STORAGE_KEY) {
      handleLocalChange();
    }
  };

  window.addEventListener(LOCAL_CHANGE_EVENT, handleLocalChange);
  window.addEventListener('storage', handleStorageEvent);

  return () => {
    window.removeEventListener(LOCAL_CHANGE_EVENT, handleLocalChange);
    window.removeEventListener('storage', handleStorageEvent);
  };
}

/**
 * 문서 생성 또는 수정 배포 (Publish / Upsert)
 */
export async function publishWelfareDocument(docData: WelfareDocument): Promise<StorageBackendMode> {
  const cleanDoc = stripUndefined({
    ...docData,
    updatedAt: new Date().toISOString(),
  });

  const db = getDb();
  if (db) {
    try {
      await setDoc(doc(db, COLLECTION_NAME, cleanDoc.id), cleanDoc);
      return 'firebase';
    } catch (err) {
      console.warn('[파주 복지비서] Firestore 저장 실패, LocalStorage에 저장합니다:', err);
    }
  }

  const current = readLocalDocuments();
  const idx = current.findIndex((d) => d.id === cleanDoc.id);
  if (idx >= 0) {
    current[idx] = cleanDoc;
  } else {
    current.unshift(cleanDoc);
  }
  writeLocalDocuments(current);
  return 'demo-local';
}

/**
 * 활성화 / 비활성화 토글
 */
export async function toggleWelfareDocumentStatus(id: string, nextActive: boolean): Promise<void> {
  const now = new Date().toISOString();
  const db = getDb();
  if (db) {
    try {
      await updateDoc(doc(db, COLLECTION_NAME, id), {
        isActive: nextActive,
        updatedAt: now,
      });
      return;
    } catch (err) {
      console.warn('[파주 복지비서] Firestore 상태 변경 실패, 로컬 폴백:', err);
    }
  }

  const current = readLocalDocuments().map((d) =>
    d.id === id ? { ...d, isActive: nextActive, updatedAt: now } : d
  );
  writeLocalDocuments(current);
}

/**
 * 문서 삭제
 */
export async function removeWelfareDocument(id: string): Promise<void> {
  const db = getDb();
  if (db) {
    try {
      await deleteDoc(doc(db, COLLECTION_NAME, id));
      return;
    } catch (err) {
      console.warn('[파주 복지비서] Firestore 삭제 실패, 로컬 폴백:', err);
    }
  }

  const current = readLocalDocuments().filter((d) => d.id !== id);
  writeLocalDocuments(current);
}

/**
 * 데모 초기 샘플 데이터로 복원
 */
export async function resetToInitialSampleData(): Promise<void> {
  const db = getDb();
  if (db) {
    try {
      const existing = await getDocs(collection(db, COLLECTION_NAME));
      const batch = writeBatch(db);
      existing.forEach((d) => batch.delete(d.ref));
      for (const item of INITIAL_WELFARE_DOCUMENTS) {
        batch.set(doc(db, COLLECTION_NAME, item.id), stripUndefined(item));
      }
      await batch.commit();
      return;
    } catch (err) {
      console.warn('[파주 복지비서] Firestore 초기화 실패, 로컬 초기화 진행:', err);
    }
  }
  writeLocalDocuments([...INITIAL_WELFARE_DOCUMENTS]);
}
