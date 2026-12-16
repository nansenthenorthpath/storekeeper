import { Brand } from '../../shared/ui/Brand';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { api, call } from '../../shared/api-client/client';
import { returnPath, session } from '../../shared/lib/session';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { DemoLogin } from './DemoLogin';
import { useToken } from './use-session';

const schema = z.object({
  email: z.string().trim().email('Invalid email'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

export function LoginPage() {
  const token = useToken();
  const { state } = useLocation();
  usePageTitle('Sign in');
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });
  const login = useMutation({
    mutationFn: (values: Values) => call(api.POST('/api/auth/login', { body: values })),
    onSuccess: (result) => session.set(result.accessToken),
  });
  if (token) return <Navigate to={returnPath(state)} replace />;
  const { errors } = form.formState;
  return (
    <div className="login">
      <div className="login-stack">
      <form className="panel" onSubmit={form.handleSubmit((values) => login.mutate(values))} noValidate>
        <div className="login-brand">
          <h1><Brand size="hero" /></h1>
          <p>Warehouse stock, under control.</p>
        </div>
        {session.hasExpired() && !login.error && (
          <div className="banner banner-warn" role="status">Your session ended. Sign in again and you will return to the same page.</div>
        )}
        <ErrorBanner error={login.error} />
        <label className="field">
          Email
          <input type="email" autoComplete="username" autoFocus {...form.register('email')} aria-invalid={Boolean(errors.email)} />
          {errors.email && <span className="line-message">{errors.email.message}</span>}
        </label>
        <label className="field">
          Password
          <input type="password" autoComplete="current-password" {...form.register('password')} aria-invalid={Boolean(errors.password)} />
          {errors.password && <span className="line-message">{errors.password.message}</span>}
        </label>
        <button className="btn btn-primary" type="submit" disabled={login.isPending}>
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <DemoLogin />
      </div>
    </div>
  );
}
