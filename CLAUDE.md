# LotWise 작업 규칙

서비스 이름 **분할매수 손익 계산기**(저장소·코드 이름은 LotWise). 같은 종목을 여러 번 산 사람에게 매수분(LOT)별 손익과 세금 기준 손익을 함께 보여주는 도구.
토스증권 사용자가 대상이고, 웹으로 만든 뒤 앱인토스 미니앱으로 낸다.

## 소통

- 사용자에게 하는 모든 답변, 커밋 메시지, 화면 문구, 문서는 **한국어**로 쓴다.
- 사용자는 비전공 용어에 익숙하지 않을 수 있다. 명령어는 복사해 바로 쓸 수 있게 주고, Windows(PowerShell) 기준으로 안내한다.

## 실행과 검사

```bash
# 백엔드 (backend/)
pip install -r requirements-dev.txt  # 서버는 requirements.txt(실행용)만 설치한다
uvicorn lotwise.api:app --reload  # http://127.0.0.1:8000/docs (저장 안 하는 계산 서버)
# 개발용 DB API가 필요할 때만: alembic upgrade head 후 LOTWISE_DB_API=1
pytest -q -W error                # 경고도 실패로 본다

# 프론트엔드 (frontend/)
npm install
npm run dev                       # http://localhost:5173
npx tsc -b && npx eslint . && npm test && npm run build
```

**완료 기준:** 위 검사가 모두 통과해야 끝난 것이다. 화면을 바꿨으면 휴대폰 폭(390px)과 넓은 폭에서 실제로 띄워 확인한다.

## 구조

```
backend/lotwise/
  engine.py     순수 계산 (LOT 지정·이동평균·선입선출, 세금 추정). DB를 모른다
  models.py     계산용 데이터 (Trade, Lot), today_kst()
  orm.py        DB 테이블, Money 타입
  services.py   원장 쓰기·읽기 규칙, 시뮬레이션
  ledger.py     기기가 보낸 원장을 메모리 DB로 불러오기·내보내기 (D19)
  importer.py   거래내역서 미리보기·반영
  toss_pdf.py   토스 거래내역서 PDF 파서
  tax.py        연간 세금 리포트, 공제 한도 계산
  quotes.py     시세 연동 자리 (기본 꺼짐)
  ratelimit.py  계산 API 요청 한도 (IP마다 1분, 기록에 IP를 남기지 않음)
  privacy.md    개인정보 처리 안내 원문 (서버 /privacy와 화면이 함께 씀). privacy.py가 HTML로 보여준다
  api.py        FastAPI 경로. /calc/*(저장 안 함)가 화면용, DB 경로는 개발용. 계산하지 않고 services만 부른다
backend/tests/  pytest. fixtures/soxl_trades_2026.csv가 회귀 테스트 정답의 근거
frontend/src/   React + TypeScript. 계산하지 않고 API 결과만 보여준다
  store.ts      기기 저장소. 원장을 저장하고, 서버가 돌려준 원장을 그대로 저장한다
  server.ts     계산 서버 연결 상태(느림·끊김), 위쪽 안내 띠와 다시 시도
  pages/        AssetList(내 종목·인트로), AssetDetail(종목 화면 3탭), TaxPage, MePage
  components/   TabBar(하단 버튼 3개), SummaryCard, Disclaimer(출시 조건 고지) 등
docs/           PRD, SPEC, CALCULATION_RULES, DECISIONS
render.yaml     계산 서버 배포 설정 (Render, 싱가포르)
tools/e2e/      전체 동작 시험 대본 (브라우저 자동 조작, 손으로 실행)
frontend/apps-in-toss.config.ts  미니앱 설정 (npm run dev:toss / build:toss)
```

## 절대 규칙

