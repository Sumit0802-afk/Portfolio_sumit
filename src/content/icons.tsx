import React from 'react'

// Line icons the admin can pick for the "What I do" and "Currently exploring"
// cards. Each is the inner markup of a 24x24 stroked SVG.
export const CARD_ICONS: Record<string, { label: string; svg: React.ReactNode }> = {
  code: { label: 'Code', svg: <path d="M8 9l-4 3 4 3M16 9l4 3-4 3M13 6l-2 12" /> },
  chart: { label: 'Chart', svg: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
  terminal: {
    label: 'Terminal',
    svg: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 9l3 3-3 3M13 15h4" />
      </>
    ),
  },
  bulb: {
    label: 'Idea',
    svg: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.46 1.1 1.2 1.1 2.2h5a2.8 2.8 0 0 1 1.1-2.2A6 6 0 0 0 12 3Z" />,
  },
  blocks: {
    label: 'System design',
    svg: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
        <path d="M10 6.5h4.5a3 3 0 0 1 3 3V14" />
      </>
    ),
  },
  search: {
    label: 'Search / data',
    svg: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.9-3.9M8 13l2-3 2 2 2-3" />
      </>
    ),
  },
  server: {
    label: 'Server',
    svg: (
      <>
        <rect x="3" y="4" width="18" height="6" rx="1.5" />
        <rect x="3" y="14" width="18" height="6" rx="1.5" />
        <path d="M7 7h.01M7 17h.01" />
      </>
    ),
  },
  pen: { label: 'Design / pen', svg: <path d="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5zM2 2l7.586 7.586M11 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" /> },
  star: { label: 'Star', svg: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3z" /> },
}

export function CardIcon({ name }: { name: string }) {
  return <>{(CARD_ICONS[name] ?? CARD_ICONS.star).svg}</>
}
