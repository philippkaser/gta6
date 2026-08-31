import { Color, Vector3 } from 'three'

/** Uniforms shared by every custom material so the world stays colour-consistent. */
export const env = {
  uTime: { value: 0 },
  uSunDir: { value: new Vector3(0.4, 0.6, -0.3) },
  uMoonDir: { value: new Vector3(-0.4, -0.6, 0.3) },
  uSunColor: { value: new Color(1, 0.9, 0.78) },
  uSkyZenith: { value: new Color(0.1, 0.26, 0.6) },
  uSkyHorizon: { value: new Color(0.7, 0.78, 0.9) },
  uFogColor: { value: new Color(0.6, 0.7, 0.85) },
  uNight: { value: 0 },
  uWetness: { value: 0 },
  uWeather: { value: 0 },
  uWind: { value: 0.3 },
  uPlayer: { value: new Vector3() },
  uFogDensity: { value: 0.0016 },
  /** 0..1 lightning flash, applied to sky and ambient together. */
  uFlash: { value: 0 },
  uAmbient: { value: new Color(0.3, 0.36, 0.5) },
  uHeadlight: { value: new Vector3(0, -999, 0) },
  uHeadlightDir: { value: new Vector3(0, 0, 1) },
}

const dayZenith = new Color(0.17, 0.42, 0.95)
const dayHorizon = new Color(0.86, 0.94, 1.05)
const duskZenith = new Color(0.34, 0.2, 0.55)
const duskHorizon = new Color(1.25, 0.5, 0.26)
const nightZenith = new Color(0.016, 0.026, 0.08)
const nightHorizon = new Color(0.07, 0.1, 0.2)

const daySun = new Color(1.0, 0.96, 0.9)
const duskSun = new Color(1.0, 0.52, 0.26)
const nightSun = new Color(0.42, 0.52, 0.78)

const tmpA = new Color()
const tmpB = new Color()

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export interface EnvSample {
  sun: Vector3
  sunIntensity: number
  moonIntensity: number
  night: number
  ambient: number
}

const sample: EnvSample = {
  sun: new Vector3(),
  sunIntensity: 1,
  moonIntensity: 0,
  night: 0,
  ambient: 0.4,
}

/** Recompute sun position and the whole palette from the in-game clock. */
export function updateEnv(
  clock: number,
  weather: number,
  time: number,
  wind: number,
  flash = 0,
): EnvSample {
  const t = ((clock - 6) / 12) * Math.PI
  const x = Math.cos(t)
  const y = Math.sin(t)
  const z = -0.32
  const len = Math.hypot(x, y, z)
  env.uSunDir.value.set(x / len, y / len, z / len)
  env.uMoonDir.value.set(-x / len, -y / len, -z / len)

  const elev = y
  const dayF = smoothstep(0.02, 0.3, elev)
  const duskF = Math.exp(-((elev / 0.19) ** 2)) * (1 - smoothstep(0.34, 0.6, elev))
  const nightF = 1 - smoothstep(-0.16, 0.06, elev)

  tmpA.copy(nightZenith).lerp(dayZenith, dayF)
  tmpB.copy(duskZenith)
  tmpA.lerp(tmpB, duskF * 0.8)
  const haze = weather * 0.55
  tmpA.lerp(tmpB.setRGB(0.32, 0.34, 0.38), haze * (1 - nightF * 0.6))
  env.uSkyZenith.value.copy(tmpA)

  tmpA.copy(nightHorizon).lerp(dayHorizon, dayF)
  tmpB.copy(duskHorizon)
  tmpA.lerp(tmpB, duskF * 0.85)
  tmpA.lerp(tmpB.setRGB(0.42, 0.44, 0.48), haze * (1 - nightF * 0.5))
  env.uSkyHorizon.value.copy(tmpA)

  tmpA.copy(nightSun).lerp(daySun, dayF)
  tmpA.lerp(tmpB.copy(duskSun), duskF)
  env.uSunColor.value.copy(tmpA)

  env.uFogColor.value.copy(env.uSkyHorizon.value).multiplyScalar(0.92)

  // The zenith goes almost black at night; the fill light must not follow it all
  // the way down or every character turns into a silhouette.
  env.uAmbient.value.copy(env.uSkyZenith.value).lerp(tmpB.setRGB(0.2, 0.26, 0.44), nightF * 0.9)
  env.uNight.value = nightF
  env.uWeather.value = weather
  env.uWetness.value = Math.min(1, weather * 1.5)
  env.uWind.value = wind
  env.uTime.value = time
  env.uFogDensity.value = 0.0011 + weather * 0.0026 + nightF * 0.0006
  env.uFlash.value = flash

  sample.sun.copy(env.uSunDir.value)
  sample.sunIntensity = Math.max(0, elev) * (1 - weather * 0.62) * 3.1 + duskF * 0.5
  sample.moonIntensity = nightF * 0.42 * (1 - weather * 0.5)
  sample.night = nightF
  // Bright enough to read as lightning, short of a full white-out.
  sample.ambient = 0.34 + dayF * 0.42 + duskF * 0.14 + flash * 1.4
  return sample
}

