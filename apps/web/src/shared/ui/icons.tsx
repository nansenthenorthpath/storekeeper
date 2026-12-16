import type { ReactNode } from 'react';

interface Props {
  className?: string;
  size?: number;
}

export function WarningIcon({ className, size = 16 }: Props) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.2 14.3 13H1.7L8 2.2Z" />
      <path d="M8 6.4v3M8 11.4v.01" />
    </svg>
  );
}

export function BlockedIcon({ className, size = 12 }: Props) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="m3.8 3.8 8.4 8.4" />
    </svg>
  );
}

function Outline({ size = 20, children }: Props & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export function AppearanceIcon(props: Props) {
  return (
    <Outline {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" stroke="none" />
    </Outline>
  );
}

export function DocumentsIcon(props: Props) {
  return (
    <Outline {...props}>
      <path d="M7 3.5h6.5L18.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z" />
      <path d="M13.5 3.5v5h5M9 13h6M9 16.5h4" />
    </Outline>
  );
}

export function StockIcon(props: Props) {
  return (
    <Outline {...props}>
      <path d="m12 3.5 8 4.25v8.5L12 20.5l-8-4.25v-8.5L12 3.5Z" />
      <path d="m4 7.75 8 4.25 8-4.25M12 12v8.5" />
    </Outline>
  );
}

export function InventoryIcon(props: Props) {
  return (
    <Outline {...props}>
      <path d="M9 4.5H6.5A1.5 1.5 0 0 0 5 6v13a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V6a1.5 1.5 0 0 0-1.5-1.5H15M9 3.5h6v2.75H9V3.5Zm-.25 9.75 2.25 2.25 4.25-4.5" />
    </Outline>
  );
}

export function ReportsIcon(props: Props) {
  return (
    <Outline {...props}>
      <path d="M4.5 20h15M7 16.5v-5M12 16.5V5M17 16.5V9" />
    </Outline>
  );
}

export function HomeIcon(props: Props) {
  return (
    <Outline {...props}>
      <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />
    </Outline>
  );
}

export function DirectoryIcon(props: Props) {
  return (
    <Outline {...props}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="2" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" />
    </Outline>
  );
}
