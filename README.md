# 파주 복지비서 — 파주시청 직원복지 AI 웹앱 (관리자·게스트 통합판)

파주시청 직원들이 별도 앱 설치나 로그인 없이 스마트폰 URL로 접속해 **6대 핵심 복지(장례 서비스, 출산·육아, 건강검진, 독감 예방접종, 휴양시설, 통근 셔틀버스)**를 자연어로 질문하고 즉시 안내받는 **모바일 퍼스트(Mobile-First) AI 웹앱**입니다.

---

## 주요 특징 요약

- **게스트 모드 (`/`):**
  - 로그인 없이 즉시 접속 가능한 모바일 퍼스트 대화형 인터페이스 (Pretendard 적용, 터치 타겟 44px 이상)
  - 6대 핵심 복지 퀵 버튼 + 일상어 질문 처리
  - **상황별 리치 액션 카드 자동 렌더링:**
    - **긴급 장례 모드:** 차분한 네이비 카드 + 협약 상조 24시 직통 전화(`tel:`) 대형 버튼 + 인터랙티브 체크리스트
    - **건강검진 비교 모드:** 질문 조건(지역·수면내시경·초음파·주말 등) 맞춤 상위 2~3개 협약병원 비교 + 병원별 예약 전화 연결
    - **출산·육아 모드:** 출산 전 / 출산 직후 / 복직 전 시기별 신청 항목 체크리스트
    - **통근 셔틀버스 모드:** 노선별 정류장 타임라인 + 현재 시각 기준 다음 출발 버스 실시간 하이라이트
  - **할루시네이션 방지 규칙 탑재:** 등록되지 않은 내용은 임의로 지어내지 않고 `"해당 내용은 현재 등록된 안내 자료에 없습니다. 행정지원과 직원복지팀으로 문의해 주세요."`로 정확히 안내
- **관리자 모드 (`/admin` 또는 우측 상단 자물쇠 아이콘):**
  - 관리자 PIN 번호 인증 (`VITE_ADMIN_PIN`, 데모 기본값 `123456`)
  - 멀티 포맷 드래그 앤 드롭 업로더 (`.pdf`, `.xlsx`, `.xls`, `.csv`, `.hwpx` 클라이언트 추출 / 구형 `.hwp` 업로드 시 변환 안내 메시지 표시)
  - **AI 자동 정리 및 정규화:** 병원별 양식이 달라도 8개 표준 필드(`hospitalName`, `region`, `phone`, `basicItems`, `optionalItems`, `costInfo`, `weekendAvailable`, `highlights`)와 검색용 마크다운으로 정규화
  - 검수 에디터 및 `[실서비스 반영(배포)]` 원클릭 Firestore/데모 DB 배포, 문서별 활성화·비활성화·수정·삭제 관리
- **즉시 실행 가능한 데모 모드 기본 내장:**
  - Firebase나 API 키를 연결하기 전에도 **LocalStorage 폴백 + 파주시청 6대 복지 초기 샘플 데이터(협약병원 5곳 포함)**로 모든 기능을 즉시 테스트할 수 있습니다.

> **참고 (Gemini 최신 모델 적용 안내):**
> Google Gemini API에서 레거시 `gemini-2.5-flash` 모델은 지원 종료(deprecated) 단계로 전환됨에 따라, 본 프로젝트는 최신 권장 고속 모델인 **`gemini-helium`** 및 최신 **Gemini Interactions API (`/v1/interactions`)** 규격을 기본 적용했습니다.

---

## 로컬 실행 방법

```bash
# 1. 패키지 설치
npm install

# 2. 개발 서버 실행 (데모 모드로 즉시 동작)
npm run dev

# 3. 프로덕션 빌드 검증
npm run build
```

---

## 1. Firebase 프로젝트 생성 및 `.env` 설정 방법

실서비스에서 관리자가 배포한 복지 자료를 모든 직원의 스마트폰에 실시간으로 동기화하려면 Firebase Firestore를 연결합니다.

### 1-1. Firebase 프로젝트 및 Firestore 데이터베이스 만들기
1. [Firebase 콘솔](https://console.firebase.google.com/)에 접속해 **`프로젝트 추가`**를 클릭합니다. (예: `paju-welfare-ai`)
2. 좌측 메뉴 **`빌드 > Firestore Database`**로 이동해 **`데이터베이스 만들기`**를 클릭합니다.
3. 위치(리전)를 **`asia-northeast3 (서울)`**로 선택하고 생성합니다.
4. **`규칙(Rules)`** 탭에서 아래와 같이 컬렉션 읽기·쓰기 규칙을 게시합니다.
   *(초기 도입 시 빠른 운영을 위한 예시이며, 사내 보안 정책에 따라 Firebase 익명/커스텀 인증을 추가할 수 있습니다.)*
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /welfare_knowledge/{docId} {
         allow read: if true;
         allow write: if true;
       }
     }
   }
   ```
5. 프로젝트 개요 옆 톱니바퀴(**`프로젝트 설정`**) → 하단 **`내 앱`**에서 웹 앱(`</>`)을 등록한 뒤 표시되는 `firebaseConfig` 값을 확인합니다.

### 1-2. `.env` 파일 생성 및 환경변수 입력
프로젝트 루트의 `.env.example` 파일을 복사해 `.env` 파일을 만들고 값을 채워 넣습니다.

```env
# 관리자 모드(/admin) 접속 PIN 번호 (반드시 기관 고유 6자리 번호로 변경하세요)
VITE_ADMIN_PIN=258090

