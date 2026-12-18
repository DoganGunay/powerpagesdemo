// Kleine set inline SVG-iconen (geen externe dependency nodig).
const paths: Record<string, string> = {
  teams: 'M14 7h5a1 1 0 0 1 1 1v6a4 4 0 0 1-4 4M4 7h9v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7Zm4 3v7M6 10h4M16.5 5.5a2 2 0 1 1 0-.01M10 4.5a2.5 2.5 0 1 1 0-.01',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  x: 'M6 6l12 12M18 6L6 18',
  project: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16',
  kennis: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5v-13ZM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5v-13Z',
  overleg: 'M4 6h12v8H8l-4 3V6ZM16 9h4v8l-3-2h-6v-1',
  samenwerking: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20c0-3 2.7-5 6-5s6 2 6 5M14 15.3c.6-.2 1.3-.3 2-.3 3.3 0 6 2 6 5',
  board: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v13h-4z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4 3.6-6 8-6s8 2 8 6',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01',
  refresh: 'M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6l1-7Z',
  hash: 'M5 9h14M5 15h14M10 4L8 20M16 4l-2 16',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  door: 'M5 21h14M7 21V4h8v17M15 4l3 1v16M11 12h.01',
}

export function Icon({ name, size = 18, className }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={paths[name] ?? paths.info} />
    </svg>
  )
}

export const TYPE_ICON: Record<number, string> = {
  100000000: 'project',
  100000001: 'kennis',
  100000002: 'overleg',
  100000003: 'samenwerking',
}
