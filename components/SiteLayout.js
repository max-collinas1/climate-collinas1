import SiteHeader from "./SiteHeader";
import CurrentObservations from "./CurrentObservations";
export default function SiteLayout({ children, headerProps = null }) {
  return (
    <div className="page">
      {headerProps ? <SiteHeader {...headerProps} /> : null}
      <div className="pageInner"><div className="livePanel"><CurrentObservations headingLevel={headerProps?.currentPath === "/" ? 1 : 2} /></div>{children}</div>
      <style jsx global>{`
        body { margin: 0; background: #edf2f7; }
      `}</style>
      <style jsx>{`
        .page { min-height: 100vh; background: #edf2f7; color: #12243a; }
        .livePanel { margin-bottom: 12px; }
        .pageInner { max-width: 1280px; margin: 0 auto; padding: 20px 24px 40px; width: 100%; box-sizing: border-box; }
        @media (max-width: 600px) { .pageInner { padding: 12px 12px 28px; } }
      `}</style>
    </div>
  );
}