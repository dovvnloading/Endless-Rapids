import { BIOMES, clamp, damp, lerp, random, riverCenter, riverWidth } from './river.js';
import { makeRapid, rapidLineAt, rapidIntensityAt, hazardExtent } from './whitewater.js';
import { weatherAt, calmWeather } from './weather.js';

export const GAME = Object.freeze({
  boatRadius: 0.62,
  sectorLength: 110,
  gateWidth: 6.2,
  visibleAhead: 420,
  keepBehind: 25,
  invulnerability: 1.65,
  maxStep: 1 / 120,
  maxFrame: 0.25,
});

/**
 * Rendering-independent river simulation. Distances are metres, speeds m/s and
 * time seconds. Only this class determines outcomes; scenery never collides.
 */
export class Simulation {
  constructor(options = {}) {
    this.reset(options);
  }

  reset({ seed = this.seed ?? 20261201, mode = this.mode ?? 'expedition', ruleset = this.ruleset ?? 'whitewater' } = {}) {
    this.seed = Number(seed) >>> 0;
    this.mode = mode === 'zen' ? 'zen' : 'expedition';
    this.ruleset = ruleset === 'classic' ? 'classic' : 'whitewater';
    this.state = {
      x: riverCenter(0), z: 0, speed: this.mode === 'zen' ? 10.5 : 13,
      steer: 0, health: 100, stamina: 100, score: 0, distance: 0,
      gates: 0, nearMisses: 0, combo: 0, multiplier: 1, elapsed: 0,
      over: false, boosting: false, invincible: 0, biomeIndex: 0,
      cleanGates: 0, bestCombo: 0, hits: 0, seed: this.seed, mode: this.mode,
      nextGateDistance: GAME.sectorLength, velocityX: 0,
      ruleset: this.ruleset, weather: this.ruleset === 'classic' ? calmWeather() : weatherAt(this.seed, 0),
      rapid: null, nextRapid: null, bracing: false, stability: 100,
      rapidsCleared: 0, cleanRapids: 0, perfectBraces: 0,
    };
    this.objects = [];
    this.rapids = [];
    this.state.rapids = this.rapids;
    this.events = [];
    this._nextSector = 0;
    this._distanceScore = 0;
    this._bonusScore = 0;
    this._boostExhausted = false;
    this._previousLane = 0;
    this._lastBankHit = -10;
    this._braceHold = 0;
    this._weatherId = 'clear';
    this._fill();
    return this.state;
  }

  /** Drain events once per rendered frame, after all simulation substeps. */
  consumeEvents() {
    const result = this.events;
    this.events = [];
    return result;
  }

  step(dt, input = {}, finishDistance = Infinity) {
    if (this.state.over || !Number.isFinite(dt) || dt <= 0) return this.state;
    let remaining = Math.min(dt, GAME.maxFrame);
    const safeInput = {
      steer: clamp(Number.isFinite(input.steer) ? input.steer : 0, -1, 1),
      boost: Boolean(input.boost),
      brake: Boolean(input.brake),
    };
    // Trials stop at the first simulation substep crossing their finish line.
    // Ordinary expeditions retain the unbounded default.
    while (remaining > 1e-8 && !this.state.over && this.state.distance < finishDistance) {
      const step = Math.min(remaining, GAME.maxStep);
      this._step(step, safeInput);
      remaining -= step;
    }
    this._fill();
    this.objects = this.objects.filter((object) => object.z >= this.state.z - GAME.keepBehind);
    this.rapids = this.rapids.filter(rapid => rapid.end >= this.state.z - GAME.keepBehind);
    this.state.rapids = this.rapids;
    const nextGate = this.objects.find((object) => object.type === 'gate' && !object.passed && object.z >= this.state.z);
    this.state.nextGateDistance = nextGate ? nextGate.z - this.state.z : GAME.sectorLength;
    return this.state;
  }