계산
1. **계산은 백엔드 한 곳에서만 한다.** 프론트엔드는 받은 값을 표시만 한다.
2. **LOT 손익과 세금 손익을 섞지 않는다.** 세금은 이동평균 또는 선입선출로만 계산한다. LOT 지정 결과를 세금 값으로 쓰지 않는다.
3. 금액은 `Decimal`만 쓴다. `float` 금지. **반올림은 화면에 내보내기 직전에 한 번만** 한다 (반올림한 값을 다시 더하지 않는다).
4. 날짜·환율은 **결제일 기준**, 원가와 매도 금액은 거래내역서의 **정산금액**을 쓴다. "오늘"은 `today_kst()`로 구한다.
5. 계산 규칙을 바꾸면 `docs/CALCULATION_RULES.md`와 테스트 기대값을 함께 고친다. 기대값을 테스트에 맞춰 조용히 바꾸지 않는다.

데이터와 개인정보
6. **실제 거래내역서 PDF, 성명, 계좌번호를 저장소에 올리지 않는다.** 실제 파일은 `private/`(git 제외)에만 둔다. 테스트는 `tests/sample_pdf.py`가 만드는 가짜 PDF를 쓴다.
7. PDF 파서는 거래 행과 조회 기간만 읽는다. 업로드한 파일은 저장하지 않는다.
8. 거래 원장은 지우지 않고 `cancelled` 상태로 남긴다. 예외는 사용자가 종목 전체를 삭제할 때뿐이다.
9. **서버는 사용자 거래를 저장하지 않는다**(D19). 계산 API는 메모리에서만 처리하고, 거래 내용을 기록(로그)에 남기지 않는다.

외부 서비스와 약관
10. **재배포 허가가 확인되지 않은 시세 공급원을 넣지 않는다.** 야후 파이낸스, 한국투자증권 Open API(개인 키)는 공개 서비스에 쓸 수 없다고 결론 났다. 이유는 `docs/DECISIONS.md` D9·D10.
11. API 키, 비밀값을 코드나 저장소에 넣지 않는다. 환경변수로만 받는다.

표현
12. **매매를 권하는 표현을 쓰지 않는다.** "파세요", "추천", "유리합니다" 대신 "~하면 ~원이 됩니다"처럼 계산 결과로 쓴다.
13. 계산 결과 화면과 세금 화면에는 `components/Disclaimer.tsx`의 고지를 붙인다. 앱인토스 출시 조건이다(`DECISIONS.md` D18). 문구를 직접 새로 쓰지 않는다.
14. 세금 기능을 홈택스 연결, 환급·신고 대행으로 넓히지 않는다 (출시 조건).

## 화면 문구 규칙

- 상승·이익은 빨강, 하락·손실은 파랑 (한국 증권 관례). CSS 변수 `--rise`, `--fall`만 쓴다.
- 티커 바로 뒤에 조사를 붙이지 않는다. "SOXL와" (X) → "SOXL 종목과" (O).
- 음수는 `−`(U+2212), 금액은 `formatWon`·`formatSignedWon`으로만 표시한다.
- 버튼은 누르면 일어나는 일을 그대로 쓴다. 오류 문구는 무슨 일이 있었고 어떻게 하면 되는지를 쓴다.
- 삭제처럼 되돌릴 수 없는 동작은 확인 단계를 둔다.

## 작업 방식

- 기능을 추가하면 같은 커밋에서 테스트와 문서(`README.md`, `docs/SPEC.md`)를 함께 고친다.
- 방향을 바꾸는 결정을 하면 `docs/DECISIONS.md`에 이유와 함께 한 항목 추가한다. 이미 버린 선택지를 다시 들이기 전에 이 파일을 먼저 읽는다.
- DB 구조를 바꾸면 `alembic revision --autogenerate`로 마이그레이션을 만든다.
- 커밋 메시지는 한국어로, 무엇을 왜 바꿨는지 쓴다.

## 읽을 문서

| 문서 | 내용 |
| --- | --- |
| `docs/PRD.md` | 무엇을 왜 만드는가, 하지 않는 것 |
| `docs/SPEC.md` | 화면·API·데이터의 동작 명세, 앱인토스 대응 요구사항 |
| `docs/CALCULATION_RULES.md` | 손익·세금 계산 규칙과 회귀 테스트 정답 |
| `docs/DECISIONS.md` | 결정과 이유, 아직 정하지 않은 것 |
