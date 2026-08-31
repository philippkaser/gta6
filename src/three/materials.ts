import {
  AdditiveBlending, BackSide, Color, DataTexture, DoubleSide, MeshStandardMaterial,
  NearestFilter, NormalBlending, RedFormat, ShaderMaterial, UniformsLib, UniformsUtils,
  UnsignedByteType,
} from 'three'
import { CELL, GN, HALF, ROAD, SIDEWALK, WATER_Y } from '../game/config'
import type { CityData } from '../game/world/city'
import { GLSL_COMMON, GLSL_SKY, env } from './env'

/** District ids packed into a tiny texture the ground shader can sample. */
export function makeDistrictTexture(city: CityData) {
  const data = new Uint8Array(new ArrayBuffer(GN * GN))
  data.set(city.districts)
  const tex = new DataTexture(data, GN, GN, RedFormat, UnsignedByteType)
  tex.magFilter = NearestFilter
  tex.minFilter = NearestFilter
  tex.needsUpdate = true
  return tex
}

type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> }

function shareEnv(shader: Shader, extra: Record<string, { value: unknown }> = {}) {
  Object.assign(shader.uniforms, env, extra)
}

const WORLD_POS_VERTEX = /* glsl */ `
  #include <begin_vertex>
  vec4 nhWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    nhWorld = instanceMatrix * nhWorld;
  #endif
  vWPos = (modelMatrix * nhWorld).xyz;
`

/* ------------------------------------------------------------------ ground */