  _step(dt, input) {
    const s = this.state;
    const previousZ = s.z;
    const previousX = s.x;
    s.elapsed += dt;
    s.invincible = Math.max(0, s.invincible - dt);
    s.bracing = input.brake;
    this._braceHold = input.brake ? this._braceHold + dt : 0;
    const whitewater = this.ruleset !== 'classic';
    if (whitewater) this._updateConditions(dt, input);
    if (!input.boost) this._boostExhausted = false;
    if (s.stamina <= 0.05) this._boostExhausted = true;
    const boosting = input.boost && !input.brake && !this._boostExhausted && s.stamina > 0;
    if (boosting && !s.boosting) this.events.push({ type: 'boost', x: s.x, z: s.z });
    s.boosting = boosting;
    s.stamina = clamp(s.stamina + (boosting ? -24 : input.brake ? 21 : 14) * dt, 0, 100);

    const difficulty = Math.min(1, s.distance / 6500);
    const rapidIntensity = whitewater ? s.rapid?.intensity ?? 0 : 0;
    const cruise = (this.mode === 'zen' ? 10.5 : 13 + difficulty * 8.5) + rapidIntensity * (this.mode === 'zen' ? 1.1 : 4.4);
    const targetSpeed = Math.min(44.5, input.brake ? cruise * 0.57 : boosting ? cruise * 1.66 : cruise);
    s.speed = damp(s.speed, targetSpeed, input.brake ? 3.1 : 2, dt);
    s.steer = damp(s.steer, input.steer, 9, dt);
    const lateralTarget = s.steer * (input.brake ? 6.3 : 8.8) * (boosting ? 0.9 : 1);
    s.velocityX = damp(s.velocityX, lateralTarget, input.steer ? 7.5 : 4.8, dt);
    s.z += s.speed * dt;
    // Following the current through bends makes the craft feel buoyant. Steering
    // remains independent and always has enough authority to cross the river.
    const currentBend = riverCenter(s.z) - riverCenter(previousZ);
    let crossCurrent = Math.sin(s.z * 0.037 + s.elapsed * 0.55) * (this.mode === 'zen' ? 0.12 : 0.24);
    if (whitewater) {
      const resist = input.brake ? 0.28 : 1;
      crossCurrent += (s.weather.wind * 1.65 + Math.sin(s.z * 0.19 + (s.rapid?.phase ?? 0)) * rapidIntensity * 1.9) * resist;
      for (const object of this.objects) {
        if (object.type !== 'whirlpool' || object.passed || Math.abs(object.z - s.z) > object.radius + 3) continue;
        const distance = Math.hypot(object.x - s.x, object.z - s.z);
        const pull = clamp(1 - distance / (object.radius + 3), 0, 1);
        crossCurrent += Math.sign(object.x - s.x) * pull * 4.2 * resist;
      }
    }
    s.x += currentBend + (s.velocityX + crossCurrent) * dt;
    s.distance = s.z;
    this._distanceScore += (s.z - previousZ) * 0.75;

    const bankLimit = riverWidth(s.z) - GAME.boatRadius - 0.65;
    const offset = s.x - riverCenter(s.z);
    if (Math.abs(offset) > bankLimit) {
      const side = Math.sign(offset);
      s.x = riverCenter(s.z) + side * bankLimit;
      s.velocityX = -side * 1.25;
      if (s.elapsed - this._lastBankHit > 2.6) {
        this._lastBankHit = s.elapsed;
        this._hit(14, 'bank');
      }
    }

    for (const object of this.objects) {
      if (object.passed || object.z < previousZ - 8 || object.z > s.z + 8) continue;
      if (object.type === 'gate') {
        if (previousZ < object.z && s.z >= object.z) {
          // Interpolate the exact crossing to avoid frame-dependent gate scores.
          const crossingX = lerp(previousX, s.x, (object.z - previousZ) / Math.max(1e-8, s.z - previousZ));
          object.passed = true;
          const delta = Math.abs(crossingX - object.x);
          if (delta <= object.width * 0.5 - GAME.boatRadius * 0.3) {
            s.gates += 1;
            s.combo += 1;
            s.bestCombo = Math.max(s.bestCombo, s.combo);
            s.multiplier = Math.min(5, 1 + Math.floor(s.combo / 3));
            const perfect = delta < 1.15;
            if (perfect) s.cleanGates += 1;
            const points = (perfect ? 200 : 150) * s.multiplier;
            this._bonusScore += points;
            s.health = clamp(s.health + (this.mode === 'zen' ? 0 : 3), 0, 100);
            s.stamina = clamp(s.stamina + 8, 0, 100);
            object.success = true;
            this.events.push({ type: 'gate', x: object.x, z: object.z, score: points, value: points, perfect, combo: s.combo });
          } else {
            s.combo = 0;
            s.multiplier = 1;
            object.success = false;
            this.events.push({ type: 'gate-missed', x: object.x, z: object.z });
          }
        }
        continue;
      }

      const separation = this._separation(object, s.x, s.z);
      if (object.type === 'energy') {
        if (separation < GAME.boatRadius + 0.55) {
          object.passed = true;
          object.collected = true;
          s.stamina = clamp(s.stamina + 32, 0, 100);
          s.health = clamp(s.health + 5, 0, 100);
          this._bonusScore += 75;
          this.events.push({ type: 'pickup', x: object.x, z: object.z, value: 75, score: 75 });
        } else if (s.z > object.z + 2) object.passed = true;
        continue;
      }

      object.closest = Math.min(object.closest ?? Infinity, separation);
      if (separation < GAME.boatRadius && !object.hit) {
        object.hit = true;
        if (whitewater && object.type === 'wave' && input.brake) {
          s.stability = clamp(s.stability + 11, 0, 100);
          const perfect = this._braceHold <= 0.65 && this._braceHold >= 0.025;
          const points = (perfect ? 120 : 35) * s.multiplier;
          this._bonusScore += points;
          if (perfect) s.perfectBraces += 1;
          this.events.push({ type: perfect ? 'perfect-brace' : 'brace', x: s.x, z: object.z, value: points, score: points });
        } else {
          const damage = object.type === 'log' ? 23 : object.type === 'strainer' ? 34 :
            object.type === 'sweeper' ? 24 : object.type === 'whirlpool' ? 18 : object.type === 'wave' ? 16 : 29;
          this._hit(damage, object.type);
          if (whitewater && ['wave', 'whirlpool'].includes(object.type)) s.stability = Math.max(0, s.stability - 27);
        }
        const side = Math.sign(s.x - object.x) || Math.sign(s.velocityX) || 1;
        s.velocityX += side * (object.type === 'wave' && input.brake ? 0.4 : 3.5);
        s.speed *= object.type === 'wave' && input.brake ? 0.97 : 0.82;
      }
      if (s.z > object.z + (['log', 'strainer', 'sweeper', 'wave'].includes(object.type) ? object.length * 0.5 + 2 : object.radius + 2)) {
        object.passed = true;
        if (!object.hit && object.closest < GAME.boatRadius + 1.0 && object.closest >= GAME.boatRadius) {
          const points = 40 * s.multiplier;
          s.nearMisses += 1;
          this._bonusScore += points;
          this.events.push({ type: 'near-miss', x: object.x, z: object.z, score: points, value: points });
        }
      }
    }

    if (whitewater) this._completeRapids();

    const biomeIndex = Math.floor(s.distance / 1500) % BIOMES.length;
    if (biomeIndex !== s.biomeIndex) {
      s.biomeIndex = biomeIndex;
      this.events.push({ type: 'biome', value: biomeIndex, name: BIOMES[biomeIndex].name });
    }
    s.score = Math.floor(this._distanceScore + this._bonusScore);
    if (s.health <= 0 && this.mode !== 'zen') {
      s.health = 0;
      s.over = true;
      s.boosting = false;
      this.events.push({ type: 'gameover', value: s.score, distance: s.distance });
    }
  }

