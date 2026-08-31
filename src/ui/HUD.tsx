import { useEffect, useRef, useState } from 'react'
import { STATIONS, WEAPONS } from '../game/defs'
import { getWorld, hasWorld } from '../game/world/runtime'
import { nearestEnterableVehicle } from '../game/systems/player'
import { markerAt } from '../game/systems/missions'
import { useGame } from '../game/state'
import { renderMap, renderMinimapRing } from './mapDraw'

const MINIMAP_SIZE = 210

function Minimap() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ringRef = useRef<HTMLCanvasElement>(null)
  const wanted = useGame((s) => s.wanted)

  useEffect(() => {
    let raf = 0
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const canvas = canvasRef.current
    const ring = ringRef.current
    if (!canvas || !ring) return
    for (const c of [canvas, ring]) {
      c.width = MINIMAP_SIZE * dpr
      c.height = MINIMAP_SIZE * dpr
    }
    const ctx = canvas.getContext('2d')
    const rctx = ring.getContext('2d')
    if (!ctx || !rctx) return
    ctx.scale(dpr, dpr)
    rctx.scale(dpr, dpr)

    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (!hasWorld()) return
      const w = getWorld()
      const veh = w.player.inVehicle >= 0 ? w.vehicles[w.player.inVehicle] : null
      const heading = veh ? veh.heading : w.cam.yaw
      renderMap(ctx, w, {
        cx: w.player.x,
        cz: w.player.z,
        scale: veh ? 0.62 : 0.95,
        rotation: heading,
        size: MINIMAP_SIZE,
        round: true,
      })
      rctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE)
      renderMinimapRing(rctx, MINIMAP_SIZE, w.wanted)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [wanted])

  return (
    <div className="minimap-wrap">
      <canvas ref={canvasRef} className="minimap" style={{ width: MINIMAP_SIZE, height: MINIMAP_SIZE }} />
      <canvas
        ref={ringRef}
        className="minimap-ring"
        style={{ width: MINIMAP_SIZE, height: MINIMAP_SIZE, position: 'absolute', inset: 0 }}
      />
    </div>
  )
}

function Crosshair({ spread }: { spread: number }) {
  const gap = 5 + spread * 22
  const len = 7
  const th = 2
  const arms = [
    { left: -th / 2, top: -gap - len, width: th, height: len },
    { left: -th / 2, top: gap, width: th, height: len },
    { left: -gap - len, top: -th / 2, width: len, height: th },
    { left: gap, top: -th / 2, width: len, height: th },
  ]
  return (
    <div className="crosshair">
      {arms.map((a, i) => (
        <i key={i} style={a} />
      ))}
      <i style={{ left: -1, top: -1, width: 2, height: 2, borderRadius: 2 }} />
    </div>
  )
}