export function createGroundMaterial(city: CityData) {
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.02 })
  const districts = { value: makeDistrictTexture(city) }

  mat.onBeforeCompile = (shader) => {
    shareEnv(shader as unknown as Shader, {
      uDistricts: districts,
      uCell: { value: CELL },
      uRoad: { value: ROAD },
      uWalk: { value: SIDEWALK },
      uGN: { value: GN },
      uHalf: { value: HALF },
    })

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;`)
      .replace('#include <begin_vertex>', WORLD_POS_VERTEX)

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vWPos;
        uniform sampler2D uDistricts;
        uniform float uCell, uRoad, uWalk, uGN, uHalf, uNight, uWetness, uTime, uWeather;
        uniform vec3 uSunDir;
        ${GLSL_COMMON}

        float districtAt(vec2 c){
          if (c.x < 0.0 || c.y < 0.0 || c.x > uGN - 1.0 || c.y > uGN - 1.0) return 0.0;
          return texture2D(uDistricts, (c + 0.5) / uGN).r * 255.0;
        }
        bool isLand(vec2 c){ return districtAt(c) > 0.5; }

        // Warm pools cast by the street lamps that line every block.
        float lampPool(vec2 f, vec2 world){
          float pool = 0.0;
          float alongZ = mod(world.y, 22.0) - 11.0;
          float dz1 = length(vec2(f.x - (uRoad - 1.6), alongZ * 0.5));
          float dz2 = length(vec2(f.x - 1.6, alongZ * 0.5));
          pool += smoothstep(7.5, 0.5, dz1) + smoothstep(7.5, 0.5, dz2);
          float alongX = mod(world.x, 22.0) - 11.0;
          float dx1 = length(vec2(f.y - (uRoad - 1.6), alongX * 0.5));
          float dx2 = length(vec2(f.y - 1.6, alongX * 0.5));
          pool += smoothstep(7.5, 0.5, dx1) + smoothstep(7.5, 0.5, dx2);
          return min(pool, 1.15);
        }
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec2 world = vWPos.xz;
        vec2 g = (world + uHalf) / uCell;
        vec2 ci = floor(g);
        vec2 f = fract(g) * uCell;

        float dHere = districtAt(ci);
        bool landHere = dHere > 0.5;
        bool landLeft = isLand(ci - vec2(1.0, 0.0));
        bool landUp   = isLand(ci - vec2(0.0, 1.0));
        bool landDiag = isLand(ci - vec2(1.0, 1.0));

        bool roadX = f.x < uRoad;
        bool roadZ = f.y < uRoad;
        bool onRoad = false;
        if (roadX && roadZ) onRoad = landHere || landLeft || landUp || landDiag;
        else if (roadX) onRoad = landHere || landLeft;
        else if (roadZ) onRoad = landHere || landUp;

        if (!onRoad && !landHere) discard;
        if (roadX && !roadZ && !(landHere || landLeft)) discard;
        if (roadZ && !roadX && !(landHere || landUp)) discard;
        if (roadX && roadZ && !onRoad) discard;

        vec3 albedo;
        float rough = 0.94;
        float metal = 0.0;
        float lampGlow = 0.0;
        vec3 lampTint = vec3(1.0);

        float grain = fbm(world * 0.9) * 0.12 + fbm(world * 7.0) * 0.05;

        if (onRoad) {
          // ---- asphalt
          albedo = vec3(0.055, 0.056, 0.062) + grain * 0.35;
          albedo += vec3(0.02, 0.018, 0.016) * fbm(world * 0.12);
          rough = 0.82;

          bool intersection = roadX && roadZ;
          float mark = 0.0;
          if (!intersection) {
            if (roadX) {
              float centre = abs(f.x - uRoad * 0.5);
              float dash = step(fract(world.y / 7.0), 0.52);
              mark = max(mark, smoothstep(0.20, 0.10, centre) * dash);
              mark = max(mark, smoothstep(0.22, 0.10, abs(f.x - 1.5)));
              mark = max(mark, smoothstep(0.22, 0.10, abs(f.x - (uRoad - 1.5))));
            }
            if (roadZ) {
              float centre = abs(f.y - uRoad * 0.5);
              float dash = step(fract(world.x / 7.0), 0.52);
              mark = max(mark, smoothstep(0.20, 0.10, centre) * dash);
              mark = max(mark, smoothstep(0.22, 0.10, abs(f.y - 1.5)));
              mark = max(mark, smoothstep(0.22, 0.10, abs(f.y - (uRoad - 1.5))));
            }
          }

          // Crosswalk ladders on the approaches to every junction.
          if (roadX && !roadZ && f.y < uRoad + 4.5 && f.y > uRoad + 0.6) {
            mark = max(mark, step(fract(f.x / 1.5), 0.55) * step(2.0, f.x) * step(f.x, uRoad - 2.0));
          }
          if (roadZ && !roadX && f.x < uRoad + 4.5 && f.x > uRoad + 0.6) {
            mark = max(mark, step(fract(f.y / 1.5), 0.55) * step(2.0, f.y) * step(f.y, uRoad - 2.0));
          }

          float paintWear = 0.55 + 0.45 * fbm(world * 2.2);
          albedo = mix(albedo, vec3(0.78, 0.76, 0.62), mark * paintWear * 0.82);

          // Manhole covers and road repairs.
          float repair = smoothstep(0.72, 0.78, fbm(world * 0.35 + 12.0));
          albedo = mix(albedo, vec3(0.09, 0.088, 0.09), repair * 0.6);
        } else {
          float sw = uWalk;
          bool sidewalk = f.x < uRoad + sw || f.y < uRoad + sw || f.x > uCell - sw || f.y > uCell - sw;
          if (sidewalk) {
            albedo = vec3(0.30, 0.30, 0.315) + grain * 0.5;
            vec2 slab = floor(world / 2.4);
            albedo *= 0.9 + hash12(slab) * 0.2;
            float seam = min(
              smoothstep(0.06, 0.0, abs(fract(world.x / 2.4) - 0.5) - 0.47),
              1.0);
            float seam2 = smoothstep(0.06, 0.0, abs(fract(world.y / 2.4) - 0.5) - 0.47);
            albedo *= 1.0 - max(seam, seam2) * 0.25;
            rough = 0.9;
            // Kerb edge shading.
            float edge = min(min(f.x - uRoad, f.y - uRoad), min(uCell - f.x, uCell - f.y));
            albedo *= 0.62 + 0.38 * smoothstep(0.0, 0.6, edge);
          } else if (dHere > 6.5 && dHere < 7.5) {
            // Park lawn.
            albedo = vec3(0.10, 0.24, 0.09) * (0.7 + fbm(world * 1.3) * 0.75);
            rough = 1.0;
          } else if (dHere > 0.5 && dHere < 1.5) {
            // Beach sand.
            albedo = vec3(0.68, 0.60, 0.44) * (0.82 + fbm(world * 1.8) * 0.32);
            rough = 1.0;
          } else if (dHere > 7.5 && dHere < 8.5) {
            // Apron concrete with runway striping.
            albedo = vec3(0.24, 0.245, 0.25) + grain * 0.3;
            float stripe = step(fract(world.x / 26.0), 0.06) * step(abs(f.y - uCell * 0.5), 9.0);
            albedo = mix(albedo, vec3(0.85, 0.83, 0.7), stripe * 0.8);
          } else if (dHere > 8.5) {
            // Causeway deck.
            albedo = vec3(0.19, 0.19, 0.2) + grain * 0.3;
          } else {
            // Lot / yard behind the buildings.
            albedo = vec3(0.13, 0.13, 0.135) + grain * 0.4;
            float gravel = fbm(world * 3.4);
            albedo *= 0.75 + gravel * 0.5;
          }
        }

        // ---- rain wetness: darker, glossier, with puddles in the low spots
        float puddle = smoothstep(0.55, 0.78, fbm(world * 0.16 + 3.0)) * uWetness;
        float wet = clamp(uWetness * 0.85 + puddle, 0.0, 1.0);
        albedo *= mix(1.0, 0.38, wet);
        rough = mix(rough, 0.1, wet * 0.92);
        metal = mix(metal, 0.18, wet);

        // Ripples on standing water.
        if (puddle > 0.02) {
          float rip = sin(dot(world, vec2(9.0, 7.0)) + uTime * 7.0) * 0.5 + 0.5;
          rough += rip * 0.05 * puddle;
        }

        // ---- street lighting, entirely analytic
        float pool = onRoad || dHere > 0.5 ? lampPool(f, world) : 0.0;
        lampGlow = pool * uNight * 0.85;
        lampTint = vec3(1.0, 0.72, 0.36);

        diffuseColor.rgb *= albedo;
        vec3 nhEmissive = lampTint * lampGlow * (0.6 + 0.4 * (1.0 - uWeather));
        `,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace(
        '#include <emissivemap_fragment>',
        // Lamp light is bounced light: scale it by the surface albedo so asphalt
        // stays dark and the pavement picks up the glow.
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += nhEmissive * albedo * 4.5;',
      )
  }
  mat.customProgramCacheKey = () => 'nh-ground'
  return mat
}

