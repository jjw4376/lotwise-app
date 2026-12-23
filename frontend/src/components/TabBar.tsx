import { NavLink, useLocation } from "react-router-dom";

/** 화면 맨 아래 버튼 3개. 종목 화면에서는 '내 종목'이 켜진 상태로 보인다. */
export function TabBar() {
  const { pathname } = useLocation();
  const onAssets = pathname === "/" || pathname.startsWith("/assets/");
  return (
    <nav className="tabbar" aria-label="주요 화면">
      <NavLink to="/" className={onAssets ? "active" : undefined} aria-current={onAssets ? "page" : undefined}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M4 6h16M4 12h16M4 18h10" /></svg>
        내 종목
      </NavLink>
      <NavLink to="/tax">
        <svg viewBox="0 0 24 24" aria-hidden><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" /></svg>
        올해 세금
      </NavLink>
      <NavLink to="/me">
        <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
        내 정보
      </NavLink>
    </nav>
  );
}
