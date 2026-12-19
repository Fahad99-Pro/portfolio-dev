// App shell: hash routing, header/footer, splash screen, maintenance gate, toasts.
import React, { createContext, useCallback, useContext, useEffect, useState, lazy, Suspense } from 'react';
import Game from './game/Game.jsx';
import { Home, ModeSelect, Stats, HowTo, About } from './pages/Public.jsx';

// Admin dashboard is lazy-loaded so the public game bundle stays small.
const Admin = lazy(() => import('./admin/Admin.jsx'));
import { getSettings, backend } from './services/db.js';
import { CREATOR, GAME_NAME, TAGLINE } from './utils.js';

const ToastContext = createContext(() => {});

export function useToast() {
  return useContext(ToastContext);
}

function parseRoute() {
  // Support legacy hash links while using clean browser paths going forward.
  if (window.location.hash.startsWith('#/')) {
    const legacy = window.location.hash.slice(1);
    window.history.replaceState({}, '', legacy);
  }
  const base = import.meta.env.BASE_URL || '/';
  let path = window.location.pathname || '/';
  if (base !== '/' && path.startsWith(base)) path = `/${path.slice(base.length)}`;
  return { path: path || '/', params: new URLSearchParams(window.location.search) };
}

function Splash() {
  return (
    <div className="splash" role="status" aria-label="Loading">
      <div className="logo-ball" aria-hidden="true">⚽</div>
      <h1>Guess The Footballer</h1>
      <p className="tagline">{TAGLINE}</p>
      <div className="spinner" aria-hidden="true" />
      <p className="creator">Created by <strong>{CREATOR}</strong></p>
    </div>
  );
}

function Header({ route, navigate }) {
  const links = [
    ['/', 'Home'],
    ['/modes', 'Modes'],
    ['/stats', 'Stats'],
    ['/how', 'How to Play'],
    ['/about', 'About'],
  ];
  return (
    <header className="app-header">
      <div className="inner">
        <a className="brand" href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
          <span className="ball" aria-hidden="true">⚽</span>
          <span>Guess The Footballer<small>Created by {CREATOR}</small></span>
        </a>
        <nav className="nav" aria-label="Main">
          {links.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className={route === href || (href !== '/' && route.startsWith(href)) ? 'active' : ''}
              onClick={(e) => { e.preventDefault(); navigate(href); }}
            >
              {label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}

export default function App() {
  const [route, setRoute] = useState(() => parseRoute());
  const [settings, setSettings] = useState(null);
  const [toasts, setToasts] = useState([]);

  const navigate = useCallback((path) => {
    const [pathname, query = ''] = path.split('?');
    const base = import.meta.env.BASE_URL || '/';
    const mountedPath = `${base === '/' ? '' : base.replace(/\/$/, '')}${pathname || '/'}`;
    window.history.pushState({}, '', `${mountedPath}${query ? `?${query}` : ''}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, []);

  const toast = useCallback((text, isError = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, isError }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute());
    window.addEventListener('popstate', onHash);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('popstate', onHash);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  useEffect(() => {
    getSettings().then(setSettings).catch(() => setSettings(null));
  }, [route.path]);

  const { path, params } = route;

  let content;
  if (!settings) {
    content = <Splash />;
  } else if (settings.maintenanceMode && path !== '/admin') {
    content = (
      <div className="card" style={{ textAlign: 'center', maxWidth: 520, margin: '40px auto' }}>
        <div style={{ fontSize: 44 }}>🛠️</div>
        <h2>Under Maintenance</h2>
        <p className="muted">Guess The Footballer is temporarily unavailable. Please check back soon!</p>
        <p className="muted small">Created by {CREATOR}</p>
      </div>
    );
  } else if (path === '/') {
    content = <Home navigate={navigate} settings={settings} toast={toast} />;
  } else if (path === '/modes') {
    content = <ModeSelect navigate={navigate} />;
  } else if (path === '/play/daily') {
    content = <Game mode="daily" navigate={navigate} toast={toast} />;
  } else if (path === '/play/practice') {
    content = <Game mode="practice" navigate={navigate} toast={toast} />;
  } else if (path === '/play/challenge') {
    content = <Game mode="challenge" seed={params.get('seed')} navigate={navigate} toast={toast} />;
  } else if (path === '/stats') {
    content = <Stats navigate={navigate} toast={toast} />;
  } else if (path === '/how') {
    content = <HowTo navigate={navigate} settings={settings} />;
  } else if (path === '/about') {
    content = <About navigate={navigate} />;
  } else if (path === '/admin') {
    content = (
      <Suspense fallback={<div className="skeleton" style={{ height: 240 }} />}>
        <Admin navigate={navigate} toast={toast} />
      </Suspense>
    );
  } else {
    content = (
      <div className="card" style={{ textAlign: 'center' }}>
        <h2>Page not found</h2>
        <button className="btn btn-primary" onClick={() => navigate('/')}>Back to Home</button>
      </div>
    );
  }

  return (
    <ToastContext.Provider value={toast}>
      <Header route={path} navigate={navigate} />
      {backend === 'local' && path !== '/admin' && (
        <div className="demo-ribbon" role="status">
          <span className="demo-pulse" /> Local Demo · Game progress is saved in this browser
        </div>
      )}
      <main className="app-main">{content}</main>
      <footer className="app-footer">
        <div className="creator-line">{GAME_NAME} · Created by {CREATOR}</div>
        <div className="tagline-line">{TAGLINE}</div>
      </footer>
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.isError ? 'error' : ''}`}>{t.text}</div>)}
      </div>
    </ToastContext.Provider>
  );
}
