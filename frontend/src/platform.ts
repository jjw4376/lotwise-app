// 실행 환경: 웹(브라우저)인지 앱인토스 미니앱(토스 앱 안)인지.
// 미니앱 빌드는 `--mode toss`로 만들며, 그때만 앱인토스 SDK를 불러온다. 웹 번들에는 SDK가 들어가지 않는다.
import { setStorage } from "./store";

export const IN_TOSS = import.meta.env.MODE === "toss";

/** 화면을 그리기 전에 한 번 부른다. 미니앱이면 거래 기록 저장소를 토스 앱의 기기 저장소(SDK Storage)로 바꾼다 (D19). */
export async function setupPlatform(): Promise<void> {
  if (!IN_TOSS) return;
  const { Storage } = await import("@apps-in-toss/web-framework");
  setStorage({
    getItem: (k) => Storage.getItem(k),
    setItem: (k, v) => Storage.setItem(k, v),
    removeItem: (k) => Storage.removeItem(k),
  });
}
