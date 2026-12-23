# 분할매수 손익 계산기 (LotWise)

같은 종목을 여러 번 나눠 샀을 때, 매수 한 번마다의 손익을 따로 보여주는 계산기입니다.

[![tests](https://github.com/jjw4376/lotwise-app/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/jjw4376/lotwise-app/actions/workflows/tests.yml)

<img src="docs/screenshots/demo.gif" alt="종목을 열어 매수분별 손익을 보고, 매수 2.5주를 기록하면 새 매수분의 손익이 나타나는 동작 영상" width="300">

## 화면 둘러보기

공개 코드의 화면은 가짜 예시 데이터입니다. 실제 앱의 예시 모드와 숫자가 다를 수 있습니다.

| | | |
| :---: | :---: | :---: |
| <img src="docs/screenshots/01-intro.png" alt="첫 화면: 매수분 세 개의 손익 막대 그림과 시작 버튼" width="240"><br>**첫 화면**<br>매수분마다 손익이 다르다는 것을 그림으로 설명 | <img src="docs/screenshots/02-asset-list.png" alt="예시 모드의 내 종목 목록: SOXL 보유 11주, 이익인 매수분 3개" width="240"><br>**내 종목 (예시 모드)**<br>보유 수량, 평가손익, 이익인 매수분 수 | <img src="docs/screenshots/03-lots.png" alt="종목 화면의 매수분별 손익 막대와 수익률 목록" width="240"><br>**매수분(LOT)별 손익**<br>현재가를 기준으로 매수 한 번마다 이익은 빨강, 손실은 파랑 |
| <img src="docs/screenshots/04-add-trade.png" alt="거래 직접 입력 화면: 매수 2.5주, 정산금액 120,120원" width="240"><br>**거래 추가 (직접 입력)**<br>결제일·수량·정산금액. 소수 주식도 입력 | <img src="docs/screenshots/07-import-preview.png" alt="거래내역서 PDF 미리보기: 새 거래 3건과 기록 버튼" width="240"><br>**거래내역서 PDF 미리보기**<br>읽은 거래를 확인한 뒤 새 거래만 기록 | <img src="docs/screenshots/08-import-done.png" alt="거래내역서 반영 결과: 3건을 기록했다는 안내와 거래 원장" width="240"><br>**PDF 반영 결과**<br>기록한 거래가 원장에 들어간 모습 |
| <img src="docs/screenshots/05-split-input.png" alt="분할·병합 입력 화면: 10주가 1주로 병합" width="240"><br>**분할·병합 입력 (0.7.0)**<br>가상의 10주 → 1주 병합 | <img src="docs/screenshots/06-split-result.png" alt="병합을 반영한 종목 화면: 보유 1.1주, 평균단가 578,818원" width="240"><br>**분할·병합 결과 (0.7.0)**<br>11주 → 1.1주. 원가는 그대로, 1주당 단가만 10배 | <img src="docs/screenshots/09-tax.png" alt="올해 세금 화면: 연간 실현손익과 기본공제 250만 원 막대" width="240"><br>**올해 세금**<br>연간 실현손익과 기본공제 250만 원까지 남은 금액 (참고용) |
| <img src="docs/screenshots/10-me.png" alt="내 정보 화면: 세금 계산 방식 선택과 서비스 설명" width="240"><br>**내 정보**<br>증권사별 세금 계산 방식, 서비스 설명과 고지 |   |   |

예시 모드는 읽기 전용이라, 거래를 넣는 화면과 위 영상은 같은 예시 원장을 내 기록에 넣고 찍었습니다. 화면은 [`tools/e2e/capture-docs.cjs`](tools/e2e/README.md#readme-화면-다시-찍기)로 다시 찍을 수 있습니다. 이 화면이 토스 앱에 올라가는 과정은 [앱인토스 출시 흐름](#앱인토스-출시-흐름)에 있습니다.

## 첫 접속 안내

계산 서버는 무료 서버(Render)라 한동안 쓰지 않으면 잠들고, **첫 요청에 최대 1분 정도** 걸릴 수 있습니다. 멈춘 것이 아니라 앱이 서버가 깨어나기를 기다리는 중이며, 한 번 깨어난 뒤에는 빨라집니다.

기다리는 시간이 3초를 넘으면 앱 위쪽에 아래 안내가 뜹니다. 끝내 연결하지 못하면 '다시 시도' 버튼이 나옵니다.

<img src="docs/screenshots/11-server-waking.png" alt="화면 위쪽에 계산 서버를 준비하고 있다는 안내가 뜬 모습" width="240">

자동 도구로 이 서버를 부를 때는 먼저 `/health`를 5초 간격으로 최대 90초까지 불러 깨어난 것을 확인한 뒤 진행합니다. `capture-docs.cjs`도 서버 주소가 `onrender.com`이면 이렇게 기다립니다. 내 PC에서 띄운 서버는 기다릴 필요가 없습니다.

## 소개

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