/** GLSL helpers injected into every custom material. */
export const GLSL_COMMON = /* glsl */ `
  float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
  float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
  vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
  float vnoise(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y);
  }
  float fbm(vec2 p){
    float v = 0.0, a = 0.5;
    for(int i=0;i<5;i++){ v += a*vnoise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`

/** Sky colour for a view direction — reused by the dome and by reflections. */
export const GLSL_SKY = /* glsl */ `
  vec3 skyColor(vec3 dir, vec3 sunDir, vec3 zenith, vec3 horizon, vec3 sunCol, float night, float weather, float time){
    float h = clamp(dir.y, -1.0, 1.0);
    float t = pow(clamp(1.0 - abs(h), 0.0, 1.0), 2.2);
    vec3 col = mix(zenith, horizon, t);

    float sd = max(dot(normalize(dir), sunDir), 0.0);
    col += sunCol * pow(sd, 7.0) * 0.42 * (1.0 - weather * 0.7);
    col += sunCol * pow(sd, 900.0) * 14.0 * (1.0 - weather);

    // Stars, only once the sky is actually dark.
    if (night > 0.05 && dir.y > -0.03) {
      vec2 sp = dir.xz / max(0.08, dir.y + 0.25) * 34.0;
      vec2 gid = floor(sp);
      vec2 gf = fract(sp) - 0.5;
      vec2 off = hash22(gid) - 0.5;
      float d = length(gf - off * 0.7);
      float bright = hash12(gid * 1.7);
      float tw = 0.65 + 0.35 * sin(time * (1.5 + bright * 5.0) + bright * 30.0);
      float star = smoothstep(0.09, 0.0, d) * step(0.955, bright) * tw;
      col += vec3(0.85, 0.9, 1.0) * star * night * (1.0 - weather) * 2.2;
    }

    // Cloud deck.
    float cloudAmt = 0.16 + weather * 0.72;
    vec2 cuv = dir.xz / max(0.06, dir.y + 0.16) * 0.55 + vec2(time * 0.004, time * 0.0018);
    float c = fbm(cuv * 1.4);
    float c2 = fbm(cuv * 3.1 + 5.0);
    float clouds = smoothstep(1.0 - cloudAmt, 1.25 - cloudAmt * 0.6, c * 0.72 + c2 * 0.38);
    clouds *= smoothstep(-0.02, 0.16, dir.y);
    vec3 cloudLit = mix(vec3(0.18, 0.2, 0.26), vec3(1.05, 0.99, 0.95), clamp(sunDir.y * 1.6 + 0.35, 0.0, 1.0));
    cloudLit = mix(cloudLit, sunCol * 1.25, pow(sd, 3.0) * 0.5);
    cloudLit *= mix(1.0, 0.28, night);
    col = mix(col, cloudLit, clouds * 0.88);

    return col;
  }
`
