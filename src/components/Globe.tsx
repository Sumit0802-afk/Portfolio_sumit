import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

const BALL_RADIUS = 2.85

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(window.WebGLRenderingContext && (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')))
  } catch {
    return false
  }
}

interface TierCounts {
  dense: number
  beacon: number
  rim: number
  dprCap: number
}

function getTierCounts(width: number): TierCounts {
  if (width < 640) {
    // Optimized particle count on mobile for smooth 60fps & lower GPU/battery usage
    return { dense: 2500, beacon: 280, rim: 720, dprCap: 1.75 }
  }
  if (width < 1024) {
    return { dense: 4200, beacon: 400, rim: 1100, dprCap: 2 }
  }
  // Full desktop density (8,350 particles)
  return { dense: 6200, beacon: 550, rim: 1600, dprCap: 2 }
}

export default function Globe() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [supported, setSupported] = useState(true)

  useEffect(() => {
    setSupported(hasWebGL())
  }, [])

  useEffect(() => {
    if (!supported) return
    const canvas = canvasRef.current
    if (!canvas) return

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduced = motionQuery.matches

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      setSupported(false)
      return
    }

    const initialWidth = canvas.clientWidth || window.innerWidth
    const tier = getTierCounts(initialWidth)
    const TOTAL_PARTICLES = tier.dense + tier.beacon + tier.rim
    const pixelRatio = Math.min(window.devicePixelRatio || 1, tier.dprCap)
    renderer.setPixelRatio(pixelRatio)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.set(0, 0, 7.0)

    // Master ball group
    const ballGroup = new THREE.Group()
    scene.add(ballGroup)

    // Deep void core sphere body - occludes back particles so the ball has genuine 3D spherical depth
    const coreGeo = new THREE.SphereGeometry(BALL_RADIUS * 0.985, 48, 48)
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x030705 })
    ballGroup.add(new THREE.Mesh(coreGeo, coreMat))

    // ========================================================
    // 1. MULTI-TIER LUMINOUS PARTICLE SHELL + PHYSICS BUFFERS
    // ========================================================
    const basePositions = new Float32Array(TOTAL_PARTICLES * 3)
    const positions = new Float32Array(TOTAL_PARTICLES * 3)
    const velocities = new Float32Array(TOTAL_PARTICLES * 3)
    const trailVectors = new Float32Array(TOTAL_PARTICLES * 3)
    const colors = new Float32Array(TOTAL_PARTICLES * 3)
    const sizes = new Float32Array(TOTAL_PARTICLES)
    const phases = new Float32Array(TOTAL_PARTICLES)
    const speeds = new Float32Array(TOTAL_PARTICLES)
    const responsiveness = new Float32Array(TOTAL_PARTICLES)
    const energy = new Float32Array(TOTAL_PARTICLES)

    const neonBlue = new THREE.Color('#4da3ff')
    const brightBlue = new THREE.Color('#7cc4ff')
    const azureGlow = new THREE.Color('#1f6feb')
    const deepAzure = new THREE.Color('#1a56c4')
    const richCobalt = new THREE.Color('#174ea6')
    const diamondWhite = new THREE.Color('#ffffff')

    let pIdx = 0

    // A. Dense Luminous Shell
    for (let i = 0; i < tier.dense; i++, pIdx++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const r = BALL_RADIUS * (0.985 + Math.random() * 0.035)

      const x = r * Math.sin(phi) * Math.cos(theta)
      const y = r * Math.sin(phi) * Math.sin(theta)
      const z = r * Math.cos(phi)

      basePositions[pIdx * 3] = x
      basePositions[pIdx * 3 + 1] = y
      basePositions[pIdx * 3 + 2] = z
      positions[pIdx * 3] = x
      positions[pIdx * 3 + 1] = y
      positions[pIdx * 3 + 2] = z

      const roll = Math.random()
      let c: THREE.Color
      if (roll < 0.16) {
        c = diamondWhite
      } else if (roll < 0.65) {
        c = neonBlue.clone().lerp(brightBlue, Math.random() * 0.4)
      } else if (roll < 0.88) {
        c = azureGlow.clone().lerp(deepAzure, Math.random() * 0.3)
      } else {
        c = richCobalt
      }

      colors[pIdx * 3] = c.r
      colors[pIdx * 3 + 1] = c.g
      colors[pIdx * 3 + 2] = c.b

      sizes[pIdx] = roll < 0.16 ? 2.4 : 1.2 + Math.random() * 1.1
      phases[pIdx] = Math.random() * Math.PI * 2
      speeds[pIdx] = 1.5 + Math.random() * 2.5
      responsiveness[pIdx] = 0.72 + Math.random() * 0.56
    }

    // B. Brilliant Pulsar Beacon Nodes
    for (let i = 0; i < tier.beacon; i++, pIdx++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const r = BALL_RADIUS * (0.995 + Math.random() * 0.03)

      const x = r * Math.sin(phi) * Math.cos(theta)
      const y = r * Math.sin(phi) * Math.sin(theta)
      const z = r * Math.cos(phi)

      basePositions[pIdx * 3] = x
      basePositions[pIdx * 3 + 1] = y
      basePositions[pIdx * 3 + 2] = z
      positions[pIdx * 3] = x
      positions[pIdx * 3 + 1] = y
      positions[pIdx * 3 + 2] = z

      const roll = Math.random()
      const c = roll < 0.45 ? diamondWhite : roll < 0.85 ? neonBlue : brightBlue
      colors[pIdx * 3] = c.r
      colors[pIdx * 3 + 1] = c.g
      colors[pIdx * 3 + 2] = c.b

      sizes[pIdx] = 3.2 + Math.random() * 1.8
      phases[pIdx] = Math.random() * Math.PI * 2
      speeds[pIdx] = 2.0 + Math.random() * 3.0
      responsiveness[pIdx] = 0.85 + Math.random() * 0.45
    }

    // C. Ethereal Atmospheric Limb / Rim Corona Particles
    for (let i = 0; i < tier.rim; i++, pIdx++) {
      const theta = Math.random() * Math.PI * 2
      const phi = 0.5 + Math.random() * 1.4
      const r = BALL_RADIUS * (1.0 + Math.random() * 0.05)

      const x = r * Math.sin(phi) * Math.cos(theta)
      const y = r * Math.sin(phi) * Math.sin(theta)
      const z = r * Math.cos(phi)

      basePositions[pIdx * 3] = x
      basePositions[pIdx * 3 + 1] = y
      basePositions[pIdx * 3 + 2] = z
      positions[pIdx * 3] = x
      positions[pIdx * 3 + 1] = y
      positions[pIdx * 3 + 2] = z

      const roll = Math.random()
      const c = roll < 0.35 ? diamondWhite : roll < 0.85 ? neonBlue : azureGlow
      colors[pIdx * 3] = c.r
      colors[pIdx * 3 + 1] = c.g
      colors[pIdx * 3 + 2] = c.b

      sizes[pIdx] = 1.6 + Math.random() * 1.6
      phases[pIdx] = Math.random() * Math.PI * 2
      speeds[pIdx] = 1.8 + Math.random() * 2.0
      responsiveness[pIdx] = 0.78 + Math.random() * 0.52
    }

    const posAttr = new THREE.BufferAttribute(positions, 3)
    posAttr.setUsage(THREE.DynamicDrawUsage)
    const trailAttr = new THREE.BufferAttribute(trailVectors, 3)
    trailAttr.setUsage(THREE.DynamicDrawUsage)
    const energyAttr = new THREE.BufferAttribute(energy, 1)
    energyAttr.setUsage(THREE.DynamicDrawUsage)

    const particleGeo = new THREE.BufferGeometry()
    particleGeo.setAttribute('position', posAttr)
    particleGeo.setAttribute('aTrail', trailAttr)
    particleGeo.setAttribute('aEnergy', energyAttr)
    particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    particleGeo.setAttribute('size', new THREE.BufferAttribute(sizes, 1))
    particleGeo.setAttribute('phase', new THREE.BufferAttribute(phases, 1))
    particleGeo.setAttribute('speed', new THREE.BufferAttribute(speeds, 1))

    // High-performance custom glowing celestial star + velocity-streak shader
    const particleUniforms = {
      uPixelRatio: { value: pixelRatio },
      uTime: { value: 0 },
      uAspect: { value: 1 },
      uSizeScale: { value: 1 },
    }

    const particleMat = new THREE.ShaderMaterial({
      uniforms: particleUniforms,
      vertexShader: `
        attribute float size;
        attribute float phase;
        attribute float speed;
        attribute vec3 aTrail;
        attribute float aEnergy;
        varying vec3 vColor;
        varying float vTwinkle;
        varying vec2 vDir;
        varying float vStretch;
        varying float vEnergy;
        uniform float uPixelRatio;
        uniform float uTime;
        uniform float uAspect;
        uniform float uSizeScale;

        void main() {
          vColor = color;
          vEnergy = aEnergy;

          // Gentle harmonic wave pulsation
          float wave = sin(position.x * 2.2 + uTime * 1.3) * cos(position.y * 2.2 + uTime * 1.1) * 0.022;
          vec3 pos = position * (1.0 + wave);

          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          vec4 clip = projectionMatrix * mv;

          // Project local motion trail into screen space for smooth directional stretching
          vec4 mvNext = modelViewMatrix * vec4(pos + aTrail, 1.0);
          vec4 clipNext = projectionMatrix * mvNext;
          vec2 ndc0 = clip.xy / max(clip.w, 0.0001);
          vec2 ndc1 = clipNext.xy / max(clipNext.w, 0.0001);
          vec2 screenDelta = (ndc1 - ndc0) * vec2(uAspect, 1.0);
          float screenLen = length(screenDelta);

          // Flip Y to match gl_PointCoord orientation (0 at top, 1 at bottom)
          if (screenLen > 0.0001) {
            vDir = normalize(vec2(screenDelta.x, -screenDelta.y));
          } else {
            vDir = vec2(1.0, 0.0);
          }

          float trailMag = length(aTrail);
          vStretch = clamp(trailMag * 0.72, 0.0, 1.0);

          // Living shimmer twinkle + magnetic brightness lift
          vTwinkle = (0.82 + 0.36 * sin(phase + uTime * speed)) * (1.0 + aEnergy * 0.45);

          float pointScale = 1.0 + vStretch * 2.4 + aEnergy * 0.25;
          gl_PointSize = size * uPixelRatio * uSizeScale * (9.2 / -mv.z) * vTwinkle * pointScale;
          gl_Position = clip;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vTwinkle;
        varying vec2 vDir;
        varying float vStretch;
        varying float vEnergy;

        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d;
          float tailFade = 1.0;

          if (vStretch > 0.02) {
            // Oriented capsule SDF for smooth flowing trails along cursor velocity
            float along = dot(p, vDir);
            float tailLen = 0.36 * vStretch;
            float headLen = 0.14 * vStretch;
            float clamped = clamp(along, -tailLen, headLen);
            vec2 closest = vDir * clamped;
            float thickness = mix(1.0, 1.65, vStretch);
            d = length((p - closest) * vec2(1.0)) * thickness;
            // Taper glow smoothly from bright head to fading electric-blue tail
            tailFade = smoothstep(-tailLen - 0.08, headLen + 0.02, along);
            tailFade = mix(1.0, 0.32 + 0.78 * tailFade, vStretch);
          } else {
            d = length(p);
          }

          if (d > 0.5) discard;

          // Double-layer glowing stellar point: white-hot core + electric blue halo
          float core = exp(-d * 6.5);
          float halo = smoothstep(0.5, 0.0, d);
          float alpha = (core * 1.45 + halo * 0.50) * vTwinkle * tailFade;

          vec3 energizeTint = mix(vColor, vec3(0.49, 0.77, 1.0), vEnergy * 0.35);
          vec3 finalColor = mix(energizeTint, vec3(1.0), core * (0.70 + vEnergy * 0.18));

          gl_FragColor = vec4(finalColor, alpha);
        }`,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    const particles = new THREE.Points(particleGeo, particleMat)
    ballGroup.add(particles)

    // ========================================================
    // 2. RADIANT CELESTIAL HORIZON GLOW (SUNRISE AURA)
    // ========================================================
    const glowCanvas = document.createElement('canvas')
    glowCanvas.width = 1024
    glowCanvas.height = 1024
    const gctx = glowCanvas.getContext('2d')!
    const grad = gctx.createRadialGradient(512, 512, 0, 512, 512, 512)
    grad.addColorStop(0.0, 'rgba(77,163,255, 0.45)')
    grad.addColorStop(0.2, 'rgba(124,196,255, 0.30)')
    grad.addColorStop(0.42, 'rgba(31,111,235, 0.18)')
    grad.addColorStop(0.68, 'rgba(26,86,196, 0.05)')
    grad.addColorStop(0.88, 'rgba(77,163,255, 0.008)')
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)')
    gctx.fillStyle = grad
    gctx.fillRect(0, 0, 1024, 1024)

    const glowTex = new THREE.CanvasTexture(glowCanvas)
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const glowSprite = new THREE.Sprite(glowMat)
    glowSprite.scale.set(BALL_RADIUS * 2.45, BALL_RADIUS * 2.45, 1)
    glowSprite.position.set(0, BALL_RADIUS * 0.16, -0.18)
    ballGroup.add(glowSprite)

    // ========================================================
    // 3. RESPONSIVE SIZING & DYNAMIC POSITIONING
    // ========================================================
    let isMobileViewport = initialWidth < 640

    function resize() {
      const { clientWidth, clientHeight } = canvas as HTMLCanvasElement
      if (!clientWidth || !clientHeight) return
      isMobileViewport = clientWidth < 640

      const nextPr = Math.min(window.devicePixelRatio || 1, isMobileViewport ? 1.75 : 2)
      renderer.setPixelRatio(nextPr)
      particleUniforms.uPixelRatio.value = nextPr
      particleUniforms.uAspect.value = clientWidth / clientHeight
      particleUniforms.uSizeScale.value = isMobileViewport ? 1.06 : 1.0

      renderer.setSize(clientWidth, clientHeight, false)
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()

      const vFOV = (camera.fov * Math.PI) / 180
      const visibleHeight = 2 * camera.position.z * Math.tan(vFOV / 2)

      // On mobile, expand the particle dome generously across the full screen width
      // while keeping desktop dimensions untouched.
      const targetDiameterPx = isMobileViewport
        ? Math.max(clientWidth * 1.28, Math.min(clientHeight * 0.84, 560))
        : Math.min(1180, Math.max(520, clientWidth * 0.76))

      const radiusWorld = (targetDiameterPx / clientHeight) * (visibleHeight / 2)
      const apexFraction = isMobileViewport ? 0.30 : 0.40
      const targetApexPixelY = clientHeight * apexFraction
      const targetApexWorldY = (0.5 - targetApexPixelY / clientHeight) * visibleHeight

      ballGroup.position.y = targetApexWorldY - radiusWorld
      const s = radiusWorld / BALL_RADIUS
      ballGroup.scale.set(s, s, s)
    }

    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    window.addEventListener('orientationchange', resize)
    resize()

    // ========================================================
    // 4. INTERACTIVE MOUSE & TOUCH PHYSICS TRACKING
    // ========================================================
    let targetParallaxX = 0
    let targetParallaxY = 0
    let currentParallaxX = 0
    let currentParallaxY = 0

    let pointerActive = false
    let pointerNdcX = 0
    let pointerNdcY = 0
    let lastClientX = 0
    let lastClientY = 0
    let hasLastPointer = false

    const raycaster = new THREE.Raycaster()
    const ndcVec = new THREE.Vector2()
    const planeNormal = new THREE.Vector3(0, 0, 1)
    const planePoint = new THREE.Vector3()
    const spherePlane = new THREE.Plane(planeNormal, 0)
    const worldHit = new THREE.Vector3()
    const localHit = new THREE.Vector3()
    const prevLocalHit = new THREE.Vector3()
    const smoothedLocalVel = new THREE.Vector3()
    const viewDirLocal = new THREE.Vector3()
    const worldCamPos = new THREE.Vector3()
    let hasPrevLocalHit = false
    let anyParticleActive = false

    function updatePointerFromClient(clientX: number, clientY: number) {
      if (reduced) return
      const rect = canvas!.getBoundingClientRect()
      if (!rect.width || !rect.height) return

      const relX = (clientX - rect.left) / rect.width
      const relY = (clientY - rect.top) / rect.height

      // Gentle parallax across hero
      targetParallaxX = (clientX / Math.max(window.innerWidth, 1) - 0.5) * 0.28
      targetParallaxY = (clientY / Math.max(window.innerHeight, 1) - 0.5) * 0.20

      // Activate magnetic field whenever pointer is near/within the hero canvas
      if (relX >= -0.15 && relX <= 1.15 && relY >= -0.15 && relY <= 1.15) {
        pointerActive = true
        pointerNdcX = relX * 2 - 1
        pointerNdcY = -(relY * 2 - 1)
        lastClientX = clientX
        lastClientY = clientY
        hasLastPointer = true
      } else {
        pointerActive = false
        hasPrevLocalHit = false
      }
    }

    function onPointerMove(e: PointerEvent) {
      if (e.pointerType === 'touch') return // Handled smoothly via touch listeners below
      updatePointerFromClient(e.clientX, e.clientY)
    }

    function onPointerLeave() {
      pointerActive = false
      hasLastPointer = false
      hasPrevLocalHit = false
      targetParallaxX = 0
      targetParallaxY = 0
    }

    function onTouchStart(e: TouchEvent) {
      if (reduced || e.touches.length === 0) return
      const touch = e.touches[0]
      hasPrevLocalHit = false
      updatePointerFromClient(touch.clientX, touch.clientY)
    }

    function onTouchMove(e: TouchEvent) {
      if (reduced || e.touches.length === 0) return
      const touch = e.touches[0]
      updatePointerFromClient(touch.clientX, touch.clientY)
    }

    function onTouchEnd() {
      pointerActive = false
      hasLastPointer = false
      hasPrevLocalHit = false
      targetParallaxX = 0
      targetParallaxY = 0
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)
    window.addEventListener('blur', onPointerLeave)
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })

    // ========================================================
    // 5. ANIMATION & FLUID MAGNETIC SPRING SIMULATION LOOP
    // ========================================================
    let raf = 0
    let isIntersecting = true
    let isVisible = !document.hidden
    let last = performance.now()

    function stepPhysics(dt: number) {
      // Map pointer NDC onto a local interaction surface in front of the sphere
      if (pointerActive && hasLastPointer) {
        ballGroup.updateMatrixWorld()
        particles.updateMatrixWorld()
        camera.updateMatrixWorld()

        ndcVec.set(pointerNdcX, pointerNdcY)
        raycaster.setFromCamera(ndcVec, camera)

        // Intersect ray with plane passing through the front hemisphere of the ball
        const scale = Math.max(ballGroup.scale.x, 0.001)
        const centerWorld = ballGroup.position
        const frontPlaneOffset = BALL_RADIUS * 0.55 * scale
        planePoint.set(centerWorld.x, centerWorld.y, centerWorld.z + frontPlaneOffset)
        spherePlane.setFromNormalAndCoplanarPoint(planeNormal, planePoint)

        if (raycaster.ray.intersectPlane(spherePlane, worldHit)) {
          localHit.copy(worldHit)
          particles.worldToLocal(localHit)

          if (hasPrevLocalHit) {
            const instVx = (localHit.x - prevLocalHit.x) / Math.max(dt, 0.008)
            const instVy = (localHit.y - prevLocalHit.y) / Math.max(dt, 0.008)
            const instVz = (localHit.z - prevLocalHit.z) / Math.max(dt, 0.008)

            // Smooth exponential velocity filter to prevent micro-jitter
            const blend = 1 - Math.exp(-dt * 18)
            smoothedLocalVel.x += (instVx - smoothedLocalVel.x) * blend
            smoothedLocalVel.y += (instVy - smoothedLocalVel.y) * blend
            smoothedLocalVel.z += (instVz - smoothedLocalVel.z) * blend
          }
          prevLocalHit.copy(localHit)
          hasPrevLocalHit = true
        }
      } else {
        const decay = Math.exp(-dt * 10)
        smoothedLocalVel.multiplyScalar(decay)
      }

      // Compute camera direction in particle-local space so we favor front-facing dome particles
      worldCamPos.copy(camera.position)
      particles.worldToLocal(worldCamPos)
      viewDirLocal.copy(worldCamPos).normalize()

      const speedMag = Math.min(smoothedLocalVel.length(), 22)
      const baseInfluence = isMobileViewport ? 1.75 : 1.55
      const influenceRadius = baseInfluence + Math.min(speedMag * 0.045, 0.55)
      const influenceRadiusSq = influenceRadius * influenceRadius
      const repelRadius = isMobileViewport ? 0.52 : 0.44
      const repelRadiusSq = repelRadius * repelRadius

      // Spring-damper parameters (smooth, fluid elastic return)
      const springK = 24.0
      const damping = Math.exp(-dt * 6.4)
      const maxDisp = 1.38
      const maxDispSq = maxDisp * maxDisp

      const cx = localHit.x
      const cy = localHit.y
      const cz = localHit.z
      const vxCursor = smoothedLocalVel.x
      const vyCursor = smoothedLocalVel.y
      const vzCursor = smoothedLocalVel.z
      const vdx = viewDirLocal.x
      const vdy = viewDirLocal.y
      const vdz = viewDirLocal.z

      const attractStrength = 14.5 + speedMag * 0.75
      const repelStrength = 28.0
      const dragStrength = 2.15 + Math.min(speedMag * 0.09, 1.1)
      const swirlStrength = 3.2

      let activeNow = false

      for (let i = 0; i < TOTAL_PARTICLES; i++) {
        const i3 = i * 3
        const bx = basePositions[i3]
        const by = basePositions[i3 + 1]
        const bz = basePositions[i3 + 2]

        let px = positions[i3]
        let py = positions[i3 + 1]
        let pz = positions[i3 + 2]

        let vx = velocities[i3]
        let vy = velocities[i3 + 1]
        let vz = velocities[i3 + 2]

        // 1. Elastic spring return toward original rest position
        let ax = (bx - px) * springK
        let ay = (by - py) * springK
        let az = (bz - pz) * springK

        let localEnergy = 0

        // 2. Magnetic attraction, fluid drag, swirl & close repulsion when pointer is active
        if (pointerActive) {
          // Only strongly affect particles on the visible hemisphere facing the camera
          const facing = (px * vdx + py * vdy + pz * vdz) / BALL_RADIUS
          if (facing > -0.25) {
            const dx = cx - px
            const dy = cy - py
            const dz = cz - pz
            const distSq = dx * dx + dy * dy + dz * dz

            if (distSq < influenceRadiusSq && distSq > 1e-6) {
              const dist = Math.sqrt(distSq)
              const invDist = 1 / dist
              const nx = dx * invDist
              const ny = dy * invDist
              const nz = dz * invDist

              const normDist = dist / influenceRadius
              const falloff = (1 - normDist) * (1 - normDist)
              const resp = responsiveness[i]
              const frontWeight = Math.min(1, (facing + 0.25) * 1.15)
              const w = falloff * resp * frontWeight

              localEnergy = Math.min(1, falloff * (0.7 + speedMag * 0.08))

              if (distSq < repelRadiusSq) {
                // Close-range repulsion: particles spread radially away for natural fluid pocket
                const rNorm = 1 - dist / repelRadius
                const rForce = repelStrength * rNorm * rNorm * resp * frontWeight
                ax -= nx * rForce
                ay -= ny * rForce
                az -= nz * rForce
              } else {
                // Magnetic pull toward cursor
                const aForce = attractStrength * w
                ax += nx * aForce
                ay += ny * aForce
                az += nz * aForce
              }

              // Drag effect: fluidly follow cursor velocity
              const dForce = dragStrength * w
              ax += vxCursor * dForce
              ay += vyCursor * dForce
              az += vzCursor * dForce

              // Subtle tangential swirl around view normal for cosmic energy feel
              const sx = vdy * nz - vdz * ny
              const sy = vdz * nx - vdx * nz
              const sz = vdx * ny - vdy * nx
              const sForce = swirlStrength * w
              ax += sx * sForce
              ay += sy * sForce
              az += sz * sForce
            }
          }
        }

        // Integrate velocity with frame-rate-independent exponential damping
        vx = (vx + ax * dt) * damping
        vy = (vy + ay * dt) * damping
        vz = (vz + az * dt) * damping

        px += vx * dt
        py += vy * dt
        pz += vz * dt

        // Softly clamp displacement to keep dome silhouette cohesive
        const dispX = px - bx
        const dispY = py - by
        const dispZ = pz - bz
        const dispSq = dispX * dispX + dispY * dispY + dispZ * dispZ

        if (dispSq > maxDispSq) {
          const scaleBack = maxDisp / Math.sqrt(dispSq)
          px = bx + dispX * scaleBack
          py = by + dispY * scaleBack
          pz = bz + dispZ * scaleBack
        }

        const velSq = vx * vx + vy * vy + vz * vz
        if (dispSq > 1e-6 || velSq > 1e-5 || localEnergy > 0.005) {
          activeNow = true
          positions[i3] = px
          positions[i3 + 1] = py
          positions[i3 + 2] = pz
          velocities[i3] = vx
          velocities[i3 + 1] = vy
          velocities[i3 + 2] = vz

          // Trail vector combines velocity + displacement stretch for fluid tails
          trailVectors[i3] = vx * 0.11 + dispX * 0.25
          trailVectors[i3 + 1] = vy * 0.11 + dispY * 0.25
          trailVectors[i3 + 2] = vz * 0.11 + dispZ * 0.25

          const dispEnergy = Math.min(1, Math.sqrt(dispSq) * 1.15 + Math.sqrt(velSq) * 0.08)
          energy[i] += (Math.max(localEnergy, dispEnergy) - energy[i]) * Math.min(1, dt * 12)
        } else if (energy[i] > 0.002 || Math.abs(trailVectors[i3]) > 1e-4) {
          positions[i3] = bx
          positions[i3 + 1] = by
          positions[i3 + 2] = bz
          velocities[i3] = 0
          velocities[i3 + 1] = 0
          velocities[i3 + 2] = 0
          trailVectors[i3] = 0
          trailVectors[i3 + 1] = 0
          trailVectors[i3 + 2] = 0
          energy[i] = 0
          activeNow = true
        }
      }

      if (activeNow || anyParticleActive) {
        posAttr.needsUpdate = true
        trailAttr.needsUpdate = true
        energyAttr.needsUpdate = true
        anyParticleActive = activeNow
      }
    }

    function animate(now: number) {
      if (!isIntersecting || !isVisible) {
        raf = 0
        return
      }
      raf = requestAnimationFrame(animate)
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now

      particleUniforms.uTime.value = now * 0.001

      if (!reduced) {
        currentParallaxX += (targetParallaxX - currentParallaxX) * 0.045
        currentParallaxY += (targetParallaxY - currentParallaxY) * 0.045

        ballGroup.rotation.x = currentParallaxY
        ballGroup.rotation.y += dt * 0.12 + (currentParallaxX - ballGroup.rotation.y) * 0.03
        particles.rotation.y -= dt * 0.025

        stepPhysics(dt)
      }

      renderer.render(scene, camera)
    }

    function syncLoop() {
      if (reduced) {
        cancelAnimationFrame(raf)
        raf = 0
        renderer.render(scene, camera)
        return
      }
      if (isIntersecting && isVisible && !raf) {
        last = performance.now()
        raf = requestAnimationFrame(animate)
      } else if ((!isIntersecting || !isVisible) && raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }

    const io = new IntersectionObserver(([entry]) => {
      isIntersecting = entry.isIntersecting
      syncLoop()
    })
    io.observe(canvas)

    function onVisibilityChange() {
      isVisible = !document.hidden
      if (!isVisible) {
        onPointerLeave()
      }
      syncLoop()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    function onMotionChange(e: MediaQueryListEvent) {
      reduced = e.matches
      if (reduced) {
        pointerActive = false
        for (let i = 0; i < TOTAL_PARTICLES * 3; i++) {
          positions[i] = basePositions[i]
          velocities[i] = 0
          trailVectors[i] = 0
        }
        energy.fill(0)
        posAttr.needsUpdate = true
        trailAttr.needsUpdate = true
        energyAttr.needsUpdate = true
      }
      syncLoop()
    }
    motionQuery.addEventListener('change', onMotionChange)

    syncLoop()

    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      motionQuery.removeEventListener('change', onMotionChange)
      window.removeEventListener('orientationchange', resize)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('mouseleave', onPointerLeave)
      window.removeEventListener('blur', onPointerLeave)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      particleGeo.dispose()
      particleMat.dispose()
      coreGeo.dispose()
      coreMat.dispose()
      glowTex.dispose()
      glowMat.dispose()
      renderer.dispose()
    }
  }, [supported])

  if (!supported) {
    return <div className="globe-wrap globe-fallback" aria-hidden="true" />
  }

  return (
    <div className="globe-wrap" aria-hidden="true">
      <canvas ref={canvasRef} className="globe-canvas" />
    </div>
  )
}
