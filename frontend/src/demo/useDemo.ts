import { useSyncExternalStore } from "react";
import { demo, DEMO_ASSET_ID, DEMO_PRICE } from "../store";
import { savePrice } from "../settings";

/** 예시 모드인지. 켜고 끌 때 화면이 바로 바뀐다. */
export function useDemo(): boolean {
  return useSyncExternalStore(demo.subscribe, demo.active, () => false);
}

/** 예시 모드를 켠다. 예시 종목의 현재가는 60,000원으로 시작한다. */
export function startDemo() {
  savePrice(DEMO_ASSET_ID, DEMO_PRICE);
  demo.start();
}

export const stopDemo = () => demo.stop();
