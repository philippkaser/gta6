import { useEffect, useRef, useState } from 'react'
import { ACTIVITIES, MISSIONS, STATIONS, VEHICLES, WEAPONS } from '../game/defs'
import { getWorld, hasWorld } from '../game/world/runtime'
import { useGame, type Settings } from '../game/state'
import { renderMap } from './mapDraw'
import { setStation, sfx } from '../game/audio'

/* ------------------------------------------------------------------ title */

export function TitleScreen({ onStart }: { onStart: () => void }) {
  const worldReady = useGame((s) => s.ready)
  const shadersReady = useGame((s) => s.shadersReady)
  const progress = useGame((s) => s.loadProgress)
  const setScreen = useGame((s) => s.setScreen)
  const ready = worldReady && shadersReady

  return (
    <div className="screen">
      <div className="title-screen">
        <h1 className="title-mark">NEON HORIZON</h1>
        <div className="title-sub">Vice Coast</div>
        <p className="title-blurb">
          A living coastal city of 30-odd districts, generated street by street — traffic that obeys its own
          signals, crowds that scatter when you draw, a police force that escalates, twelve story missions,
          seven challenge modes and sixty neon sigils hidden in the grid. Everything you see and hear is
          generated at runtime.
        </p>

        {!ready ? (
          <div className="loading">
            <div style={{ color: 'var(--text-dim)', fontSize: 13, letterSpacing: '0.2em' }}>
              {worldReady ? 'COMPILING SHADERS…' : 'BUILDING THE CITY…'}
            </div>
            <div className="loadbar">
              <div style={{ width: `${Math.round((worldReady ? 0.8 : progress * 0.8) * 100)}%` }} />
            </div>
          </div>
        ) : (
          <div className="btn-row">
            <button className="btn primary" onClick={onStart}>
              Enter the city
            </button>
            <button className="btn ghost" onClick={() => setScreen('controls')}>
              Controls
            </button>
          </div>
        )}

        <div style={{ marginTop: 34, color: 'var(--text-dim)', fontSize: 12, letterSpacing: '0.14em' }}>
          BUN · VITE · REACT THREE FIBER · WEBGL2 · WEB AUDIO
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------- map */

function BigMap() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState(0.32)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !hasWorld()) return
    const size = Math.min(720, window.innerWidth * 0.7)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = size * dpr
    canvas.height = size * dpr
    canvas.style.width = `${size}px`
    canvas.style.height = `${size}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    const w = getWorld()
    renderMap(ctx, w, {
      cx: zoom < 0.3 ? 0 : w.player.x,
      cz: zoom < 0.3 ? 0 : w.player.z,
      scale: (size / 2432) * (zoom / 0.32),
      rotation: 0,
      size,
      round: false,
    })
  }, [zoom])

  return (
    <div>
      <canvas ref={canvasRef} className="bigmap" />
      <div className="btn-row" style={{ marginTop: 14, justifyContent: 'flex-start' }}>
        <button className="btn ghost" onClick={() => setZoom((z) => Math.max(0.28, z / 1.5))}>
          −
        </button>
        <button className="btn ghost" onClick={() => setZoom((z) => Math.min(2.4, z * 1.5))}>
          +
        </button>
        <span style={{ alignSelf: 'center', color: 'var(--text-dim)', fontSize: 12 }}>
          {zoom < 0.3 ? 'Whole island' : 'Centred on you'}
        </span>
      </div>
      <div className="map-legend">
        <span><i style={{ background: '#ff2d9b' }} /> Mission</span>
        <span><i style={{ background: '#7dff9a' }} /> Challenge</span>
        <span><i style={{ background: '#ffd93d' }} /> Objective</span>
        <span><i style={{ background: '#ff40d0' }} /> Neon sigil</span>
        <span><i style={{ background: '#4aa8ff' }} /> Police</span>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- missions */

function MissionList() {
  const completed = useGame((s) => s.completed)
  const arcs = [...new Set(MISSIONS.map((m) => m.arc))]

  return (
    <div>
      {arcs.map((arc) => (
        <div key={arc} style={{ marginBottom: 24 }}>
          <h3 style={{ fontSize: 14, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--neon-cyan)' }}>
            {arc}
          </h3>
          <div className="grid2">
            {MISSIONS.filter((m) => m.arc === arc).map((m) => {
              const done = completed.includes(m.id)
              const locked = !!m.requires && !completed.includes(m.requires)
              return (
                <div key={m.id} className={`card ${done ? 'done' : ''} ${locked ? 'locked' : ''}`}>
                  <h4>{m.name}</h4>
                  <p>{locked ? 'Locked — finish the previous job first.' : m.brief}</p>
                  <div className="tagrow">
                    <span>${m.payout.toLocaleString()}</span>
                    <span>{m.stages.length} stages</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}

      <h3 style={{ fontSize: 14, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--neon-lime)' }}>
        Challenges
      </h3>
      <div className="grid2">
        {ACTIVITIES.map((a) => (
          <div key={a.id} className="card">
            <h4>{a.name}</h4>
            <p>{a.desc}</p>
            <div className="tagrow">
              <span>${a.reward.toLocaleString()}</span>
              <span>{a.kind}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ stats */

function StatsPanel() {
  const money = useGame((s) => s.money)
  const completed = useGame((s) => s.completed)
  const sigils = useGame((s) => s.sigils)
  const stats = hasWorld() ? getWorld().stats : null
  if (!stats) return null

  const rows: [string, string][] = [
    ['Money', `$${money.toLocaleString()}`],
    ['Missions done', `${completed.length}/${MISSIONS.length}`],
    ['Sigils found', `${sigils}/60`],
    ['Takedowns', `${stats.kills}`],
    ['Officers down', `${stats.copsKilled}`],
    ['Vehicles wrecked', `${stats.vehiclesDestroyed}`],
    ['Distance driven', `${(stats.distance / 1000).toFixed(2)} km`],
    ['Top speed', `${Math.round(stats.topSpeed)} km/h`],
    ['Best jump', `${stats.bestAir.toFixed(1)} m`],
    ['Stunts landed', `${stats.stuntsLanded}`],
    ['Shots fired', `${stats.shotsFired}`],
    ['Accuracy', `${stats.shotsFired ? Math.round((stats.hits / stats.shotsFired) * 100) : 0}%`],
    ['Wasted', `${stats.deaths}`],
    ['Busted', `${stats.busts}`],
  ]

  return (
    <div className="stat-grid">
      {rows.map(([k, v]) => (
        <div className="stat" key={k}>
          <div className="k">{k}</div>
          <div className="v">{v}</div>
        </div>
      ))}
    </div>
  )
}

/* --------------------------------------------------------------- settings */

function SettingsPanel() {
  const settings = useGame((s) => s.settings)
  const update = useGame((s) => s.updateSettings)
  const radio = useGame((s) => s.radio)

  const seg = <K extends keyof Settings>(key: K, options: Settings[K][], labels?: string[]) => (
    <div className="seg">
      {options.map((o, i) => (
        <button
          key={String(o)}
          className={settings[key] === o ? 'on' : ''}
          onClick={() => {
            update({ [key]: o } as Partial<Settings>)
            sfx.uiClick()
          }}
        >
          {labels?.[i] ?? String(o)}
        </button>
      ))}
    </div>
  )

  const slider = <K extends keyof Settings>(key: K, min: number, max: number, step: number) => (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={settings[key] as number}
      onChange={(e) => update({ [key]: parseFloat(e.target.value) } as Partial<Settings>)}
    />
  )

  return (
    <div>
      <div className="setting">
        <div>
          <label>Graphics quality</label>
          <div className="desc">Shadow resolution, anti-aliasing and post effects.</div>
        </div>
        {seg('quality', ['low', 'medium', 'high', 'ultra'], ['Low', 'Medium', 'High', 'Ultra'])}
      </div>
      <div className="setting">
        <div>
          <label>Bloom</label>
          <div className="desc">Neon glow. Costs a few frames.</div>
        </div>
        {seg('bloom', [true, false], ['On', 'Off'])}
      </div>
      <div className="setting">
        <div>
          <label>Volumetric lights</label>
          <div className="desc">Headlight and searchlight beams in the air.</div>
        </div>
        {seg('volumetricLights', [true, false], ['On', 'Off'])}
      </div>
      <div className="setting">
        <div>
          <label>Field of view — {settings.fov}°</label>
        </div>
        {slider('fov', 55, 100, 1)}
      </div>
      <div className="setting">
        <div>
          <label>Mouse sensitivity — {settings.sensitivity.toFixed(2)}×</label>
        </div>
        {slider('sensitivity', 0.2, 3, 0.05)}
      </div>
      <div className="setting">
        <div>
          <label>Invert vertical look</label>
        </div>
        {seg('invertY', [false, true], ['Off', 'On'])}
      </div>
      <div className="setting">
        <div>
          <label>Minimap</label>
        </div>
        {seg('showMinimap', [true, false], ['On', 'Off'])}
      </div>
      <div className="setting">
        <div>
          <label>HUD scale — {settings.hudScale.toFixed(2)}×</label>
        </div>
        {slider('hudScale', 0.7, 1.4, 0.05)}
      </div>
      <div className="setting">
        <div>
          <label>Master volume — {Math.round(settings.masterVolume * 100)}%</label>
        </div>
        {slider('masterVolume', 0, 1, 0.02)}
      </div>
      <div className="setting">
        <div>
          <label>Radio volume — {Math.round(settings.musicVolume * 100)}%</label>
        </div>
        {slider('musicVolume', 0, 1, 0.02)}
      </div>
      <div className="setting">
        <div>
          <label>Effects volume — {Math.round(settings.sfxVolume * 100)}%</label>
        </div>
        {slider('sfxVolume', 0, 1, 0.02)}
      </div>

      <h3 style={{ fontSize: 13, letterSpacing: '0.2em', textTransform: 'uppercase', marginTop: 26 }}>
        Radio station
      </h3>
      <div className="grid2">
        {STATIONS.map((st, i) => (
          <div
            key={st.name}
            className="card"
            style={{
              cursor: 'pointer',
              borderColor: radio === i ? `hsl(${st.hue} 90% 60%)` : undefined,
            }}
            onClick={() => {
              setStation(i)
              useGame.setState({ radio: i })
              sfx.uiClick()
            }}
          >
            <h4 style={{ color: radio === i ? `hsl(${st.hue} 90% 65%)` : undefined }}>{st.name}</h4>
            <p>{st.tag || 'Silence.'}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- controls */

const KEYS: [string, string][] = [
  ['W A S D', 'Move / drive'],
  ['Mouse', 'Look'],
  ['Left click', 'Fire'],
  ['Right click', 'Aim down sights'],
  ['Shift', 'Sprint'],
  ['Ctrl / C', 'Crouch'],
  ['Space', 'Jump · handbrake'],
  ['F', 'Enter / exit vehicle'],
  ['R', 'Reload'],
  ['Q / E · wheel', 'Cycle weapons'],
  ['1 – 0', 'Select weapon'],
  ['H', 'Horn'],
  ['V', 'Siren (police vehicles)'],
  ['[ / ]', 'Change radio station'],
  ['M', 'Map'],
  ['P', 'Photo mode (free camera)'],
  ['Tab / Esc', 'Pause menu'],
]

const AIR_KEYS: [string, string][] = [
  ['W / S', 'Nose down / up — pitch to fly forward'],
  ['A / D', 'Yaw and bank'],
  ['Space', 'Climb'],
  ['Ctrl / C', 'Descend'],
  ['F', 'Board or leave — only on the ground'],
]

function ControlsPanel() {
  return (
    <div>
      <div className="keys">
        {KEYS.map(([k, v]) => (
          <div className="keyrow" key={k}>
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <h3 style={{ fontSize: 13, letterSpacing: '0.2em', textTransform: 'uppercase', marginTop: 22 }}>
        Helicopter
      </h3>
      <div className="keys">
        {AIR_KEYS.map(([k, v]) => (
          <div className="keyrow" key={k}>
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ pause shell */

type Tab = 'map' | 'missions' | 'stats' | 'settings' | 'controls' | 'garage'

function Garage() {
  return (
    <div className="grid2">
      {VEHICLES.map((v) => (
        <div className="card" key={v.name}>
          <h4>{v.name}</h4>
          <p>
            {v.cls.toUpperCase()} · {(v.domain ?? 'road').toUpperCase()} ·{' '}
            {Math.round(v.topSpeed * 3.6)} km/h top · {v.mass} kg
            {v.emergency ? ` · ${v.emergency}` : ''}
            {v.rare ? ' · rare' : ''}
          </p>
          <div className="tagrow">
            <span>{v.price ? `$${v.price.toLocaleString()}` : 'Not for sale'}</span>
            <span>Grip {v.grip.toFixed(1)}</span>
          </div>
        </div>
      ))}
      <div className="card">
        <h4>Arsenal</h4>
        <p>{WEAPONS.map((w) => w.name).join(' · ')}</p>
      </div>
    </div>
  )
}

export function PauseMenu({ onResume }: { onResume: () => void }) {
  const screen = useGame((s) => s.screen)
  const [tab, setTab] = useState<Tab>(screen === 'map' ? 'map' : 'missions')

  useEffect(() => {
    if (screen === 'map') setTab('map')
  }, [screen])

  return (
    <div className="screen">
      <div className="panel">
        <h2>Neon Horizon</h2>
        <div className="sub">Vice Coast · paused</div>
        <div className="tabs">
          {(['map', 'missions', 'garage', 'stats', 'settings', 'controls'] as Tab[]).map((t) => (
            <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>

        {tab === 'map' && <BigMap />}
        {tab === 'missions' && <MissionList />}
        {tab === 'garage' && <Garage />}
        {tab === 'stats' && <StatsPanel />}
        {tab === 'settings' && <SettingsPanel />}
        {tab === 'controls' && <ControlsPanel />}

        <div className="btn-row" style={{ marginTop: 26, justifyContent: 'flex-end' }}>
          <button className="btn primary" onClick={onResume}>
            Resume
          </button>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------- shop */

export function ShopScreen({ onClose }: { onClose: () => void }) {
  const money = useGame((s) => s.money)
  const owned = useGame((s) => s.ownedWeapons)

  const buy = (price: number, apply: () => void, label: string) => {
    if (useGame.getState().money < price) {
      useGame.getState().notify('Declined', 'Not enough cash.', 'bad')
      sfx.dryFire()
      return
    }
    useGame.getState().addMoney(-price)
    apply()
    useGame.getState().notify('Purchased', label, 'money')
    sfx.cash()
  }

  const player = hasWorld() ? getWorld().player : null

  return (
    <div className="screen">
      <div className="panel" style={{ maxWidth: 900 }}>
        <h2>Ammu-Coast</h2>
        <div className="sub">
          Everything is legal if nobody files the paperwork. Balance: ${money.toLocaleString()}
        </div>

        <div className="grid2">
          {WEAPONS.map((wp, i) => {
            if (i === 0) return null
            const have = owned[i]
            return (
              <div className="card" key={wp.name} style={{ borderColor: have ? 'rgba(182,255,61,0.3)' : undefined }}>
                <h4>
                  {wp.icon} {wp.name}
                </h4>
                <p>
                  {wp.melee ? 'Melee' : `${wp.damage} dmg · ${wp.rpm} rpm · ${wp.clip === Infinity ? '∞' : wp.clip} rounds`}
                  {wp.pellets > 1 ? ` · ${wp.pellets} pellets` : ''}
                  {wp.splash ? ` · ${wp.splash} m blast` : ''}
                </p>
                <div className="btn-row" style={{ marginTop: 10, justifyContent: 'flex-start' }}>
                  {!have && (
                    <button
                      className="btn"
                      onClick={() =>
                        buy(wp.price, () => {
                          if (!player) return
                          player.owned[i] = true
                          player.clip[i] = wp.clip
                          player.ammo[i] += wp.clip * 4
                          useGame.setState({ ownedWeapons: [...player.owned] })
                        }, wp.name)
                      }
                    >
                      Buy ${wp.price.toLocaleString()}
                    </button>
                  )}
                  {have && wp.ammoPrice > 0 && (
                    <button
                      className="btn ghost"
                      onClick={() =>
                        buy(wp.ammoPrice, () => {
                          if (player) player.ammo[i] += wp.clip * 5
                        }, `${wp.name} ammo`)
                      }
                    >
                      Ammo ${wp.ammoPrice}
                    </button>
                  )}
                  {have && <span style={{ alignSelf: 'center', color: 'var(--neon-lime)', fontSize: 12 }}>Owned</span>}
                </div>
              </div>
            )
          })}

          <div className="card">
            <h4>🛡️ Body armor</h4>
            <p>Full plate. Soaks most of the next few hits.</p>
            <div className="btn-row" style={{ marginTop: 10, justifyContent: 'flex-start' }}>
              <button
                className="btn"
                onClick={() => buy(1500, () => { if (player) player.armor = 100 }, 'Body armor')}
              >
                Buy $1,500
              </button>
            </div>
          </div>
          <div className="card">
            <h4>🩹 Medical kit</h4>
            <p>Patches you back to full health on the spot.</p>
            <div className="btn-row" style={{ marginTop: 10, justifyContent: 'flex-start' }}>
              <button
                className="btn"
                onClick={() => buy(600, () => { if (player) player.health = 100 }, 'Medical kit')}
              >
                Buy $600
              </button>
            </div>
          </div>
        </div>

        <div className="btn-row" style={{ marginTop: 24, justifyContent: 'flex-end' }}>
          <button className="btn primary" onClick={onClose}>
            Leave the store
          </button>
        </div>
      </div>
    </div>
  )
}

export function ControlsScreen() {
  const setScreen = useGame((s) => s.setScreen)
  return (
    <div className="screen">
      <div className="panel" style={{ maxWidth: 720 }}>
        <h2>Controls</h2>
        <div className="sub">Gamepads are picked up automatically.</div>
        <ControlsPanel />
        <div className="btn-row" style={{ marginTop: 24, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => setScreen('title')}>
            Back
          </button>
        </div>
      </div>
    </div>
  )
}
