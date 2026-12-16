import { Link } from 'react-router-dom';
import { Popover } from '../../shared/ui/Glass';

const ROLE = { STOREKEEPER: 'Storekeeper', MANAGER: 'Manager', ADMIN: 'Administrator' } as const;

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase()).join('') || '?';
}

interface Props {
  name: string;
  email?: string;
  role: keyof typeof ROLE;
  onSignOut: () => void;
}

export function AccountMenu({ name, email, role, onSignOut }: Props) {
  return (
    <Popover label={`Account: ${name}`} triggerClass="avatar" trigger={<span aria-hidden="true">{initials(name)}</span>}>
      <div className="account">
        <span className="avatar avatar-large" aria-hidden="true">{initials(name)}</span>
        <strong>{name}</strong>
        {email && <span className="account-email">{email}</span>}
        <span className="pill pill-neutral">{ROLE[role]}</span>
      </div>
      <Link className="btn account-link" to="/settings">Settings</Link>
      <button type="button" className="btn btn-danger" onClick={onSignOut}>
        Sign out
      </button>
    </Popover>
  );
}
