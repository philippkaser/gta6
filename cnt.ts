import { buildCity } from './src/game/world/city'
const c = buildCity()
console.log('buildings', c.buildings.length)
console.log('lamps', c.lamps.length, 'palms', c.palms.length, 'trees', c.trees.length)
console.log('neons', c.neons.length, 'boxes', c.boxes.length, 'nodes', c.nodes.length)
console.log('spawns', c.spawns.length)
const counts: Record<number, number> = {}
for (const d of c.districts) counts[d] = (counts[d] ?? 0) + 1
console.log('districts', counts)
const linked = c.nodes.filter(n => n.links.length).length
console.log('linked nodes', linked)