/* --------------------------------------------------------------- buildings */

export function createBuildingMaterial() {
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.06 })

  mat.onBeforeCompile = (shader) => {
    shareEnv(shader as unknown as Shader)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWPos;
         varying vec3 vLocal;
         varying vec3 vScale;
         varying vec3 vOrigin;
         varying vec3 vObjNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `${WORLD_POS_VERTEX}
         #ifdef USE_INSTANCING
           vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
           vOrigin = instanceMatrix[3].xyz;
         #else
           vScale = vec3(1.0);
           vOrigin = vec3(0.0);
         #endif
         vLocal = position * vScale;
         vObjNormal = normal;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vWPos;
        varying vec3 vLocal;
        varying vec3 vScale;
        varying vec3 vOrigin;
        varying vec3 vObjNormal;
        uniform float uNight, uTime, uWetness, uWeather;
        ${GLSL_COMMON}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        vec3 nhTint = vec3(1.0);
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          nhTint = vColor;
        #endif
        vec3 an = abs(normalize(vObjNormal));
        float seed = hash12(vOrigin.xz * 0.37) ;
        float seed2 = hash12(vOrigin.xz * 1.91 + 7.0);
        float height = vScale.y;
        float up = vLocal.y + height * 0.5;   // metres above the base of this box

        vec3 base = diffuseColor.rgb * nhTint;
        float rough = 0.82;
        float metal = 0.05;
        vec3 emis = vec3(0.0);

        if (an.y > 0.5) {
          // ---- roof: gravel, vents, painted markings
          vec2 ruv = vLocal.xz;
          float g = fbm(ruv * 1.6 + vOrigin.xz);
          base *= 0.42 + g * 0.4;
          float vent = step(0.86, hash12(floor(ruv * 0.33) + vOrigin.xz));
          base = mix(base, vec3(0.3, 0.31, 0.33), vent * 0.7);
          rough = 0.96;
        } else {
          vec2 uv = an.x > 0.5 ? vec2(vLocal.z, up) : vec2(vLocal.x, up);
          float floorH = 3.35 + seed * 0.55;
          float colW = 2.6 + seed2 * 1.1;

          vec2 cell = vec2(floor(uv.x / colW), floor(uv.y / floorH));
          vec2 inCell = vec2(fract(uv.x / colW), fract(uv.y / floorH));

          // Facade base colour: tinted concrete or glass curtain wall.
          float glassy = step(0.55, seed);
          vec3 concrete = base * (0.62 + fbm(uv * 0.35 + vOrigin.xz) * 0.5);
          vec3 mullion = mix(vec3(0.16, 0.165, 0.18), vec3(0.09, 0.1, 0.12), glassy);

          float winW = mix(0.56, 0.78, glassy);
          float winH = mix(0.52, 0.74, glassy);
          float wx = step(abs(inCell.x - 0.5) * 2.0, winW);
          float wy = step(abs(inCell.y - 0.55) * 2.0, winH);
          float isWindow = wx * wy;

          // Once a window cell shrinks below a pixel the grid turns into moire.
          // Fade toward its average coverage instead, so distant towers stay calm.
          float cellPx = fwidth(uv.x / colW) + fwidth(uv.y / floorH);
          float detail = 1.0 - smoothstep(0.22, 0.9, cellPx);
          float avgWindow = winW * winH;
          isWindow = mix(avgWindow, isWindow, detail);

          // Ground floor is retail: taller glazing, awnings, signage glow.
          float ground = step(up, floorH * 1.15);
          if (ground > 0.5) {
            isWindow = step(abs(inCell.x - 0.5) * 2.0, 0.86) * step(up, floorH * 0.92) * step(0.6, up);
          }

          base = mix(concrete, mullion, isWindow);
          rough = mix(0.86, 0.18, isWindow);
          metal = mix(0.03, 0.55, isWindow);

          // Horizontal banding / floor slabs.
          float slab = smoothstep(0.02, 0.0, abs(inCell.y - 0.02));
          base = mix(base, concrete * 0.72, slab * 0.6 * (1.0 - glassy) * detail);

          // Lit interiors at night.
          float r = hash12(cell + vOrigin.xz * 0.5);
          float flicker = 0.85 + 0.15 * sin(uTime * (1.0 + r * 3.0) + r * 60.0);
          float litChance = mix(0.3, 0.5, glassy) + ground * 0.28;
          float lit = mix(litChance * avgWindow, step(1.0 - litChance, r) * isWindow * flicker, detail) * uNight;
          vec3 warm = mix(vec3(1.0, 0.78, 0.45), vec3(0.62, 0.86, 1.0), step(0.72, hash12(cell * 3.1)));
          emis += warm * lit * 0.78;

          // Neon strip signage over the shopfronts.
          float signBand = step(floorH * 0.94, up) * step(up, floorH * 1.12) * step(0.6, seed2);
          vec3 neon = vec3(
            0.5 + 0.5 * sin(seed * 30.0),
            0.5 + 0.5 * sin(seed * 30.0 + 2.1),
            0.5 + 0.5 * sin(seed * 30.0 + 4.2));
          emis += neon * signBand * (0.25 + uNight * 1.5) * step(0.35, fract(uv.x / colW + 0.25));

          // Rooftop aircraft warning beacon.
          float beacon = step(height - 1.2, up) * step(60.0, height);
          emis += vec3(1.0, 0.12, 0.1) * beacon * (0.5 + 0.5 * sin(uTime * 3.0 + seed * 20.0)) * 2.0;

          // Grime toward the base plus rain streaks.
          float grime = smoothstep(14.0, 0.0, up) * 0.28;
          base *= 1.0 - grime;
          float streak = fbm(vec2(uv.x * 3.0, uv.y * 0.08)) * uWetness * 0.25;
          base *= 1.0 - streak;
          rough = mix(rough, rough * 0.55, uWetness * 0.5);
        }

        diffuseColor.rgb = base;
        vec3 nhEmissive = emis;
        `,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += nhEmissive;',
      )
  }
  mat.customProgramCacheKey = () => 'nh-building'
  return mat
}

