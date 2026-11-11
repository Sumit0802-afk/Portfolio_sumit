import React, { useEffect, useState } from 'react'

interface ScrollIndicatorProps {
  targetId?: string
}

export default function ScrollIndicator({ targetId = 'selected-work' }: ScrollIndicatorProps) {
  const [isVisible, setIsVisible] = useState(true)

  useEffect(() => {
    const handleScroll = () => {
      // Hide once the user starts scrolling
      if (window.scrollY > 20) {
        setIsVisible(false)
      } else {
        setIsVisible(true)
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()

    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    const targetElement = document.getElementById(targetId)
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth' })
    }
  }

  return (
    <div
      className={`relative z-[1] pt-3 sm:pt-1 flex flex-col items-center transition-all duration-500 ease-out ${
        isVisible ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-2 pointer-events-none'
      }`}
      aria-hidden={!isVisible}
    >
      <a
        href={`#${targetId}`}
        onClick={handleClick}
        tabIndex={isVisible ? 0 : -1}
        className="group flex flex-col items-center gap-1.5 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 rounded-lg p-2 transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
        aria-label="Scroll down to explore"
      >
        <span className="font-mono text-[10px] sm:text-[11px] tracking-[0.2em] sm:tracking-[0.24em] uppercase text-accent/85 group-hover:text-accent transition-colors duration-200 drop-shadow-[0_0_8px_rgba(77,163,255,0.55)]">
          SCROLL DOWN TO EXPLORE
        </span>
        <div className="text-accent drop-shadow-[0_0_8px_rgba(77,163,255,0.7)] group-hover:drop-shadow-[0_0_12px_rgba(77,163,255,0.95)] animate-smooth-bounce">
          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4 sm:w-4.5 sm:h-4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 4v14" />
            <path d="m18 12-6 6-6-6" />
          </svg>
        </div>
      </a>
    </div>
  )
}

