import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
function fmtDateISO(d) {
  return d ? String(d).slice(0, 10) : "—";
}
const navItems = [
  { href: "/", label: "Situazione" },
  { href: "/grafici-previsione", label: "Grafici Ensemble" },
  { href: "/radar", label: "Radar e satellite" },
  { href: "/archivio-dati", label: "Archivio dati" },
  { href: "/confronto-climatico", label: "Confronto climatico" },
  { href: "/records", label: "Record" },
  { href: "/agrometeo", label: "Agrometeo" },
  { href: "/biometeo", label: "Biometeo" },
];
export default function SiteHeader({ title = "Meteo Collinas", kicker = "ARCHIVIO METEO", subtitle = "Dati storici della stazione meteo di Collinas", start = null, end = null, showPeriod = true, currentPath = "" }) {
  const router = useRouter();
  const path = currentPath || router.pathname;
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); }, [path]);
  useEffect(() => {
    if (!menuOpen) return;
    function onKey(event) { if (event.key === "Escape") setMenuOpen(false); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  const isActive = (href) => path === href || (href !== "/" && String(path || "").startsWith(`${href}/`)) || (href === "/archivio-dati" && /^\/(giorni|mesi|anni)(\/|$)/.test(path));
  const home = path === "/";
  return (
    <>
      <header className="siteHeader">
        <div className="headerInner">
          <Link href="/" className="brand" onClick={() => setMenuOpen(false)}>
            <span className="brandTitle">Meteo <b>Collinas</b></span>
          </Link>
          <nav className="desktopNav" aria-label="Sezioni principali">
            {navItems.map((item) => (
              <Link key={item.href} href={item.href} className={`navLink ${isActive(item.href) ? "active" : ""}`} aria-current={isActive(item.href) ? "page" : undefined}>{item.label}</Link>
            ))}
          </nav>
          <button type="button" className="menuButton" aria-label={menuOpen ? "Chiudi menu" : "Apri menu"} aria-expanded={menuOpen} aria-controls="siteMobileNav" onClick={() => setMenuOpen((value) => !value)}>
            <span aria-hidden="true">{menuOpen ? "×" : "☰"}</span>
          </button>
          {menuOpen && <nav id="siteMobileNav" className="mobileNav" aria-label="Menu mobile">
            {navItems.map((item) => (
              <Link key={item.href} href={item.href} className={`mobileLink ${isActive(item.href) ? "active" : ""}`} aria-current={isActive(item.href) ? "page" : undefined} onClick={() => setMenuOpen(false)}>{item.label}</Link>
            ))}
          </nav>}
        </div>
      </header>
      <div className="headerSpacer" aria-hidden="true" />
      {!home && <div className="pageHeading">
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {showPeriod && start && end && <p className="period">Periodo disponibile: {fmtDateISO(start)} — {fmtDateISO(end)}</p>}
      </div>}
      <style jsx>{`
        .siteHeader { position: fixed; top: 0; left: 0; right: 0; z-index: 10000; background: rgba(248,251,254,.96); height: 61px; box-sizing: border-box; backdrop-filter: blur(12px); border-bottom: 1px solid #dfe5e7; }
        .headerSpacer { height: 61px; }
        .headerInner { max-width: 1280px; width: 100%; box-sizing: border-box; margin: 0 auto; padding: 0 24px; height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 12px; position: relative; }
        .headerInner :global(.brand) { flex-shrink: 0; display: flex; flex-direction: column; gap: 3px; text-decoration: none; color: #12243a; }
        .brandTitle { font-size: 24px; font-weight: 780; letter-spacing: -0.035em; line-height: 1.1; }
        .brandTitle b { color: #147d89; font-weight: inherit; }
        .desktopNav { display: flex; align-items: center; gap: 2px; }
        .desktopNav :global(.navLink) { display: flex; align-items: center; color: #3a4b5c; font-size: 13px; font-weight: 550; text-decoration: none; white-space: nowrap; border-radius: 9px; padding: 9px 7px; transition: background .15s, color .15s; }
        .desktopNav :global(.navLink.active), .desktopNav :global(.navLink:hover) { color: #126d79; background: #e2eff3; }
        .menuButton { display: none; border: 0; background: transparent; padding: 8px; color: #12243a; font-size: 26px; line-height: 1; cursor: pointer; }
        .mobileNav { display: none; }
        .pageHeading { max-width: 1280px; width: 100%; box-sizing: border-box; padding: 24px 24px 0; margin: 0 auto; }
        .pageHeading h1 { font-size: 32px; line-height: 1.15; font-weight: 750; margin: 5px 0; color: #12243a; letter-spacing: -.025em; }
        .kicker { font-size: 11px; font-weight: 650; color: #607181; letter-spacing: .08em; }
        .pageHeading p { margin: 4px 0; color: #596777; font-size: 13px; line-height: 1.5; }
        .pageHeading .period { font-size: 12px; }
        @media (max-width: 1150px) {
          .desktopNav { display: none; }
          .menuButton { display: block; }
          .mobileNav { display: grid; position: absolute; top: 100%; left: 0; right: 0; background: #fff; border-bottom: 1px solid #dfe5e7; box-shadow: 0 8px 18px rgba(18,36,58,.08); padding: 7px 20px 14px; gap: 2px; max-height: calc(100dvh - 60px); overflow-y: auto; }
          .mobileNav :global(.mobileLink) { display: block; padding: 12px 10px; border-bottom: 1px solid #eef0f1; font-size: 15px; color: #263a4d; text-decoration: none; }
          .mobileNav :global(.mobileLink.active) { color: #087c78; font-weight: 750; }
        }
        @media (max-width: 600px) {
          .siteHeader, .headerSpacer { height: 55px; }
          .headerInner { height: 54px; padding: 0 15px; }
          .brandTitle { font-size: 21px; }
          .pageHeading { padding: 18px 15px 0; }
          .pageHeading h1 { font-size: 27px; }
        }
      `}</style>
    </>
  );
}