/* -------------------------------------------------------------------- water */

export function createWaterMaterial() {
  const mat = new MeshStandardMaterial({
    color: new Color(0.02, 0.07, 0.11),
    roughness: 0.3,
    metalness: 0.0,
    transparent: true,
    opacity: 0.95,
  })

  mat.onBeforeCompile = (shader) => {
    shareEnv(shader as unknown as Shader)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWPos;
         varying vec3 vWave;
         uniform float uTime, uWeather;
         ${GLSL_COMMON}`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
        // Mirrors waveHeight() in game/world/water.ts so boats ride the surface
        // the player can actually see. Change both together.
        float amp = 0.22 + uWeather * 0.85;
        float h = 0.0;
        vec2 d1 = normalize(vec2(1.0, 0.4));
        vec2 d2 = normalize(vec2(-0.6, 1.0));
        vec2 d3 = normalize(vec2(0.2, -1.0));
        h += sin(dot(wp.xz, d1) * 0.055 + uTime * 1.1) * amp;
        h += sin(dot(wp.xz, d2) * 0.091 + uTime * 1.6) * amp * 0.55;
        h += sin(dot(wp.xz, d3) * 0.21 + uTime * 2.4) * amp * 0.22;
        transformed.y += h;   // the rotation is baked into the geometry, so +Y is up
        vWave = vec3(
          cos(dot(wp.xz, d1) * 0.055 + uTime * 1.1) * 0.055 * amp,
          1.0,
          cos(dot(wp.xz, d2) * 0.091 + uTime * 1.6) * 0.091 * amp * 0.55);
        `,
      )
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWPos = wp;')

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWPos;
         varying vec3 vWave;
         uniform float uTime, uNight, uWeather;
         uniform vec3 uSunDir, uSunColor, uSkyZenith, uSkyHorizon;
         ${GLSL_COMMON}
         ${GLSL_SKY}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        vec2 rip = vec2(
          fbm(vWPos.xz * 0.55 + uTime * 0.35),
          fbm(vWPos.xz * 0.55 - uTime * 0.31 + 11.0)) - 0.5;
        normal = normalize(normal + vec3(-vWave.x, 0.0, -vWave.z) + vec3(rip.x, 0.0, rip.y) * 0.28);
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec3 viewDirW = normalize(cameraPosition - vWPos);
        float fres = pow(1.0 - clamp(dot(viewDirW, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 3.2);
        vec3 refl = reflect(-viewDirW, normalize(vec3(-vWave.x, 1.0, -vWave.z)));
        refl.y = abs(refl.y);
        vec3 sky = skyColor(refl, uSunDir, uSkyZenith, uSkyHorizon, uSunColor, uNight, uWeather, uTime);
        vec3 deep = mix(vec3(0.006, 0.032, 0.055), vec3(0.014, 0.075, 0.1), 1.0 - uNight);
        diffuseColor.rgb = mix(deep, sky * 0.38, clamp(fres * 1.05 + 0.05, 0.0, 0.72));
        `,
      )
  }
  mat.customProgramCacheKey = () => 'nh-water'
  return mat
}

/* ---------------------------------------------------------------------- sky */

export function createSkyMaterial() {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: env as unknown as Record<string, { value: unknown }>,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_Position.z = gl_Position.w;   // pin to the far plane
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uSunDir, uMoonDir, uSunColor, uSkyZenith, uSkyHorizon;
      uniform float uNight, uWeather, uTime, uFlash;
      ${GLSL_COMMON}
      ${GLSL_SKY}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = skyColor(dir, uSunDir, uSkyZenith, uSkyHorizon, uSunColor, uNight, uWeather, uTime);

        // Moon disc with a soft halo.
        float md = max(dot(dir, uMoonDir), 0.0);
        col += vec3(0.85, 0.88, 1.0) * pow(md, 2200.0) * 12.0 * uNight;
        col += vec3(0.4, 0.46, 0.7) * pow(md, 26.0) * 0.16 * uNight;

        // A strike lights the cloud deck from inside, strongest overhead.
        if (uFlash > 0.001) {
          float overhead = smoothstep(-0.1, 0.7, dir.y);
          col += vec3(0.82, 0.88, 1.0) * uFlash * (0.5 + overhead * 2.4);
        }

        // Ground haze below the horizon so the dome never shows a hard edge.
        col = mix(col, uSkyHorizon * 0.85, smoothstep(0.0, -0.28, dir.y));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
}

/* ------------------------------------------------------------- misc helpers */

/** Unlit additive material used for neon, lights, tracers and particles. */
export function createGlowMaterial(opts: { depthWrite?: boolean; side?: number } = {}) {
  const mat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 2.4,
    roughness: 1,
    metalness: 0,
    transparent: true,
    depthWrite: opts.depthWrite ?? true,
    side: (opts.side as 0) ?? DoubleSide,
    fog: true,
  })
  return mat
}

export const WATER_LEVEL = WATER_Y

/* ---------------------------------------------------------------- signage */

/** Additive neon panels: per-instance colour, procedural glyph bars. */
export function createNeonMaterial() {
  return new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uTime: env.uTime,
      uNight: env.uNight,
      uWeather: env.uWeather,
    },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vSeed;
      void main() {
        vUv = uv;
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
        #else
          vSeed = 0.3;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #else
          vTint = vec3(1.0, 0.3, 0.7);
        #endif
        vec4 mvPosition = modelViewMatrix * p;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vSeed;
      uniform float uTime, uNight, uWeather;
      float bar(vec2 uv, float y, float h, float x0, float x1) {
        return step(abs(uv.y - y), h) * step(x0, uv.x) * step(uv.x, x1);
      }
      void main() {
        vec2 uv = vUv;
        float rows = floor(2.0 + vSeed * 3.0);
        float a = 0.0;
        for (float i = 0.0; i < 5.0; i++) {
          if (i >= rows) break;
          float y = (i + 0.5) / rows;
          float w = 0.16 + fract(vSeed * (7.3 + i)) * 0.62;
          float x0 = 0.5 - w * 0.5;
          a += bar(uv, y, 0.055 / rows * 2.0, x0, x0 + w);
        }
        float border = step(0.94, max(abs(uv.x - 0.5) * 2.0, abs(uv.y - 0.5) * 2.0));
        a = max(a, border * 0.85);
        float flick = step(0.06, fract(sin(floor(uTime * 6.0) * 12.9898 + vSeed * 78.233) * 43758.5453));
        float glow = smoothstep(1.0, 0.0, length(uv - 0.5) * 1.7) * 0.35;
        float intensity = (0.28 + uNight * 1.5) * (1.0 - uWeather * 0.25);
        vec3 col = vTint * (a * 2.4 + glow) * intensity * mix(0.35, 1.0, flick);
        float alpha = clamp(a + glow, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }
    `,
  })
}

