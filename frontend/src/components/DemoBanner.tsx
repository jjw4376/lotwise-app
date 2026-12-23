import { useNavigate } from "react-router-dom";
import { stopDemo, useDemo } from "../demo/useDemo";

/** 예시 모드일 때 모든 화면 위에 붙는 띠. 내 기록으로 바로 돌아갈 수 있다. */
export function DemoBanner() {
  const on = useDemo();
  const navigate = useNavigate();
  if (!on) return null;
  return (
    <div className="demo-banner" role="status">
      <span>예시를 보는 중입니다. 기록은 남지 않습니다.</span>
      <button
        type="button"
        onClick={() => { stopDemo(); navigate("/"); }}
      >내 거래로 시작하기</button>
    </div>
  );
}
