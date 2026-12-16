import { returnPath, session } from './session';

describe('returnPath', () => {
  it('returns the page the user asked for', () => {
    expect(returnPath({ from: '/documents?status=DRAFT' })).toBe('/documents?status=DRAFT');
  });

  it('falls back to the home page without a usable path', () => {
    expect(returnPath(null)).toBe('/');
    expect(returnPath({})).toBe('/');
    expect(returnPath({ from: '/login' })).toBe('/');
  });

  it('never leaves the app', () => {
    expect(returnPath({ from: '//evil.test/x' })).toBe('/');
    expect(returnPath({ from: 'https://evil.test' })).toBe('/');
    expect(returnPath({ from: '/\\evil.test' })).toBe('/');
  });
});

describe('session expiry', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('remembers that the session ended by itself', () => {
    session.set('t');
    session.expire();
    expect(session.token()).toBeNull();
    expect(session.hasExpired()).toBe(true);
  });

  it('does not claim expiry after a normal sign-out or for a visitor who never signed in', () => {
    session.expire();
    expect(session.hasExpired()).toBe(false);
    session.set('t');
    session.clear();
    expect(session.hasExpired()).toBe(false);
  });

  it('forgets the notice after the next sign-in', () => {
    session.set('t');
    session.expire();
    session.set('t2');
    expect(session.hasExpired()).toBe(false);
  });
});