# Cloudflare Workers 보안 프록시 배포 URL (2번 가이드 참고)
VITE_AI_PROXY_URL=https://paju-welfare-ai-proxy.<계정명>.workers.dev

# 로컬 개발 테스트 시에만 사용 (운영 배포 시에는 비워두고 위 VITE_AI_PROXY_URL만 사용 권장!)
VITE_GEMINI_API_KEY=

# 최신 Gemini 권장 모델
VITE_GEMINI_MODEL=gemini-helium

# Firebase 설정값
VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=paju-welfare-ai.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=paju-welfare-ai
VITE_FIREBASE_STORAGE_BUCKET=paju-welfare-ai.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef123456
```

> 앱 최초 실행 시 Firestore의 `welfare_knowledge` 컬렉션이 비어 있으면, 파주시청 6대 복지 초기 샘플 데이터 10건이 자동으로 업로드됩니다.

---

## 2. Cloudflare Workers(`worker.js`) 배포 및 Gemini API 키 등록 방법

프론트엔드 정적 웹앱에 Gemini API 키를 직접 넣으면 브라우저 개발자 도구에 노출될 수 있습니다. 루트에 포함된 `worker.js`와 `wrangler.toml`을 사용하면 **무료 Cloudflare Workers 프록시 서버**에 API 키를 안전하게 숨길 수 있습니다.

### 2-1. Gemini API 키 발급
1. [Google AI Studio](https://aistudio.google.com/apikey)에 접속하여 Gemini API 키를 발급받습니다.

### 2-2. Cloudflare Workers 배포 및 시크릿 등록
터미널에서 프로젝트 루트 경로로 이동한 뒤 아래 명령어를 순서대로 실행합니다.

```bash
# 1. Cloudflare 계정 로그인 (브라우저 인증 창 열림)
npx wrangler login

# 2. worker.js 프록시 서버 배포
npx wrangler deploy

# 3. Gemini API 키를 암호화된 시크릿으로 등록 (프롬프트가 뜨면 발급받은 API 키 붙여넣기)
npx wrangler secret put GEMINI_API_KEY
```

### 2-3. CORS 허용 도메인 제한 (선택·보안 강화)
프론트엔드 배포 주소가 확정되면 `wrangler.toml`의 `ALLOWED_ORIGIN` 값을 수정한 뒤 `npx wrangler deploy`를 다시 실행하면 지정된 도메인에서의 요청만 허용됩니다.

```toml
[vars]
GEMINI_MODEL = "gemini-helium"
ALLOWED_ORIGIN = "https://paju-welfare.netlify.app"
```

배포 완료 후 출력되는 URL(`https://paju-welfare-ai-proxy.<서브도메인>.workers.dev`)을 프론트엔드 `.env`의 `VITE_AI_PROXY_URL`에 입력합니다.

---

## 3. GitHub Pages / Netlify 무료 배포 방법

### 방법 A: Netlify 무료 배포 (가장 간편·추천)
프로젝트에 이미 SPA 라우팅 설정 파일(`public/_redirects`)이 포함되어 있어 `/admin` 경로 직접 접속도 즉시 작동합니다.

1. GitHub 저장소에 본 프로젝트 코드를 푸시(Push)합니다.
2. [Netlify](https://app.netlify.com/) 로그인 → **`Add new site > Import an existing project`** 클릭 → GitHub 저장소 선택.
3. 빌드 설정 확인:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
4. **`Environment variables`** 항목에 `.env`에 작성한 변수들(`VITE_ADMIN_PIN`, `VITE_AI_PROXY_URL`, `VITE_FIREBASE_*`)을 등록합니다. *(주의: `VITE_GEMINI_API_KEY`는 넣지 않고 `VITE_AI_PROXY_URL`을 사용합니다.)*
5. **`Deploy site`**를 클릭하면 1분 내로 HTTPS 모바일 웹앱 URL이 생성됩니다! 생성된 URL을 카카오톡이나 새올 공지로 직원들에게 공유하면 홈 화면에 바로가기로 추가(PWA)해 사용할 수 있습니다.

### 방법 B: GitHub Pages 무료 배포
1. `vite.config.ts`에 저장소 이름에 맞는 `base` 경로를 추가합니다. (예: 저장소 이름이 `paju-welfare-ai`인 경우 `base: '/paju-welfare-ai/'`)
2. GitHub 저장소 **`Settings > Secrets and variables > Actions`**에 `VITE_ADMIN_PIN`, `VITE_AI_PROXY_URL`, `VITE_FIREBASE_*` 시크릿을 등록합니다.
3. 빌드 후 `dist/index.html`을 `dist/404.html`로 복사하여 배포하면 `/admin` 직접 접속도 정상 라우팅됩니다:
   ```bash
   npm run build
   cp dist/index.html dist/404.html
   npx gh-pages -d dist
   ```
   *(또는 GitHub Pages에서도 `https://<계정>.github.io/<저장소>/?mode=admin` 및 헤더 우측 상단 자물쇠 버튼으로 관리자 모드 진입이 완벽히 동작합니다.)*