  _hit(damage, source) {
    const s = this.state;
    if (s.invincible > 0 || this.mode === 'zen') return;
    s.health = Math.max(0, s.health - damage);
    s.invincible = GAME.invulnerability;
    s.hits += 1;
    s.combo = 0;
    s.multiplier = 1;
    this.events.push({ type: 'hit', value: damage, source, x: s.x, z: s.z });
  }

  _separation(object, x, z) {
    if (!['log', 'strainer', 'sweeper', 'wave'].includes(object.type)) return Math.hypot(x - object.x, z - object.z) - object.radius;
    const cos = Math.cos(object.rotation);
    const sin = Math.sin(object.rotation);
    const dx = x - object.x;
    const dz = z - object.z;
    const localX = dx * cos + dz * sin;
    const localZ = -dx * sin + dz * cos;
    return Math.hypot(localX - clamp(localX, -object.length * 0.5, object.length * 0.5), localZ) - object.radius;
  }

  _updateConditions(dt, input) {
    const s = this.state;
    s.weather = weatherAt(this.seed, s.z, s.elapsed);
    if (s.weather.id !== this._weatherId) {
      this._weatherId = s.weather.id;
      this.events.push({ type: 'weather', name: s.weather.name, weather: s.weather.id, value: s.weather.storm });
    }
    for (const object of this.objects) {
      if (object.type !== 'sweeper') continue;
      object.x = object.baseX + Math.sin(s.elapsed * object.frequency + object.phase) * object.amplitude;
      object.rotation = object.baseRotation + Math.sin(s.elapsed * object.frequency * 0.7 + object.phase) * 0.16;
    }
    const rapid = this.rapids.find(item => s.z >= item.start && s.z <= item.end);
    const next = this.rapids.find(item => !item.cleared && item.start > s.z);
    s.nextRapid = next ? { id: next.id, name: next.name, grade: next.grade, distance: next.start - s.z, cue: next.cue } : null;
    if (next && next.start - s.z <= 90 && !next.warned) {
      next.warned = true;
      this.events.push({ type: 'rapid-warning', name: next.name, grade: next.grade, distance: next.start - s.z, cue: next.cue });
    }
    if (rapid && !rapid.entered) {
      rapid.entered = true;
      rapid.startHits = s.hits;
      rapid.lowestStability = s.stability;
      this.events.push({ type: 'rapid-start', name: rapid.name, grade: rapid.grade, cue: rapid.cue });
    }
    s.rapid = rapid ? { ...rapid, lineX: rapidLineAt(rapid, s.z), intensity: rapidIntensityAt(rapid, s.z),
      progress: clamp((s.z - rapid.start) / (rapid.end - rapid.start), 0, 1) } : null;
    if (!rapid) {
      s.stability = clamp(s.stability + dt * 16, 0, 100);
      return;
    }
    const offLine = Math.abs(s.x - s.rapid.lineX) / (rapid.lineWidth * 0.5);
    const roughness = s.rapid.intensity * (0.14 + Math.min(2.3, offLine));
    const recovery = input.brake ? 18 : 4.5;
    const loss = roughness * (input.brake ? 8 : 18) + (input.boost && !input.brake ? s.rapid.intensity * 10 : 0);
    s.stability = clamp(s.stability + (recovery - loss) * dt, 0, 100);
    rapid.lowestStability = Math.min(rapid.lowestStability, s.stability);
    if (s.stability <= 0) {
      this._hit(20, 'hydraulic');
      s.stability = 38;
      s.velocityX *= 0.35;
    }
  }

