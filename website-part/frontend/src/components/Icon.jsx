const paths = {
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  dice: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM8 8h.1M16 8h.1M12 12h.1M8 16h.1M16 16h.1',
  target: 'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
  map: 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15m6-12v15',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm2-3v6m10-6v6M3 11h18M7 15h2m4 0h3',
  folder: 'M2 7q0-3 2-3h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2zM2 10h20',
  file: 'M14 2H5v20h14V7zM14 2v6h5m-10 5h6m-6 4h4',
  mail: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM3 7l9 6 9-6',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4.5 21v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2',
  monitor: 'M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM12 17v4m-4 0h8',
  terminal: 'm4 5 7 7-7 7m9-1h7',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm1 0V7a5 5 0 0 1 10 0v3m-5 4v3',
  chat: 'M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.8L3 21l1.5-5A9 9 0 1 1 21 11ZM8 11h.1m4 0h.1m4 0h.1',
  shield: 'M12 2a16 16 0 0 0 8 3v6q0 7-8 11-8-4-8-11V5a16 16 0 0 0 8-3Zm-3 9 2 2 4-4',
  link: 'M10 13a5 5 0 0 0 7 .1l3-3a4.5 4.5 0 0 0-6.4-6.4l-2 2M14 11a5 5 0 0 0-7-.1l-3 3a4.5 4.5 0 0 0 6.4 6.4l2-2',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  down: 'm6 9 6 6 6-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  external: 'M6 18 18 6M7 6h11v11',
  menu: 'M3 5h18M3 12h18M3 19h18',
  sidebar: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM9 3v18',
  logout: 'M10 3H5q-2 0-2 2v14q0 2 2 2h5m0-9h11m-5-5 5 5-5 5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
};

export function Icon({ name, size = 18, className = '' }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

export function Brand({ onClick }) {
  return (
    <a className="nav-brand" href="/index.html" onClick={onClick} aria-label="LiuLianBot">
      <img src="/img/icon-192.png" width="34" height="34" alt="" />
      <strong className="nav-brand-text">LiuLian<span>Bot</span></strong>
    </a>
  );
}
