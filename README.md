# 분할매수 손익 계산기 (LotWise)

같은 종목을 여러 번 나눠 산 사람에게 **매수분(LOT)마다 손익을 따로** 보여주고, 세금 기준(이동평균·선입선출) 손익과 연간 공제 250만 원 기준 계산을 함께 보여주는 도구입니다. 토스증권 사용자를 대상으로 웹으로 만들었고, 앱인토스 미니앱으로 출시했습니다.

증권사 앱은 같은 종목의 손익을 평균단가 하나로만 보여줍니다. 손실 중인 종목을 싸게 더 산 뒤 그 추가분만 팔면, 그 매수분은 이익이어도 화면에는 손실로 나옵니다.

| 예시 (가상 매매, 물타기분 6주 매도) | 손익 |
| --- | --- |
| 판 매수분(LOT) 기준 | +29,420원 |
| 평균단가 기준 (증권사 화면, 이동평균) | −47,601원 |
| 선입선출 기준 | −145,760원 |

이 서비스는 기록·계산 도구이며 매매를 권유하지 않습니다. 세금 값은 참고용이고, 실제 신고는 증권사 신고대행 결과로 확인해야 합니다.

## 핵심 기능

1. 매수분별 평가손익·실현손익, 이익·손실 매수분 요약 카드
2. 매수분을 골라 팔았다고 가정한 손익 미리 계산
3. 세금 기준(이동평균·선입선출) 손익 비교, 연간 양도차익과 공제 250만 원 기준 계산 (참고용)
4. 토스증권 거래내역서 PDF 올리기 (거래 행과 조회 기간만 읽고, 파일은 저장하지 않음)
5. 주식 분할·병합 반영, 현재가를 넣기 전에도 보유 원가와 올해 실현손익 표시 (0.7.0, 아직 출시 전)

거래 기록은 **사용자 기기에만** 저장됩니다. 계산 서버는 요청마다 기록을 받아 메모리에서 계산하고 버리며, 거래 내용을 기록(로그)에 남기지 않습니다 ([결정 기록](docs/DECISIONS.md) D19).

## 구조

```
backend/            계산 서버 (Python 3.13, FastAPI)
  lotwise/          계산 엔진(engine.py)과 API(api.py). 금액은 Decimal만 쓴다
  tests/            pytest. fixtures/soxl_trades_2026.csv가 회귀 테스트 정답의 근거
  tools/            거래내역서 PDF → CSV, 예시 원장 만들기
frontend/           화면 (React + TypeScript + Vite). 계산하지 않고 서버 결과만 보여준다
  apps-in-toss.config.ts   앱인토스 미니앱 설정 (@apps-in-toss/web-framework)
docs/               PRD, 동작 명세, 계산 규칙, 결정 기록
tools/e2e/          전체 동작 시험 대본 (Playwright, 손으로 실행)
render.yaml         계산 서버 배포 설정 (Render)
```

- 계산은 백엔드 한 곳에서만 합니다. 화면은 받은 값을 표시만 합니다.
- 매수분(LOT) 손익과 세금 손익을 섞지 않습니다. 세금은 이동평균 또는 선입선출로만 계산합니다.
- 계산 규칙과 정답은 [계산 규칙](docs/CALCULATION_RULES.md)에 있습니다.

## 예시 데이터는 가짜 값입니다

`backend/tests/fixtures/soxl_trades_2026.csv`와 이 파일로 만든 예시 원장(`frontend/src/demo/soxl-ledger.json`)은 공개용으로 만든 **가상 매매**입니다. 실제 분할매수 기록과 같은 모양(매수 → 부분 매도 → 나머지 매도, 같은 날 여러 번 매수, 값이 내려가며 물타기 → 물타기분만 매도)이 되도록 만들었고, 환율 1,000.00원과 딱 떨어지는 달러 단가를 써서 한눈에 가짜임을 알 수 있게 했습니다. 시험용 거래내역서 PDF도 `backend/tests/sample_pdf.py`가 가짜 값으로 만듭니다.

## 실행과 시험 (Windows PowerShell 기준)

필요한 것: Python 3.13, Node.js 22 이상.

### 계산 서버

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt     # 실행용 + 시험 도구 (서버에는 requirements.txt만 설치)
pytest -q -W error                      # 경고도 실패로 본다
uvicorn lotwise.api:app --reload        # http://127.0.0.1:8000/docs
```

서버는 아무것도 저장하지 않으므로 DB 준비가 필요 없습니다. 예전처럼 DB에 저장하는 개발용 API는 `alembic upgrade head` 후 환경변수 `LOTWISE_DB_API=1`일 때만 켜집니다.

### 화면

```powershell
cd frontend
npm install
npm run dev                             # http://localhost:5173
npx tsc -b; npx eslint .; npm test; npm run build
```

처음 화면의 **예시로 둘러보기**를 누르면 예시 원장으로 모든 화면을 볼 수 있습니다(기록은 남지 않음). 계산 서버 주소를 바꾸려면 `frontend/.env.example`을 `frontend/.env`로 복사해 `VITE_API_URL`을 고칩니다.

계산 규칙이나 예시 데이터를 바꾸면 `backend`에서 `python tools/export_demo_ledger.py`로 예시 원장을 다시 만듭니다. `tests/test_demo_ledger.py`가 어긋나면 알려 줍니다.

## 계산 서버 배포 (Render)

`render.yaml`에 설정이 있습니다. Render에서 **New → Blueprint**로 저장소를 고르면 계산 서버가 만들어지고, main 커밋의 GitHub 자동 검사(`.github/workflows/tests.yml`)가 통과하면 다시 배포됩니다. 확인은 `https://<서버 주소>/health`가 `{"status":"ok"}`를 돌려주는지 보면 됩니다. 개인정보 처리 안내는 `https://<서버 주소>/privacy`에 있습니다.

