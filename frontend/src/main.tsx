import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { setupPlatform } from "./platform";
import "./styles.css";

// 저장소를 먼저 정한 뒤에 화면을 그린다. 미니앱에서 브라우저 저장소를 잠깐이라도 읽지 않도록.
setupPlatform().finally(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