export function HUD() {
  const s = useGame()
  const [hint, setHint] = useState('')
  const [aiming, setAiming] = useState(false)
  const [spread, setSpread] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      if (!hasWorld()) return
      const w = getWorld()
      const p = w.player
      setAiming(p.aiming)
      setSpread(p.aiming ? 0.15 : Math.min(1, 0.35 + p.recoil * 0.3))

      if (p.inVehicle >= 0) {
        setHint('')
        return
      }
      const m = markerAt(w, p.x, p.z)
      if (m) {
        setHint(m.kind === 'mission' ? `Start mission: ${m.label}` : `Start challenge: ${m.label}`)
        return
      }
      const v = nearestEnterableVehicle(w)
      setHint(v >= 0 ? 'ENTER_VEHICLE' : '')
    }, 130)
    return () => clearInterval(id)
  }, [])

  if (s.screen !== 'playing') return null

  if (s.photoMode) {
    return (
      <div className="hud">
        <div className="photo-frame" />
        <div className="hint">
          <kbd>WASD</kbd> fly · <kbd>Space</kbd>/<kbd>Ctrl</kbd> up-down · <kbd>Shift</kbd> fast ·{' '}
          <kbd>P</kbd> exit photo mode
        </div>
      </div>
    )
  }

  const weapon = WEAPONS[s.weapon]
  const health = Math.max(0, Math.min(1, s.health / 100))
  const armor = Math.max(0, Math.min(1, s.armor / 100))
  const hurt = health < 0.4 ? (0.4 - health) / 0.4 : 0
  const station = STATIONS[s.radio]

  return (
    <div className="hud" style={{ transform: `scale(${s.settings.hudScale})` }}>
      {hurt > 0 && <div className="damage-vignette" style={{ opacity: hurt * 0.85 }} />}

      <div className="hud-corner tl">
        <div className="chip money">${s.money.toLocaleString()}</div>
        <div className="chip">
          <div className="district">{s.district}</div>
          <div className="clockline">
            <span>{s.clockLabel}</span>
            <span>{s.weatherLabel}</span>
            <span>{s.sigils}/{s.totalSigils} sigils</span>
          </div>
        </div>
      </div>

      <div className="hud-corner tr">
        <div className="stars">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className={`star ${i < s.wanted ? 'on' : ''}`}>
              ★
            </span>
          ))}
        </div>
        {s.radio > 0 && (
          <div className="chip radio-banner">
            <span className="radio-dot" style={{ background: `hsl(${station.hue} 90% 60%)` }} />
            <div>
              <div className="radio-name">{station.name}</div>
              <div className="radio-track">{s.radioTrack || station.tag}</div>
            </div>
          </div>
        )}
      </div>

      {s.objective && (
        <div className="hud-corner tc">
          <div className="chip objective">
            <div className="obj-name">{s.missionName || 'Objective'}</div>
            <div className="obj-label">{s.objective}</div>
            {s.objectiveSub && <div className="obj-sub">{s.objectiveSub}</div>}
            {s.objectiveTimer > 0 && (
              <div className={`obj-timer ${s.objectiveTimer < 15 ? 'urgent' : ''}`}>
                {Math.floor(s.objectiveTimer / 60)}:{String(Math.floor(s.objectiveTimer % 60)).padStart(2, '0')}
              </div>
            )}
          </div>
        </div>
      )}

      {s.settings.showMinimap && (
        <div className="hud-corner bl">
          <Minimap />
          <div className="bars">
            <div className="bar health">
              <div style={{ width: `${health * 100}%` }} />
            </div>
            {armor > 0 && (
              <div className="bar armor">
                <div style={{ width: `${armor * 100}%` }} />
              </div>
            )}
          </div>
        </div>
      )}

      <div className="hud-corner br">
        {s.inVehicle && (
          <div className="chip speedo">
            <span className="speed-val">{Math.round(s.speedKph)}</span>
            <span className="speed-unit">KM/H</span>
            {s.flying ? (
              <span className="gear">{Math.round(s.altitude)} m</span>
            ) : (
              <span className="gear">G{s.gear}</span>
            )}
          </div>
        )}
        <div className="chip weapon-card">
          <span className="weapon-icon">{weapon.icon}</span>
          <div>
            <div className="weapon-name">{weapon.name}</div>
            <div className="weapon-ammo">
              {s.clip < 0 ? '∞' : s.clip}
              {s.ammo >= 0 && <small> / {s.ammo}</small>}
            </div>
          </div>
        </div>
      </div>

      {!s.inVehicle && <Crosshair spread={aiming ? 0.05 : spread * 0.5} />}

      <div className="notifications">
        {s.notifications.map((n) => (
          <div key={n.id} className={`notif ${n.kind}`}>
            <div className="n-title">{n.title}</div>
            {n.body && <div className="n-body">{n.body}</div>}
          </div>
        ))}
      </div>

      {s.subtitle && (
        <div className="subtitle">
          <b>{s.subtitleSpeaker}:</b> {s.subtitle}
        </div>
      )}

      {hint && (
        <div className="hint">
          {hint === 'ENTER_VEHICLE' ? (
            <>
              <kbd>F</kbd> enter vehicle
            </>
          ) : (
            hint
          )}
        </div>
      )}

      <div className="fpsline">{s.fps} fps</div>
    </div>
  )
}