공개 서버의 환경변수(문서 화면 끄기, 요청 한도, 미니앱 Origin만 허용하는 CORS)는 [동작 명세](docs/SPEC.md) 5-0에 있습니다. 비밀 값은 쓰지 않습니다.

## 앱인토스 출시 흐름

1. **서버 주소 준비**: `frontend/.env.toss.example`을 `frontend/.env.toss`로 복사하고 HTTPS 계산 서버 주소를 적습니다. HTTPS가 아니면 빌드가 멈추고 이유를 알려 줍니다.
2. **버전 올리기**: `frontend/package.json`의 `version`을 올립니다. 콘솔은 같은 버전의 번들을 다시 받지 않습니다.
3. **미리 보기**: `npm run dev:toss`로 토스 앱 흉내(AIT 패널)와 함께 띄워 확인합니다.
4. **빌드**: `npm run build:toss` → 타입 검사, 빌드 후 `.ait` 파일이 만들어집니다 (저장소에는 올리지 않음).
5. **올리기**: 앱인토스 콘솔에서 `.ait` 파일을 업로드합니다 (`npm run deploy`로 올리려면 콘솔에서 발급한 키가 필요하며, 키는 저장소에 넣지 않습니다).
6. **검토 요청**: 콘솔에서 출시 검토를 요청합니다. 출시 조건(고지 문구, 권유 표현 금지, 세금 기능 범위)은 [결정 기록](docs/DECISIONS.md) D18과 [동작 명세](docs/SPEC.md) 6장에 있습니다.

`apps-in-toss.config.ts`의 `appName`은 콘솔에 등록한 앱 이름과 같아야 합니다.

## 버전과 0.7.0 실험 상태

| 버전 | 상태 |
| --- | --- |
| 0.6.3 | 앱인토스에 출시한 버전 (이 저장소의 첫 커밋) |
| 0.7.0 | 지금 코드. 아직 앱인토스에 올리지 않았다 |

0.7.0에서 시험을 마친 기능 (정식 빌드에 들어감, 출시 전):

- 주식 분할·병합: 공용 목록(`backend/lotwise/data/corporate_actions.json`, 지금은 비어 있음)의 안내로 반영하거나 직접 입력. 병합 뒤 1주 미만 자투리도 소수 주식으로 남긴다 ([계산 규칙](docs/CALCULATION_RULES.md) 8절)
- 현재가를 넣기 전에도 보유 원가와 올해 실현손익을 먼저 보여준다

0.7.0의 **실험 기능** (정식 빌드와 출시 번들에 들어가지 않음):

- **화면 캡처에서 현재가 읽기**와 **주문내역 캡처 읽기**. 기기 안에서 글자 인식(tesseract.js)으로 읽고, 이미지는 저장하거나 서버로 보내지 않는다 ([결정 기록](docs/DECISIONS.md) D26)
- 환경변수 `VITE_OCR_LAB=1`로 빌드했을 때만 코드와 시험판 화면(`#/lab/ocr`, `#/lab/history`, 내 정보 화면의 입구)이 들어간다. 그냥 `npm run build` / `npm run build:toss`로 만든 번들에는 없다
- 아직 시험판 단계다. 읽은 값을 실제 현재가 입력칸이나 거래 기록과 연결하지 않았다

시험판을 띄우는 방법 (PowerShell, `frontend` 폴더):

```powershell
$env:VITE_OCR_LAB = "1"; npm run dev        # 개발 서버. 내 정보 → 글자 인식 시험판
$env:VITE_OCR_LAB = "1"; npm run build:toss # 샌드박스 확인용 미니앱 시험판 (.ait)
Remove-Item Env:VITE_OCR_LAB                # 끝나면 끈다
```

시험판 화면에는 코드로 그린 가짜 토스 화면이 들어 있어 실제 캡처 없이도 읽기를 시험할 수 있습니다. 실제 캡처로 채점하는 도구(`tools/e2e/ocr-real.cjs`, `tools/e2e/ocr-history.cjs`)는 캡처를 저장소 밖이나 `_private/`(git 제외)에 두고 쓰며, 맞음/틀림만 터미널에 출력합니다.

## 시세 연동 (기본 꺼짐)

현재가는 사용자가 직접 입력합니다. 공개 서비스에서 시세를 보여주려면 재배포가 허용된 공급원이 필요해서 꺼 두었습니다(결정 기록 D9·D10). 공급원이 정해지면 `backend/lotwise/quotes.py`에 공급원을 하나 구현해 등록하고 환경변수 `LOTWISE_QUOTE_PROVIDER`로 켭니다.

## 문서

- [PRD](docs/PRD.md): 목적과 범위, 하지 않는 것
- [동작 명세](docs/SPEC.md): 화면·API·데이터, 앱인토스 대응 요구사항
- [계산 규칙](docs/CALCULATION_RULES.md): 손익·세금 계산 기준과 회귀 테스트 정답
- [결정 기록](docs/DECISIONS.md): 무엇을 왜 정했는지, 아직 정하지 않은 것
