export default function BrandLoader({ label = 'Chargement de XERA1' }) {
  return (
    <div className="xera-loader" role="status" aria-live="polite" aria-busy="true">
      <span className="xera-loader__orbit" aria-hidden="true">
        <img src="/icons/logo-192x192.png" alt="" />
      </span>
      <span>{label}</span>
    </div>
  );
}