  _completeRapids() {
    const s = this.state;
    for (const rapid of this.rapids) {
      if (!rapid.entered || rapid.cleared || s.z <= rapid.end || s.health <= 0) continue;
      rapid.cleared = true;
      s.rapidsCleared += 1;
      const clean = s.hits === rapid.startHits && rapid.lowestStability >= 35;
      if (clean) s.cleanRapids += 1;
      const points = (clean ? 150 + rapid.grade * 75 : 60 + rapid.grade * 25) * s.multiplier;
      this._bonusScore += points;
      s.stamina = clamp(s.stamina + (clean ? 15 : 7), 0, 100);
      this.events.push({ type: 'rapid-clear', name: rapid.name, grade: rapid.grade,
        clean, score: points, value: points, x: s.x, z: s.z });
      if (s.rapid?.id === rapid.id) s.rapid = null;
    }
  }

  _fill() {
    while ((this._nextSector + 1) * GAME.sectorLength <= this.state.z + GAME.visibleAhead) {
      this._spawnSector(this._nextSector++);
    }
    this.objects.sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  }

  _spawnSector(index) {
    if (this.ruleset !== 'classic') return this._spawnWhitewaterSector(index);
    return this._spawnClassicSector(index);
  }

  _spawnWhitewaterSector(index) {
    // Separate random streams keep weather and animation from changing a route.
    const rng = random(this.seed ^ Math.imul(index + 1, 2654435761));
    const start = index * GAME.sectorLength;
    const lane = (rng() - 0.5) * (index < 2 ? 0.52 : 0.9);
    const previousLane = this._previousLane;
    const gateZ = start + GAME.sectorLength;
    this.objects.push({ id: `gate-${index}`, type: 'gate', x: riverCenter(gateZ) + lane * riverWidth(gateZ),
      z: gateZ, radius: 0.14, width: GAME.gateWidth, passed: false });
    this._previousLane = lane;
    const rapid = makeRapid(this.seed, index, previousLane, lane);
    if (rapid) this.rapids.push(rapid);
    const lineAt = z => rapid ? rapidLineAt(rapid, z) : riverCenter(z) +
      lerp(previousLane, lane, (z - start) / GAME.sectorLength) * riverWidth(z);
    const rows = index === 0 ? [45, 76] : rapid ? [25, 42, 59, 76, 91] : [35, 74];
    const patterns = {
      'wave-train': ['rock', 'wave', 'rock', 'wave', 'wave'],
      's-bend': ['strainer', 'rock', 'whirlpool', 'sweeper', 'rock'],
      'boulder-garden': ['rock', 'rock', 'wave', 'rock', 'strainer'],
      chute: ['strainer', 'wave', 'rock', 'wave', 'whirlpool'],
      eddies: ['rock', 'whirlpool', 'wave', 'whirlpool', 'sweeper'],
      gauntlet: ['strainer', 'sweeper', 'rock', 'sweeper', 'wave'],
    };
    rows.forEach((rowZ, row) => {
      const z = start + rowZ + (rng() - 0.5) * 2;
      const center = riverCenter(z), halfWidth = riverWidth(z), safeX = lineAt(z);
      const count = index === 0 ? 1 + Number(rng() < 0.36) : rapid ? 2 : 1;
      const placed = [];
      for (let obstacle = 0; obstacle < count; obstacle++) {
        const type = rapid && obstacle === 0 ? patterns[rapid.pattern][row] :
          index > 1 && rng() < 0.2 ? 'log' : 'rock';
        const radius = type === 'rock' ? 0.9 + rng() * (rapid?.grade >= 4 ? 1.05 : 0.7) :
          type === 'whirlpool' ? 1.35 + rng() * 0.7 : type === 'wave' ? 0.62 : type === 'strainer' ? 0.52 : 0.34;
        const length = type === 'strainer' ? 4.4 + rng() * 1.8 : type === 'sweeper' ? 2.5 + rng() * 1.4 :
          type === 'wave' ? 3.2 + rng() * 2.6 : type === 'log' ? 3.3 + rng() * 1.6 : 0;
        const amplitude = type === 'sweeper' ? 0.5 + rng() * 0.35 : 0;
        const extent = hazardExtent({ type, radius, length, amplitude });
        let x;
        for (let attempt = 0; attempt < 32; attempt++) {
          const candidate = center + (rng() - 0.5) * 2 * (halfWidth - extent - 0.9);
          if (Math.abs(candidate - safeX) < extent + 2.35) continue;
          if (placed.some(item => Math.abs(candidate - item.x) < extent + item.extent + 1.1)) continue;
          x = candidate;
          break;
        }
        if (x === undefined) continue;
        placed.push({ x, extent });
        const rotation = (rng() - 0.5) * (type === 'wave' ? 0.15 : 0.65);
        this.objects.push({
          id: `hazard-${index}-${row}-${obstacle}`, type, x, z, radius, length, width: length,
          rotation, baseRotation: rotation, baseX: x, amplitude, phase: rng() * Math.PI * 2,
          frequency: 0.55 + rng() * 0.35, scale: radius, variant: Math.floor(rng() * 4),
          passed: false, hit: false, safeX, rapidId: rapid?.id ?? null,
        });
      }
    });
    if (index % 2 === 1) {
      const z = start + 99;
      this.objects.push({ id: `energy-${index}`, type: 'energy', x: lineAt(z), z,
        radius: 0.55, passed: false });
    }
  }

