import { PRIVACY } from "../legal/privacy";

/** 개인정보 처리 안내. 내 정보 탭에서 연다. 뒤로가기는 토스 내비게이션 바(웹은 브라우저)로 한다. */
export function PrivacyPage() {
  return (
    <main className="shell legal">
      {PRIVACY.map((b, i) => {
        if (b.kind === "ul") return <ul key={i} className="plain-list">{b.items.map((t) => <li key={t}>{t}</li>)}</ul>;
        if (b.kind === "h1") return <h1 key={i}>{b.text}</h1>;
        if (b.kind === "h2") return <h2 key={i}>{b.text}</h2>;
        return <p key={i} className="lead">{b.text}</p>;
      })}
    </main>
  );
}
