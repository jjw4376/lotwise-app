import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface GuideStep {
  /** 강조할 요소의 data-guide 값 */
  target: string;
  title: string;
  body: string;
}

interface Props {
  steps: GuideStep[];
  open: boolean;
  onClose: () => void;
}

interface Box { top: number; left: number; width: number; height: number }

const PAD = 8;
const CARD_W = 340;

/**
 * 화면 위에 어둡게 막을 깔고, 설명할 부분만 밝게 비추며 한 단계씩 안내한다.
 * "사용법" 버튼을 눌렀을 때만 열린다 (앱인토스: 진입 직후 자동으로 뜨는 안내 금지).
 */
export function Guide({ steps, open, onClose }: Props) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[i];

  const measure = useCallback(() => {
    const el = document.querySelector<HTMLElement>(`[data-guide="${step?.target}"]`);
    if (!el) { setBox(null); return; }
    const r = el.getBoundingClientRect();
    setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step]);

  // 단계가 바뀌면 그 부분을 화면 가운데로 옮긴 뒤 위치를 잰다
  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector<HTMLElement>(`[data-guide="${step.target}"]`);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tall = el ? el.offsetHeight > window.innerHeight * 0.55 : false;
    el?.scrollIntoView({ block: tall ? "start" : "center", behavior: reduce ? "auto" : "smooth" });
    const t = window.setTimeout(measure, reduce ? 0 : 350);
    measure();
    return () => window.clearTimeout(t);
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  useEffect(() => { if (open) cardRef.current?.focus(); }, [open, i]);

  const close = useCallback(() => { setI(0); onClose(); }, [onClose]);
  const next = useCallback(() => (i < steps.length - 1 ? setI(i + 1) : close()), [i, steps.length, close]);
  const prev = useCallback(() => setI((v) => Math.max(0, v - 1)), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, next, prev, close]);

  if (!open || !step) return null;

  // 설명 카드 자리: 오른쪽 → 아래 → 위 → 화면 아래쪽 순서로 가리지 않는 곳을 찾는다
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cardW = Math.min(CARD_W, vw - 32);
  const cardH = cardRef.current?.offsetHeight ?? 200;
  let cardTop = vh / 2 - cardH / 2;
  let cardLeft = (vw - cardW) / 2;
  if (box) {
    const clampTop = (t: number) => Math.min(Math.max(16, t), vh - cardH - 16);
    const clampLeft = (l: number) => Math.min(Math.max(16, l), vw - cardW - 16);
    if (box.left + box.width + 16 + cardW + 16 <= vw) {
      cardLeft = box.left + box.width + 16;
      cardTop = clampTop(Math.max(box.top, 16));
    } else if (box.top + box.height + 12 + cardH + 16 <= vh) {
      cardTop = box.top + box.height + 12;
      cardLeft = clampLeft(box.left);
    } else if (box.top - 12 - cardH >= 16) {
      cardTop = box.top - 12 - cardH;
      cardLeft = clampLeft(box.left);
    } else {
      cardTop = vh - cardH - 16; // 화면보다 큰 영역: 아래쪽에 띄운다
      cardLeft = clampLeft((vw - cardW) / 2);
    }
  }
  const last = i === steps.length - 1;

  return (
    <div className="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      {box ? (
        <div
          className="guide-spot"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
          aria-hidden
        />
      ) : (
        <div className="guide-dim" aria-hidden />
      )}
      <div
        ref={cardRef}
        className="guide-card"
        tabIndex={-1}
        style={{ top: cardTop, left: cardLeft, width: cardW }}
      >
        <p className="guide-count">{i + 1} / {steps.length}</p>
        <h2 id="guide-title">{step.title}</h2>
        <p>{step.body}</p>
        <div className="guide-actions">
          <button type="button" className="linklike" onClick={close}>건너뛰기</button>
          <span>
            {i > 0 && <button type="button" className="btn ghost" onClick={prev}>이전</button>}
            <button type="button" className="btn small" onClick={next}>{last ? "시작하기" : "다음"}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
