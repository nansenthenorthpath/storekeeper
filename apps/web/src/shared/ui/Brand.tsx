export function Brand({ size = 'bar' }: { size?: 'bar' | 'hero' }) {
  return (
    <span className={`brand brand-${size}`}>
      <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
        <rect className="brand-tile" width="32" height="32" rx="9" />
        <g className="brand-crates">
          <rect x="7" y="7" width="8" height="8" rx="2.5" />
          <rect x="7" y="17" width="8" height="8" rx="2.5" />
          <rect x="17" y="17" width="8" height="8" rx="2.5" />
        </g>
        <rect className="brand-slot" x="17.9" y="7.9" width="6.2" height="6.2" rx="1.9" />
      </svg>
      <span className="brand-name">STOREKEEPER</span>
    </span>
  );
}
