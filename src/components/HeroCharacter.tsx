import React, { useCallback, useEffect, useRef, useState } from 'react'

const GREETING_TEXT = "Hello, I'm Sumit!"

interface KissHeart {
  id: number
  dx: number
  dy: number
  scale: number
  rotate: number
}

export default function HeroCharacter() {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const moverRef = useRef<HTMLButtonElement | null>(null)
  const waveArmRef = useRef<SVGGElement | null>(null)
  const pupilsRef = useRef<SVGGElement | null>(null)
  const eyesWrapRef = useRef<SVGGElement | null>(null)
  const kissTimerRef = useRef<number | null>(null)
  const heartIdRef = useRef(0)

  const [typedCount, setTypedCount] = useState(0)
  const [bubbleVisible, setBubbleVisible] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [isKissing, setIsKissing] = useState(false)
  const [hearts, setHearts] = useState<KissHeart[]>([])

  // Track prefers-reduced-motion live
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      setReducedMotion(mq.matches)
      if (mq.matches) {
        setTypedCount(GREETING_TEXT.length)
        setBubbleVisible(true)
      }
    }
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Fade in speech bubble cleanly and type greeting on hero mount
  useEffect(() => {
    if (reducedMotion) {
      setBubbleVisible(true)
      setTypedCount(GREETING_TEXT.length)
      return
    }

    let typeInterval: number | null = null
    const fadeTimer = window.setTimeout(() => {
      setBubbleVisible(true)
      let idx = 0
      typeInterval = window.setInterval(() => {
        idx += 1
        setTypedCount(idx)
        if (idx >= GREETING_TEXT.length && typeInterval !== null) {
          window.clearInterval(typeInterval)
          typeInterval = null
        }
      }, 42)
    }, 200)

    return () => {
      window.clearTimeout(fadeTimer)
      if (typeInterval !== null) window.clearInterval(typeInterval)
    }
  }, [reducedMotion])

  useEffect(() => {
    return () => {
      if (kissTimerRef.current) window.clearTimeout(kissTimerRef.current)
    }
  }, [])

  const triggerKiss = useCallback(() => {
    setIsKissing(true)
    if (kissTimerRef.current) window.clearTimeout(kissTimerRef.current)
    kissTimerRef.current = window.setTimeout(() => {
      setIsKissing(false)
    }, 1050)

    const baseId = ++heartIdRef.current * 10
    const burst: KissHeart[] = [
      { id: baseId + 1, dx: -16, dy: -42, scale: 1.05, rotate: -14 },
      { id: baseId + 2, dx: 12, dy: -56, scale: 0.9, rotate: 16 },
      { id: baseId + 3, dx: 2, dy: -32, scale: 0.72, rotate: 4 },
    ]
    setHearts((prev) => [...prev.slice(-6), ...burst])
    window.setTimeout(() => {
      const ids = new Set(burst.map((b) => b.id))
      setHearts((prev) => prev.filter((h) => !ids.has(h.id)))
    }, 1050)
  }, [])

  // Stable centered 60 FPS waving arm, blink, and subtle cursor pupil tracking
  useEffect(() => {
    const waveEl = waveArmRef.current
    const pupilsEl = pupilsRef.current
    const eyesEl = eyesWrapRef.current
    const moverEl = moverRef.current
    if (!waveEl || !pupilsEl || !eyesEl || !moverEl) return

    if (reducedMotion) {
      waveEl.style.transform = 'rotate(-8deg)'
      pupilsEl.style.transform = 'translate3d(0px, 0px, 0)'
      eyesEl.style.transform = 'scaleY(1)'
      return
    }

    const supportsFinePointer =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(pointer: fine)').matches

    let targetX = 0
    let targetY = 0
    let currentX = 0
    let currentY = 0
    let lastPointerTime = 0
    let hoverBoost = 0
    let targetHover = 0
    let rafId = 0

    const onPointerMove = (e: PointerEvent) => {
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      targetX = Math.max(-1, Math.min(1, (e.clientX - cx) / Math.max(window.innerWidth * 0.4, 220)))
      targetY = Math.max(-1, Math.min(1, (e.clientY - cy) / Math.max(window.innerHeight * 0.4, 200)))
      lastPointerTime = performance.now()
    }

    const onEnter = () => {
      targetHover = 1
    }
    const onLeave = () => {
      targetHover = 0
    }

    if (supportsFinePointer) {
      window.addEventListener('pointermove', onPointerMove, { passive: true })
    }
    moverEl.addEventListener('pointerenter', onEnter)
    moverEl.addEventListener('pointerleave', onLeave)

    const startTime = performance.now()

    const tick = (now: number) => {
      const elapsed = (now - startTime) / 1000

      if (supportsFinePointer && now - lastPointerTime > 2600) {
        targetX *= 0.985
        targetY *= 0.985
      }

      currentX += (targetX - currentX) * 0.08
      currentY += (targetY - currentY) * 0.08
      hoverBoost += (targetHover - hoverBoost) * 0.1

      // Continuous friendly hand wave (stays anchored in one spot)
      const waveSpeed = 5.4 + hoverBoost * 2.2
      const waveAmp = 17 + hoverBoost * 6
      const waveAngle = -6 + Math.sin(elapsed * waveSpeed) * waveAmp

      // Subtle natural blink every ~4.2 seconds
      const blinkCycle = elapsed % 4.2
      const blinkScaleY =
        blinkCycle > 4.02 ? 0.12 + 0.88 * Math.abs((blinkCycle - 4.11) / 0.09) : 1

      // Pupils track cursor direction smoothly
      const eyeX = (currentX * 2.6).toFixed(2)
      const eyeY = (currentY * 2.0).toFixed(2)

      waveEl.style.transform = `rotate(${waveAngle.toFixed(2)}deg)`
      pupilsEl.style.transform = `translate3d(${eyeX}px, ${eyeY}px, 0)`
      eyesEl.style.transform = `scaleY(${Math.min(1, blinkScaleY).toFixed(3)})`

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
      if (supportsFinePointer) {
        window.removeEventListener('pointermove', onPointerMove)
      }
      moverEl.removeEventListener('pointerenter', onEnter)
      moverEl.removeEventListener('pointerleave', onLeave)
    }
  }, [reducedMotion])

  const visibleGreeting = GREETING_TEXT.slice(0, typedCount)
  const isTyping = !reducedMotion && bubbleVisible && typedCount < GREETING_TEXT.length

  return (
    <div
      ref={stageRef}
      className="relative w-full flex flex-col items-center justify-center mb-3.5 sm:mb-4.5 select-none"
    >
      {/* Interactive Prompt Pill Button Above Character */}
      <button
        type="button"
        onClick={triggerKiss}
        className={`mb-2 sm:mb-2.5 inline-flex items-center gap-1.5 font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.14em] px-3 py-1 rounded-full border backdrop-blur-md cursor-pointer transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          isKissing
            ? 'border-pink-400/60 bg-pink-500/15 text-pink-200 shadow-[0_0_18px_rgba(244,114,182,0.35)] scale-95'
            : 'border-accent/35 bg-accent/[0.08] text-accent hover:bg-accent/[0.18] hover:border-accent/65 hover:-translate-y-0.5 shadow-[0_0_16px_rgba(77,163,255,0.2)]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full transition-colors ${
            isKissing ? 'bg-pink-400 shadow-[0_0_8px_#f472b6]' : 'bg-accent shadow-[0_0_8px_#4da3ff] animate-pulse'
          }`}
        />
        <span>Click on me</span>
      </button>

      <button
        ref={moverRef}
        type="button"
        onClick={triggerKiss}
        aria-label="Say hi to Sumit's penguin mascot"
        title="Click on me!"
        className={`relative flex items-center justify-center cursor-pointer bg-transparent border-0 p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 rounded-2xl group transition-transform duration-300 ease-cine ${
          isKissing ? 'scale-[1.06] -translate-y-0.5' : 'hover:scale-[1.03]'
        }`}
      >
        {/* Subtle Electric-Blue Ambient Glow */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 w-[72px] h-[72px] sm:w-[84px] sm:h-[84px] lg:w-[94px] lg:h-[94px] rounded-full blur-xl transition-all duration-300 ${
            isKissing ? 'bg-pink-400/35' : 'bg-accent/25 group-hover:bg-accent/35'
          }`}
        />

        {/* Floating Flying-Kiss Hearts */}
        <span className="pointer-events-none absolute left-[34px] sm:left-[40px] lg:left-[46px] top-1 z-20" aria-hidden="true">
          {hearts.map((h) => (
            <svg
              key={h.id}
              viewBox="0 0 24 24"
              className="absolute w-4 h-4 sm:w-[18px] sm:h-[18px] drop-shadow-[0_0_8px_rgba(244,114,182,0.85)]"
              style={{
                color: '#fb7185',
                animation: reducedMotion ? 'none' : 'kissFloatUp 1s cubic-bezier(0.22, 1, 0.36, 1) forwards',
                ['--kiss-dx' as string]: `${h.dx}px`,
                ['--kiss-dy' as string]: `${h.dy}px`,
                ['--kiss-rot' as string]: `${h.rotate}deg`,
                ['--kiss-scale' as string]: h.scale,
              }}
            >
              <path
                fill="currentColor"
                d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
              />
            </svg>
          ))}
        </span>

        {/* Stationary Waving Penguin Holding "Hi" Card */}
        <div className="relative w-[76px] h-[74px] sm:w-[88px] sm:h-[86px] lg:w-[98px] lg:h-[96px] shrink-0 drop-shadow-[0_0_16px_rgba(77,163,255,0.42)]">
          <svg
            viewBox="0 0 160 156"
            className="w-full h-full overflow-visible"
            role="img"
            aria-label="Cute penguin waving hand and holding Hi banner"
          >
            <defs>
              <linearGradient id="penguinFeather" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#3c4658" />
                <stop offset="100%" stopColor="#262c3a" />
              </linearGradient>
              <linearGradient id="penguinFoot" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffbe3d" />
                <stop offset="100%" stopColor="#f59316" />
              </linearGradient>
            </defs>

            {/* Soft Blue Floor Glow */}
            <ellipse cx="82" cy="144" rx="44" ry="8" fill="rgba(77,163,255,0.22)" />

            {/* Continuously Waving Left Flipper */}
            <g
              ref={waveArmRef}
              style={{ transformOrigin: '48px 94px' }}
              className="will-change-transform"
            >
              <path
                d="M50 96 C30 88, 12 72, 16 61 C19 52, 34 62, 54 81 Z"
                fill="url(#penguinFeather)"
                stroke="#0b1322"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
            </g>

            {/* Plump Body */}
            <ellipse
              cx="82"
              cy="108"
              rx="36"
              ry="34"
              fill="url(#penguinFeather)"
              stroke="#0b1322"
              strokeWidth="3.5"
            />
            <ellipse cx="82" cy="112" rx="25" ry="26" fill="#f2f6ff" />

            {/* Orange Webbed Feet */}
            <path
              d="M58 130 C52 122, 42 126, 44 134 C45 142, 56 146, 65 141 C70 138, 66 130, 58 130 Z"
              fill="url(#penguinFoot)"
              stroke="#0b1322"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <path
              d="M106 130 C112 122, 122 126, 120 134 C119 142, 108 146, 99 141 C94 138, 98 130, 106 130 Z"
              fill="url(#penguinFoot)"
              stroke="#0b1322"
              strokeWidth="3"
              strokeLinejoin="round"
            />

            {/* Head & Top Feather Tuft */}
            <path
              d="M82 19 C77 8, 67 10, 70 20 C60 22, 39 36, 39 62 C39 87, 57 98, 82 98 C107 98, 125 87, 125 62 C125 36, 104 22, 94 20 C97 10, 87 8, 82 19 Z"
              fill="url(#penguinFeather)"
              stroke="#0b1322"
              strokeWidth="3.5"
              strokeLinejoin="round"
            />

            {/* White Face Mask */}
            <path
              d="M82 47 C74 32, 47 34, 47 61 C47 82, 63 92, 82 92 C101 92, 117 82, 117 61 C117 34, 90 32, 82 47 Z"
              fill="#f6f9ff"
            />

            {/* Rosy Cheeks (deeper blush during kiss!) */}
            <ellipse
              cx="57"
              cy="70"
              rx={isKissing ? 6.8 : 5.5}
              ry={isKissing ? 4.0 : 3.2}
              fill={isKissing ? '#fb6f92' : '#ff92a5'}
              opacity={isKissing ? 0.96 : 0.88}
            />
            <ellipse
              cx="107"
              cy="70"
              rx={isKissing ? 6.8 : 5.5}
              ry={isKissing ? 4.0 : 3.2}
              fill={isKissing ? '#fb6f92' : '#ff92a5'}
              opacity={isKissing ? 0.96 : 0.88}
            />

            {/* Eyes: Happy winking / closed eyes when kissing, blinking & tracking otherwise */}
            <g
              ref={eyesWrapRef}
              style={{ transformOrigin: '82px 60px' }}
              className={isKissing ? 'hidden' : 'will-change-transform'}
            >
              <g ref={pupilsRef} className="will-change-transform">
                <circle cx="64" cy="59" r="7.4" fill="#161c26" />
                <circle cx="61.8" cy="56.5" r="2.6" fill="#ffffff" />
                <circle cx="66.2" cy="61.8" r="1.2" fill="#ffffff" opacity="0.85" />

                <circle cx="100" cy="59" r="7.4" fill="#161c26" />
                <circle cx="97.8" cy="56.5" r="2.6" fill="#ffffff" />
                <circle cx="102.2" cy="61.8" r="1.2" fill="#ffffff" opacity="0.85" />
              </g>
            </g>

            {isKissing && (
              <g>
                {/* Happy curved closed eye + playful wink */}
                <path
                  d="M56 60 Q64 51 72 60"
                  fill="none"
                  stroke="#161c26"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                />
                <path
                  d="M92 60 Q100 51 108 60"
                  fill="none"
                  stroke="#161c26"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                />
              </g>
            )}

            {/* Beak: Puckered kiss pose when clicked vs happy smile */}
            {isKissing ? (
              <g>
                <ellipse
                  cx="82"
                  cy="70"
                  rx="6.2"
                  ry="5.2"
                  fill="#ffbe3d"
                  stroke="#0b1322"
                  strokeWidth="2.5"
                />
                <circle cx="82" cy="71" r="2.1" fill="#f43f5e" />
              </g>
            ) : (
              <g>
                <path
                  d="M73 66 Q82 61 91 66 Q89 79 82 80 Q75 79 73 66 Z"
                  fill="#f59316"
                  stroke="#0b1322"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
                <path d="M77 69 Q82 77 87 69 Z" fill="#4b1f16" />
                <ellipse cx="82" cy="73.2" rx="2.7" ry="1.8" fill="#ff7588" />
                <path
                  d="M72.5 66 Q82 60 91.5 66 Q82 70 72.5 66 Z"
                  fill="#ffbe3d"
                  stroke="#0b1322"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
              </g>
            )}

            {/* "Hi" Card Held by Penguin */}
            <g transform="translate(56, 94)">
              <rect
                x="0"
                y="0"
                width="52"
                height="34"
                rx="7"
                fill="#f8fbff"
                stroke="#0b1322"
                strokeWidth="3"
              />
              <rect
                x="2"
                y="2"
                width="48"
                height="30"
                rx="5"
                fill="none"
                stroke="rgba(77,163,255,0.45)"
                strokeWidth="1.2"
              />
              <text
                x="24"
                y="23"
                textAnchor="middle"
                fill="#0b1322"
                fontSize="17"
                fontWeight="700"
                fontFamily="Inter, system-ui, sans-serif"
              >
                Hi
              </text>
            </g>

            {/* Right Holding Flipper */}
            <path
              d="M116 96 C125 103, 124 117, 108 117 C100 117, 98 109, 106 105 C110 103, 113 100, 116 96 Z"
              fill="url(#penguinFeather)"
              stroke="#0b1322"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {/* Minimal Speech Bubble Next to Stationary Character */}
        <div
          className={`relative ml-2 sm:ml-3 px-3 py-1.5 sm:px-3.5 sm:py-1.5 rounded-full border bg-[#071226]/92 backdrop-blur-md transition-all duration-300 ease-cine whitespace-nowrap ${
            isKissing
              ? 'border-pink-400/55 shadow-[0_8px_24px_rgba(0,0,0,0.5),0_0_18px_rgba(244,114,182,0.3)]'
              : 'border-accent/40 shadow-[0_8px_24px_rgba(0,0,0,0.5),0_0_18px_rgba(77,163,255,0.24)]'
          } ${bubbleVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-1.5 scale-95'}`}
        >
          <span
            aria-hidden="true"
            className={`absolute -left-[5px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 bg-[#071226] border-l border-b ${
              isKissing ? 'border-pink-400/55' : 'border-accent/40'
            }`}
          />
          <p className="relative z-[1] text-[12px] sm:text-[13px] font-medium tracking-[0.01em] text-ink">
            <span className="sr-only">{GREETING_TEXT}</span>
            <span aria-hidden="true">
              {isKissing ? 'Mwah! ♥' : visibleGreeting || '\u00A0'}
            </span>
            {!isKissing && isTyping && (
              <span
                aria-hidden="true"
                className="inline-block w-[1.5px] h-[0.95em] ml-0.5 align-middle bg-accent animate-pulse"
              />
            )}
          </p>
        </div>
      </button>
    </div>
  )
}
