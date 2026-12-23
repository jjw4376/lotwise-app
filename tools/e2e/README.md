# 전체 동작 시험 (브라우저 자동 조작)

사람이 하는 순서대로 화면을 눌러 보며 오류가 없는지 확인한다. 자동 검사(CI)에는 넣지 않고, 화면을 크게 바꾼 뒤 손으로 돌린다.

준비: 계산 서버(`uvicorn`, CORS에 5173·5174 허용), `npm run dev`(5173), 미니앱 모드는 `npm run dev:toss -- --port 5174`.
Playwright가 필요하다: `npm i -D playwright && npx playwright install chromium` (저장소 의존성에는 넣지 않았다).

```bash
# backend 폴더에서 가짜 거래내역서 만들기
python -c "from tests.sample_pdf import SOXL_ROWS, make_pdf; open('fake.pdf','wb').write(make_pdf(SOXL_ROWS))"

# 저장소 맨 위에서
LOTWISE_FAKE_PDF=backend/fake.pdf node tools/e2e/flows.cjs web out    # 웹
LOTWISE_FAKE_PDF=backend/fake.pdf node tools/e2e/flows.cjs toss out   # 미니앱 모드
node tools/e2e/inputs.cjs                                             # 이상한 입력·넓은 화면
```

| 파일 | 시험하는 것 |
| --- | --- |
| `flows.cjs` | 예시(안내·현재가·정렬·탭 연타·미리 계산·뒤로/앞으로·새로고침·켜고 끄기·재시작), 내 기록(종목 추가·중복 티커·PDF 반영·같은 PDF 다시·연타 기록·초과 매도·취소 막힘·재시작 후 유지·창 두 개 동시 기록·이름 바꾸기·종목 삭제·전체 삭제·없는 종목 주소) |
| `inputs.cjs` | 현재가·미리 계산·직접 입력에 이상한 값(문자, 음수, 0, 소수, 아주 큰 수, 먼 미래 날짜), 390px·1280px 가로 넘침 |

실패하면 `out/` 폴더에 그 순간의 화면이 저장된다. 409 응답 기록은 초과 매도·취소 막힘을 일부러 시험한 것이라 정상이다.
