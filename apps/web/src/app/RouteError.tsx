import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

export function RouteError() {
  const error = useRouteError();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="state" role="alert">
      <h1>Щось пішло не так</h1>
      <p>Сторінку не вдалося показати. Дані на сервері не постраждали.</p>
      <button className="btn btn-primary" onClick={() => window.location.reload()}>
        Перезавантажити
      </button>
    </div>
  );
}
