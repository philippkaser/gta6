import { buildCity, randomRoadPoint } from './src/game/world/city'
import { createWorld } from './src/game/world/runtime'
import { resetSystems, seedCollectibles, seedPickups, seedWeapons, stepGame } from './src/game/engine'
import { sidewalkNear } from './src/game/systems/collision'
import { refreshWorldMarkers } from './src/game/systems/missions'
import { input } from './src/game/input'
const cb: any = { objective(){}, notify(){}, say(){}, money(){}, completed(){}, missionState(){}, sigil(){}, openShop(){} }
const city = buildCity()
const w = createWorld(city); resetSystems(w)
seedCollectibles(w, []); seedPickups(w); seedWeapons(w); refreshWorldMarkers(w, [])
const r = randomRoadPoint(city, {x:0,z:0}, 0, 300)
const st = sidewalkNear(city, r.x, r.z)
w.player.x = st.x; w.player.z = st.z
input.forward = 1

// Warm up, then measure per-frame sim cost (3 sub-steps ≈ one 60fps frame budget).
for (let i = 0; i < 600; i++) stepGame(1/60, cb, [], [])
const times: number[] = []
for (let i = 0; i < 3000; i++) {
  const t0 = performance.now()
  stepGame(1/60, cb, [], [])
  times.push(performance.now() - t0)
}
times.sort((a,b)=>a-b)
const pct = (p: number) => times[Math.floor(times.length * p)].toFixed(2)
const sum = times.reduce((a,b)=>a+b,0)
console.log(`sim frame cost over ${times.length} frames (ms):`)
console.log(`  mean ${(sum/times.length).toFixed(2)}  p50 ${pct(0.5)}  p90 ${pct(0.9)}  p99 ${pct(0.99)}  max ${times[times.length-1].toFixed(2)}`)
console.log(`  frames over 4ms: ${times.filter(t=>t>4).length}, over 8ms: ${times.filter(t=>t>8).length}`)
