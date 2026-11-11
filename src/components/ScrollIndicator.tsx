import React, { useEffect, useState } from 'react'

interface ScrollIndicatorProps {
  targetId?: string
  text?: string
  isScrolled?: boolean
  scrollThreshold?: number
  className?: string
}

export default function ScrollIndicator({
  targetId = 'selected-work',
  text = 'SCROLL DOWN TO EXPLORE',
  isScrolled,
  scrollThreshold = 45,
  className = '',
}: ScrollIndicatorProps) {
  const [internalVisible, setInternalVisible] = useState(true)

  useEffect(() => {
    if (isScrolled !== undefined) return

    const handleScroll = () => {
      // Hide once the user starts scrolling
      if (window.scrollY > scrollThreshold) {
        setInternalVisible(false)
      } else {
        setInternalVisible(true)
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()

    return () => window.removeEventListener('scroll', handleScroll)
  }, [isScrolled, scrollThreshold])

  const isVisible = isScrolled !== undefined ? !isScrolled : internalVisible

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    const targetElement = document.getElementById(targetId)
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth' })
    }
  }

  return (
    <div
      className={`relative z-[2] flex flex-col items-center transition-all duration-500 ease-out ${
        isVisible ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-2 pointer-events-none'
      } ${className}`}
      aria-hidden={!isVisible}
    >
      <a
        href={`#${targetId}`}
        onClick={handleClick}
        tabIndex={isVisible ? 0 : -1}
        className="group inline-flex items-center gap-2.5 px-4.5 py-2 sm:px-5 sm:py-2.5 rounded-full border border-accent/35 bg-accent/[0.08] hover:bg-accent/[0.18] hover:border-accent/60 backdrop-blur-md shadow-[0_0_20px_rgba(77,163,255,0.22)] hover:shadow-[0_0_28px_rgba(77,163,255,0.5)] transition-all duration-300 cursor-pointer select-none active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={text}
      >
        <span className="font-mono text-[10px] sm:text-[11.5px] tracking-[0.18em] sm:tracking-[0.22em] uppercase text-accent/90 group-hover:text-white transition-colors font-medium drop-shadow-[0_0_6px_rgba(77,163,255,0.5)]">
          {text}
        </span>
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-accent/20 border border-accent/40 text-accent group-hover:text-white group-hover:border-accent/70 shadow-[0_0_10px_rgba(77,163,255,0.4)] animate-smooth-bounce">
          <svg
            viewBox="0 0 24 24"
            className="w-3 h-3 drop-shadow-[0_0_6px_#4da3ff]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 4v14" />
            <path d="m18 12-6 6-6-6" />
          </svg>
        </span>
      </a>
    </div>
  )
}
