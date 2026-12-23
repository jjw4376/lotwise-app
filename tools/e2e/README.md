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
# 분할·병합: 계산 서버를 LOTWISE_CORPORATE_ACTIONS=tests/fixtures/corporate_actions_sample.json 으로 띄운 뒤
node tools/e2e/split.cjs out                                          # 병합 안내·반영·자투리 매도·직접 입력·취소
# 글자 인식 시험판: frontend에서 VITE_OCR_LAB=1로 개발 서버를 띄운 뒤 (계산 서버 없어도 됨)
node tools/e2e/ocr.cjs out                                            # 가짜 토스 화면 4종 × 설정 5가지, 파일 고르기
node tools/e2e/ocr-real.cjs _private/ocr [--all]                      # 실제 캡처와 answers.json 정답 비교 (맞음/틀림만 출력)
```

| 파일 | 시험하는 것 |
| --- | --- |
| `flows.cjs` | 예시(안내·현재가·정렬·탭 연타·미리 계산·뒤로/앞으로·새로고침·켜고 끄기·재시작), 내 기록(종목 추가·중복 티커·PDF 반영·같은 PDF 다시·연타 기록·초과 매도·취소 막힘·재시작 후 유지·창 두 개 동시 기록·이름 바꾸기·종목 삭제·전체 삭제·없는 종목 주소) |
| `split.cjs` | 병합 안내(전·후 수량, 반영하지 않기 확인), 반영 뒤 매수분 수량·단가, 0.5주 자투리 매도와 소수 매수분 고르기, 직접 입력 분할, 같은 날 중복 막힘, 분할·병합 취소, 새로고침 유지, 390px·1280px |
| `ocr-real.cjs` | 어느 폴더에서 실행해도 된다(상대 경로는 저장소 맨 위 기준, playwright가 없으면 설치 명령을 안내). 실제 캡처(저장소 밖이나 `_private/`만)를 기본 설정(`--all`이면 1차만·2차 PSM 7·11도)으로 읽어 정답의 후보 순위만 출력. 읽은 글자·금액은 출력하지 않는다 |
| `ocr.cjs` | 글자 인식 시험판: 가짜 토스 화면별 첫 후보·평균과 거래 금액 제외·달러 안내·탭 줄 없음 안내·안내와 후보가 함께 나오지 않는지, 갤러리 고르기, 후보를 눌러야 칸이 채워지는지, 앱 밖 요청 없음, 390px·1280px 가로 넘침 |
| `inputs.cjs` | 현재가·미리 계산·직접 입력에 이상한 값(문자, 음수, 0, 소수, 아주 큰 수, 먼 미래 날짜), 390px·1280px 가로 넘침 |

실패하면 `out/` 폴더에 그 순간의 화면이 저장된다. 409 응답 기록은 초과 매도·취소 막힘을 일부러 시험한 것이라 정상이다.

## README 화면 다시 찍기

`capture-docs.cjs`는 저장소 README에 넣는 화면(PNG)과 동작 영상(GIF)을 `docs/screenshots/`에 만든다. 계산 서버와 `npm run dev`를 띄운 뒤 저장소 맨 위에서 돌린다 (PowerShell).

```powershell
npm i --no-save playwright ffmpeg-static
node node_modules/ffmpeg-static/install.js   # npm이 설치 스크립트를 막으면 ffmpeg를 직접 받는다
npx playwright install chromium
node tools/e2e/capture-docs.cjs              # 영상만 다시 찍으려면 뒤에 --gif
```

- 데이터는 예시 원장과 `sample_pdf.py`의 가짜 PDF만 쓴다. 실제 캡처나 PDF를 받는 옵션은 없다.
- 장당 400KB, GIF 2MB를 넘으면 실패로 끝난다. 커밋하기 전에 이미지를 하나씩 열어 본다.
- 화면이 원격 계산 서버를 쓰면 `LOTWISE_API`에 같은 주소를 넣는다. `onrender.com` 주소면 `/health`를 5초 간격으로 최대 90초까지 불러 서버가 깨어난 뒤 찍는다.
