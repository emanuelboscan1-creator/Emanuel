import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Registra el service worker para que la app se pueda instalar y abra sin conexión.
// Además busca versiones nuevas: cuando hay una, la activa y recarga una sola vez
// para que en el teléfono se vean los cambios y no la copia guardada.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void (async () => {
      try {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const registration = await navigator.serviceWorker.register('/sw.js', {
          updateViaCache: 'none',
        });

        let reloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          // En la primera instalación no hace falta recargar.
          if (!hadController || reloading) return;
          reloading = true;
          window.location.reload();
        });

        // Busca una versión nueva ahora y cada vez que se vuelve a la app.
        void registration.update();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registration.update();
        });
        window.setInterval(() => void registration.update(), 15 * 60 * 1000);
      } catch {
        /* si falla, la web sigue funcionando normal */
      }
    })();
  });
}