/** Additive billboard sprites for particles, with per-instance alpha. */
export function createParticleMaterial(additive: boolean) {
  return new ShaderMaterial({
    transparent: true,
    blending: additive ? AdditiveBlending : NormalBlending,
    depthWrite: false,
    fog: true,
    uniforms: { uTime: env.uTime, fogColor: { value: new Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAlpha;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vAlpha = aAlpha;
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #else
          vTint = vec3(1.0);
        #endif
        vec3 centre = vec3(0.0);
        float sx = 1.0, sy = 1.0;
        #ifdef USE_INSTANCING
          centre = instanceMatrix[3].xyz;
          sx = length(instanceMatrix[0].xyz);
          sy = length(instanceMatrix[1].xyz);
        #endif
        vec4 mvCentre = modelViewMatrix * vec4(centre, 1.0);
        vec3 offset = vec3(position.x * sx, position.y * sy, 0.0);
        vec4 mv = mvCentre + vec4(offset, 0.0);
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAlpha;
      varying float vFogDepth;
      uniform vec3 fogColor;
      uniform float fogNear, fogFar;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.25, d) * vAlpha;
        if (a < 0.01) discard;
        vec3 col = vTint;
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        col = mix(col, fogColor, fogFactor * 0.85);
        gl_FragColor = vec4(col, a);
      }
    `,
  })
}

/* ------------------------------------------------------------ car damage */

/**
 * Patches a vehicle body material so a per-instance `aDamage` attribute crumples
 * the panels. Purely vertex-side, so it costs nothing until a car takes a hit.
 */
export function applyDamageDeformation(mat: MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
    shareEnv(shader as unknown as Shader)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aDamage;
         varying float vDamage;
         ${GLSL_COMMON}`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vDamage = aDamage;
        if (aDamage > 0.001) {
          // Crumple along the surface normal, biased to the panel that was hit.
          float n = vnoise(position.xz * 3.1 + position.y * 2.3) - 0.5;
          float n2 = vnoise(position.yz * 4.7 - position.x * 1.9) - 0.5;
          float dent = (n * 0.7 + n2 * 0.3) * aDamage;
          transformed += normal * dent * 0.42;
          transformed.y -= aDamage * 0.05 * (0.5 + n);
        }
        `,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying float vDamage;')
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Scuffed paint loses its clearcoat sheen.
         roughnessFactor = mix(roughnessFactor, 0.85, clamp(vDamage * 1.4, 0.0, 1.0));`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.rgb *= 1.0 - clamp(vDamage, 0.0, 1.0) * 0.35;`,
      )
  }
  mat.customProgramCacheKey = () => 'nh-vehicle-damage'
  return mat
}
