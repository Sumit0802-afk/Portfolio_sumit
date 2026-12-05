import React from 'react'

interface RollTextProps {
  children: string
  hover?: string
  className?: string
}

/**
 * Text that rolls upward to reveal `hover` (or itself again) when the nearest
 * `.roll-host` ancestor is hovered or focused.
 */
export default function RollText({ children, hover, className = '' }: RollTextProps) {
  return (
    <span className={`roll ${className}`}>
      <span>{children}</span>
      <span aria-hidden="true">{hover ?? children}</span>
    </span>
  )
}

