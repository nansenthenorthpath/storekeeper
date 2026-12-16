import { errorText } from '../api-client/error-text';

export function ErrorBanner({ error, failed }: { error: unknown; failed?: string }) {
  if (!error) return null;
  return (
    <div className="banner banner-error" role="alert">
      {errorText(error, failed)}
    </div>
  );
}
