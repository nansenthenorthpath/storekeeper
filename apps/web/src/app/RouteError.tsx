import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

export function RouteError() {
  const error = useRouteError();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="state" role="alert">
      <h1>Something went wrong</h1>
      <p>This page could not be shown. Data on the server is safe.</p>
      <button className="btn btn-primary" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}
