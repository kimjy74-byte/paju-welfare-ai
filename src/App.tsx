import React, { Suspense, lazy, useEffect, useState } from 'react';
import { WelfareDocument } from './types/welfare';
import {
  StorageBackendMode,
  subscribeWelfareKnowledge,
} from './services/welfareStore';
import { GuestChatView } from './components/GuestChatView';
import { INITIAL_WELFARE_DOCUMENTS } from './data/initialWelfareData';

const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({
    default: m.AdminDashboardView,
  }))
);

type AppRouteMode = 'guest' | 'admin';

function resolveRouteFromLocation(): AppRouteMode {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);

  if (
    path.endsWith('/admin') ||
    path.includes('/admin/') ||
    hash.includes('admin') ||
    params.get('mode') === 'admin'
  ) {
    return 'admin';
  }
  return 'guest';
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<AppRouteMode>(() => resolveRouteFromLocation());
  const [documents, setDocuments] = useState<WelfareDocument[]>(INITIAL_WELFARE_DOCUMENTS);
  const [storageMode, setStorageMode] = useState<StorageBackendMode>('demo-local');

  // 실시간 복지 지식베이스(Firestore 또는 LocalStorage 데모 폴백) 구독
  useEffect(() => {
    const unsubscribe = subscribeWelfareKnowledge((docs, mode) => {
      setDocuments(docs);
      setStorageMode(mode);
    });
    return () => unsubscribe();
  }, []);

  // 브라우저 뒤로가기/앞으로가기 라우팅 동기화
  useEffect(() => {
    const handleRouteChange = () => {
      setRoute(resolveRouteFromLocation());
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, []);

  const navigateTo = (target: AppRouteMode) => {
    const base = import.meta.env.BASE_URL || '/';
    const cleanBase = base.endsWith('/') ? base.slice(0, -1) : base;
    const nextUrl = target === 'admin' ? `${cleanBase}/admin` : `${cleanBase}/`;
    window.history.pushState({}, '', nextUrl || '/');
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  if (route === 'admin') {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center bg-slate-100 text-sm font-semibold text-slate-600">
            관리자 대시보드 모듈을 불러오는 중입니다...
          </div>
        }
      >
        <AdminDashboardView
          documents={documents}
          storageMode={storageMode}
          onNavigateGuest={() => navigateTo('guest')}
        />
      </Suspense>
    );
  }

  return (
    <GuestChatView
      documents={documents}
      storageMode={storageMode}
      onNavigateAdmin={() => navigateTo('admin')}
    />
  );
};

export default App;