  _spawnClassicSector(index) {
    const rng = random(this.seed ^ Math.imul(index + 1, 2654435761));
    const start = index * GAME.sectorLength;
    const difficulty = Math.min(1, start / 6500);
    const lane = (rng() - 0.5) * (index < 2 ? 0.52 : 1.06);
    const previousLane = this._previousLane;
    const gateZ = start + GAME.sectorLength;
    const gateX = riverCenter(gateZ) + lane * riverWidth(gateZ);
    this.objects.push({
      id: `gate-${index}`, type: 'gate', x: gateX, z: gateZ,
      radius: 0.14, width: GAME.gateWidth, passed: false,
    });
    this._previousLane = lane;

    const rows = index === 0 ? [45, 76] : [26, 56, 82];
    rows.forEach((rowZ, row) => {
      const z = start + rowZ + (rng() - 0.5) * 5;
      const center = riverCenter(z);
      const halfWidth = riverWidth(z);
      const safeLane = lerp(previousLane, lane, rowZ / GAME.sectorLength) * halfWidth;
      const count = 1 + (rng() < 0.36 + difficulty * 0.45 ? 1 : 0) + (difficulty > 0.55 && rng() < 0.35 ? 1 : 0);
      const rowObjects = [];
      for (let obstacle = 0; obstacle < count; obstacle++) {
        const isLog = index > 1 && rng() < 0.15;
        const radius = isLog ? 0.36 : 0.85 + rng() * (0.85 + difficulty * 0.45);
        const length = isLog ? 3.5 + rng() * 2 : 0;
        const extent = isLog ? length * 0.5 + radius : radius;
        let offset;
        for (let attempt = 0; attempt < 18; attempt++) {
          const candidate = (rng() - 0.5) * 2 * (halfWidth - extent - 1.2);
          if (Math.abs(candidate - safeLane) < extent + 2.35) continue;
          if (rowObjects.some((item) => Math.abs(item.offset - candidate) < item.extent + extent + 1.9)) continue;
          offset = candidate;
          break;
        }
        if (offset === undefined) continue;
        rowObjects.push({ offset, extent });
        this.objects.push({
          id: `hazard-${index}-${row}-${obstacle}`,
          type: isLog ? 'log' : 'rock', x: center + offset, z,
          radius, length, rotation: (rng() - 0.5) * 0.85,
          scale: radius, variant: Math.floor(rng() * 4),
          passed: false, hit: false, safeX: center + safeLane,
        });
      }
    });

    if (index % 3 === 1) {
      const z = start + 71;
      this.objects.push({
        id: `energy-${index}`, type: 'energy', z,
        x: riverCenter(z) + lerp(previousLane, lane, 71 / GAME.sectorLength) * riverWidth(z),
        radius: 0.55, passed: false,
      });
    }
  }
}
