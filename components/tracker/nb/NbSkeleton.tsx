/** Light loading state for the migrated screens (route loading.tsx files). */
export default function NbSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="nb-page" aria-busy="true" aria-label="Loading">
      <div className="nb-skel" style={{ height: 34, width: 220, marginBottom: 14 }} />
      <div className="nb-skel" style={{ height: 52, marginBottom: 14 }} />
      <div className="nb-g nb-g4" style={{ marginBottom: 14 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="nb-skel" style={{ height: 84 }} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="nb-skel" style={{ height: 56, marginBottom: 8 }} />
      ))}
    </div>
  );
}
