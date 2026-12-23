import { defineConfig } from "@apps-in-toss/web-framework/config";

// 앱인토스 미니앱 설정. appName은 앱인토스 콘솔에 등록한 앱 이름과 같아야 올리기(배포)가 된다.
export default defineConfig({
  appName: "lotwise",
  permissions: [], // 카메라·사진·위치 등 기기 권한을 쓰지 않는다
  navigationBar: {
    withBackButton: true, // 토스 내비게이션 바의 뒤로가기를 쓰고, 화면 안에는 따로 두지 않는다
    withHomeButton: false, // 하단 버튼 '내 종목'이 홈 역할을 한다
    withTitle: true, // 왼쪽에 콘솔에 등록한 로고와 국문 이름(분할매수 손익 계산기)
    theme: "light",
  },
  webBundleDir: "dist",
});
