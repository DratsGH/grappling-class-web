// Lógica do treino, sem tela nem relógio próprio. Mesmas regras do app de iPhone (Core/Sources/TimerCore).
export const MAX = 23 * 3600 + 59 * 60 + 59;
export const KINDS = {
  preparation: 'Preparação', warmUp: 'Aquecimento', work: 'Exercício', rest: 'Descanso',
  roundInterval: 'Intervalo entre rounds', recovery: 'Recuperação', cycleInterval: 'Intervalo entre ciclos', coolDown: 'Desaquecimento',
};
export const isInterval = k => !['work', 'warmUp', 'coolDown'].includes(k);
const countsAsRest = k => ['rest', 'roundInterval', 'recovery', 'cycleInterval'].includes(k);
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const BASE = { preparation: 10, warmUp: 0, work: 60, rest: 30, roundInterval: 0, recovery: 0, cycleInterval: 0, coolDown: 0,
  rounds: 5, cycles: 1, skipLastRest: true, halfwayAlert: false, exercises: [] };
export const makeConfig = c => ({ ...BASE, exercises: [], ...c });

const int = (v, lo, hi) => Math.min(Math.max(Math.trunc(Number(v)) || 0, lo), hi);
export function sanitize(raw) {
  const c = makeConfig(raw);
  for (const k of Object.keys(KINDS)) c[k] = int(c[k], 0, MAX);
  c.rounds = int(c.rounds, 1, 99);
  c.cycles = int(c.cycles, 1, 50);
  c.exercises = c.exercises.map(e => ({ name: String(e.name ?? ''), work: int(e.work, 0, MAX), rest: int(e.rest, 0, MAX) }));
  return c;
}
export const isRunnable = c => c.exercises.length ? c.exercises.some(e => e.work > 0) : c.work > 0;

export function buildStages(raw) {
  const c = sanitize(raw), out = [];
  if (!isRunnable(c)) return out;
  const add = (kind, duration, round = 0, cycle = 0) => { if (duration > 0) out.push({ kind, duration, round, cycle }); };
  const steps = c.exercises.length ? c.exercises.filter(e => e.work > 0) : [{ name: '', work: c.work, rest: c.rest }];
  add('preparation', c.preparation);
  add('warmUp', c.warmUp);
  for (let cycle = 1; cycle <= c.cycles; cycle++) {
    for (let round = 1; round <= c.rounds; round++) {
      steps.forEach((s, i) => {
        const last = i === steps.length - 1;
        out.push({ kind: 'work', duration: s.work, round, cycle, name: s.name.trim() || undefined,
          roundStart: i === 0, roundEnd: last, cycleStart: i === 0 && round === 1 });
        if (!(c.skipLastRest && last && round === c.rounds)) add('rest', s.rest, round, cycle);
      });
      if (round < c.rounds) add('roundInterval', c.roundInterval, round, cycle);
    }
    add('recovery', c.recovery, c.rounds, cycle);
    if (cycle < c.cycles) add('cycleInterval', c.cycleInterval, c.rounds, cycle);
  }
  add('coolDown', c.coolDown);
  return out;
}
export const stageTitle = s => s.name || KINDS[s.kind];
const sum = l => l.reduce((a, s) => a + s.duration, 0);
export const totalDuration = c => sum(buildStages(c));

/** Máquina de estados. Recebe o instante atual em segundos; nunca conta "tiques". */
export class Engine {
  constructor(config, countdownFrom = 3, warningSeconds = 0) {
    this.config = sanitize(config);
    this.stages = buildStages(config);
    this.countdownFrom = countdownFrom;
    this.warningSeconds = warningSeconds;
    this.status = 'idle';
    this.index = 0;
    this.elapsed = 0;
    this.duration = this.stages[0]?.duration ?? 0;
    this.anchor = null;
    this.byKind = {};
    this.done = [];
  }
  static restore(data) { return Object.assign(Object.create(Engine.prototype), structuredClone(data)); }

  get current() { return this.stages[this.index]; }
  get next() { return this.stages[this.index + 1]; }
  get displayRound() { const s = this.current; return !s ? 0 : s.round || (s.kind === 'coolDown' ? this.config.rounds : 1); }
  get displayCycle() { const s = this.current; return !s ? 0 : s.cycle || (s.kind === 'coolDown' ? this.config.cycles : 1); }
  get roundsCompleted() { return this.done.length; }
  isRoundCompleted(round, cycle) { return this.done.includes(cycle * 1000 + round); }
  get cyclesCompleted() {
    let n = 0;
    for (let c = 1; c <= this.config.cycles; c++) {
      let all = true;
      for (let r = 1; r <= this.config.rounds; r++) all &&= this.isRoundCompleted(r, c);
      if (all) n++;
    }
    return n;
  }
  live(now) { return this.status === 'running' ? Math.min(this.elapsed + Math.max(0, now - this.anchor), this.duration) : this.elapsed; }
  remainingInStage(now) { return this.status === 'finished' ? 0 : Math.max(0, this.duration - this.live(now)); }
  stageProgress(now) { return this.status === 'finished' ? 1 : this.duration > 0 ? Math.min(1, this.live(now) / this.duration) : 0; }
  remainingTotal(now) { return this.status === 'finished' ? 0 : this.remainingInStage(now) + sum(this.stages.slice(this.index + 1)); }
  elapsedTotal(now) { return Object.values(this.byKind).reduce((a, b) => a + b, 0) + this.live(now) - this.elapsed; }
  overallProgress(now) {
    if (this.status === 'finished') return 1;
    const total = sum(this.stages);
    return total ? Math.min(1, (sum(this.stages.slice(0, this.index)) + this.current.duration * this.stageProgress(now)) / total) : 0;
  }
  get workSeconds() { return this.byKind.work ?? 0; }
  get restSeconds() { return Object.entries(this.byKind).reduce((a, [k, v]) => a + (countsAsRest(k) ? v : 0), 0); }
  get active() { return this.status === 'running' || this.status === 'paused'; }

  start(now) {
    if (this.status !== 'idle' || !this.stages.length) return [];
    this.status = 'running';
    this.anchor = now;
    return [{ kind: 'started', time: now }, { kind: 'stageStarted', index: 0, time: now }];
  }
  pause(now) {
    const ev = this.advance(now);
    if (this.status === 'running') { this.status = 'paused'; this.anchor = null; }
    return ev;
  }
  resume(now) {
    if (this.status === 'paused') { this.status = 'running'; this.anchor = now; }
    return [];
  }
  restart(now) {
    this.byKind = {};
    this.done = [];
    this.status = 'idle';
    this.enter(0, now);
    return this.start(now);
  }
  stop(now) {
    const ev = this.advance(now);
    this.status = 'finished';
    this.anchor = null;
    return ev;
  }
  skipForward(now) { return this.jump(now, () => this.index + 1); }
  skipBack(now) { return this.jump(now, () => Math.max(0, this.index - 1)); }
  get canSkipInterval() { return this.active && !!this.current && isInterval(this.current.kind); }
  skipInterval(now) {
    if (!this.canSkipInterval) return [];
    return this.jump(now, () => {
      if (!isInterval(this.current.kind)) return null;
      let t = this.index + 1;
      while (this.stages[t] && isInterval(this.stages[t].kind)) t++;
      return t;
    });
  }
  adjust(delta, now) {
    if (!this.active) return [];
    const ev = this.advance(now);
    if (this.status === 'finished') return ev;
    const left = this.duration - this.elapsed;
    this.duration = Math.min(this.elapsed + Math.max(Math.min(1, left), left + delta), MAX);
    return ev;
  }
  advance(now) {
    const ev = [];
    while (this.status === 'running' && now > this.anchor) {
      const start = this.anchor, end = start + (this.duration - this.elapsed), until = Math.min(now, end);
      ev.push(...this.marks(start, until));
      this.elapsed += until - start;
      this.byKind[this.current.kind] = (this.byKind[this.current.kind] ?? 0) + until - start;
      this.anchor = until;
      if (now < end) break;
      const s = this.current, key = s.cycle * 1000 + s.round;
      ev.push({ kind: 'stageEnded', index: this.index, time: end });
      if (s.roundEnd && !this.done.includes(key)) this.done.push(key);
      if (this.next) {
        this.enter(this.index + 1, end);
        ev.push({ kind: 'stageStarted', index: this.index, time: end });
      } else {
        this.finish();
        ev.push({ kind: 'finished', time: end });
      }
    }
    return ev;
  }
  pausedCopy(now) { const c = Engine.restore(this); c.pause(now); return c; }

  enter(i, time) {
    this.index = i;
    this.elapsed = 0;
    this.duration = this.stages[i]?.duration ?? 0;
    if (this.status === 'running') this.anchor = time;
  }
  finish() { this.status = 'finished'; this.anchor = null; this.elapsed = this.duration; }
  jump(now, target) {
    if (!this.active) return [];
    const ev = this.advance(now);
    if (this.status === 'finished') return ev;
    const to = target();
    if (to === null) return ev;
    if (to >= this.stages.length) {
      this.finish();
      ev.push({ kind: 'finished', time: now });
    } else {
      this.enter(to, now);
      ev.push({ kind: 'stageStarted', index: to, time: now });
    }
    return ev;
  }
  marks(start, end) {
    const before = this.duration - this.elapsed, after = before - (end - start), out = [];
    const check = (mark, e) => { if (before > mark && after <= mark) out.push({ ...e, time: start + before - mark }); };
    if (this.current.kind === 'work') {
      if (this.config.halfwayAlert) check(this.duration / 2, { kind: 'halfway' });
      if (this.warningSeconds > this.countdownFrom) check(this.warningSeconds, { kind: 'timeWarning', left: this.warningSeconds });
    }
    for (let n = this.countdownFrom; n >= 1; n--) check(n, { kind: 'countdown', left: n });
    return out.sort((a, b) => a.time - b.time);
  }
}

export class Stopwatch {
  constructor(d) { Object.assign(this, { laps: [], acc: 0, anchor: null }, d); }
  get running() { return this.anchor !== null; }
  elapsed(now) { return this.acc + (this.running ? Math.max(0, now - this.anchor) : 0); }
  currentLap(now) { return this.elapsed(now) - (this.laps.at(-1)?.split ?? 0); }
  start(now) { if (!this.running) this.anchor = now; }
  pause(now) { this.acc = this.elapsed(now); this.anchor = null; }
  reset() { this.laps = []; this.acc = 0; this.anchor = null; }
  lap(now) { if (this.running) this.laps.push({ number: this.laps.length + 1, duration: this.currentLap(now), split: this.elapsed(now) }); }
  allLaps(now) {
    const open = this.currentLap(now);
    return this.laps.length && open > 0.005 ? [...this.laps, { number: this.laps.length + 1, duration: open, split: this.elapsed(now) }] : this.laps;
  }
}

const pad = n => String(n).padStart(2, '0');
export const fmt = {
  clock(t) {
    const s = Math.max(0, Math.trunc(t)), h = Math.floor(s / 3600);
    return (h ? h + ':' : '') + pad(Math.floor(s % 3600 / 60)) + ':' + pad(s % 60);
  },
  countdown: t => fmt.clock(Math.ceil(Math.max(0, t) - 0.001)),
  stopwatch(t) { const c = Math.floor(Math.max(0, t) * 100 + 0.0001); return fmt.clock(c / 100) + ',' + pad(c % 100); },
  short(t) {
    const s = Math.max(0, Math.trunc(t)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
    return [h && `${h} h`, m && `${m} min`, r && !h && `${r} s`].filter(Boolean).join(' ') || '0 s';
  },
};

export const SOUNDS = { gong: 'Gongo', whistle: 'Apito', beep: 'Bipe', wood: 'Batida de madeira', buzzer: 'Buzina', chime: 'Sino suave' };
export const CUES = {
  workoutStart: 'Início do treino', stageStart: 'Início das demais etapas', stageEnd: 'Fim de etapa', restStart: 'Início do descanso',
  roundStart: 'Início de round', roundEnd: 'Fim de round', cycleStart: 'Início de novo ciclo', workoutEnd: 'Fim do treino',
  nextStage: 'Aviso da próxima etapa', countdown: 'Contagem dos últimos segundos', timeWarning: 'Aviso de tempo acabando',
  halfway: 'Metade do tempo (troca de lado)',
};
const cue = (sound, soundOn, voiceOn) => ({ sound, soundOn, voiceOn });
export const defaultSettings = () => ({
  soundsEnabled: true, voiceEnabled: true, volume: 1, voiceLanguage: 'pt-BR', voiceName: '', voiceRate: 1,
  vibrationEnabled: true, flashEnabled: true, countdownFrom: 3, warningSeconds: 10, theme: 'system', runStyle: 'fullColor',
  keepScreenOn: true, mixWithMusic: false,
  cues: {
    workoutStart: cue('beep', true, false), stageStart: cue('beep', true, true), stageEnd: cue('beep', false, false),
    restStart: cue('chime', true, true), roundStart: cue('gong', true, true), roundEnd: cue('gong', true, false),
    cycleStart: cue('gong', true, true), workoutEnd: cue('gong', true, true), nextStage: cue('beep', false, true),
    countdown: cue('beep', true, false), timeWarning: cue('wood', true, false), halfway: cue('whistle', true, true),
  },
  colors: { preparation: '#F2A900', warmUp: '#D9480F', work: '#C81E34', rest: '#157A4C', roundInterval: '#1864AB',
    recovery: '#0B7285', cycleInterval: '#5F3DC4', coolDown: '#364FC7' },
});
/** Junta o que foi salvo com os padrões, para versões novas não perderem dados antigos. */
export function mergeSettings(saved = {}) {
  const d = defaultSettings();
  return { ...d, ...saved, cues: { ...d.cues, ...saved.cues }, colors: { ...d.colors, ...saved.colors } };
}
export function prefersBlackText(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05);
}

export function phrases(lang) {
  const p = (pt, en, es) => ({ 'pt-BR': pt, 'en-US': en, 'es-ES': es })[lang] ?? pt;
  const stage = {
    preparation: p('Prepare-se', 'Get ready', 'Prepárate'), warmUp: p('Aquecimento', 'Warm-up', 'Calentamiento'),
    work: p('Exercício', 'Work', 'Ejercicio'), rest: p('Descanso', 'Rest', 'Descanso'), roundInterval: p('Intervalo', 'Break', 'Intervalo'),
    recovery: p('Recuperação', 'Recovery', 'Recuperación'),
    cycleInterval: p('Intervalo entre ciclos', 'Break between cycles', 'Intervalo entre ciclos'),
    coolDown: p('Desaquecimento', 'Cool-down', 'Enfriamiento'),
  };
  return {
    stage,
    start: p('Treino iniciado', 'Workout started', 'Entrenamiento iniciado'),
    end: p('Treino concluído. Bom trabalho!', 'Workout complete. Good job!', 'Entrenamiento terminado. ¡Buen trabajo!'),
    stageEnd: p('Fim da etapa', 'Stage over', 'Fin de la etapa'),
    halfway: p('Metade do tempo. Troca!', 'Halfway. Switch!', 'Mitad del tiempo. ¡Cambio!'),
    round: n => `Round ${n}`,
    roundEnd: n => p(`Fim do round ${n}`, `End of round ${n}`, `Fin del round ${n}`),
    cycle: n => p(`Ciclo ${n}`, `Cycle ${n}`, `Ciclo ${n}`),
    left: n => p(`Faltam ${n} segundos`, `${n} seconds left`, `Quedan ${n} segundos`),
    next: s => p('A seguir: ', 'Next: ', 'A continuación: ') + (s.name || (s.kind === 'work' ? `Round ${s.round}` : stage[s.kind])),
  };
}

/** O que tocar, falar e mostrar. Eventos com mais de 1 s de atraso são ignorados. */
export function planCues(events, engine, now, st) {
  const ph = phrases(st.voiceLanguage), out = { sounds: [], speech: [], flash: false, strong: false, light: false };
  const starts = [], ends = [];
  let workStarted = false;
  const apply = (id, text, start) => {
    const c = st.cues[id];
    if (st.soundsEnabled && id !== 'nextStage' && c.soundOn) (start ? starts : ends).push(c.sound);
    if (st.voiceEnabled && c.voiceOn && text) out.speech.push(text);
  };
  for (const e of events) {
    if (now - e.time > 1) continue;
    const s = engine.stages[e.index];
    if (e.kind === 'started') apply('workoutStart', ph.start, true);
    else if (e.kind === 'stageEnded') {
      s.roundEnd ? apply('roundEnd', ph.roundEnd(s.round)) : apply('stageEnd', ph.stageEnd);
      out.flash = st.flashEnabled;
      out.strong = st.vibrationEnabled;
    } else if (e.kind === 'stageStarted') {
      const next = engine.stages[e.index + 1];
      workStarted = s.kind === 'work';
      if (workStarted) {
        if (s.cycleStart && engine.config.cycles > 1) apply('cycleStart', ph.cycle(s.cycle), true);
        s.roundStart ? apply('roundStart', ph.round(s.round), true) : apply('stageStart', null, true);
        if (st.voiceEnabled && s.name && (st.cues.roundStart.voiceOn || st.cues.stageStart.voiceOn)) out.speech.push(s.name);
      } else {
        apply(s.kind === 'rest' ? 'restStart' : 'stageStart', ph.stage[s.kind], true);
        if (next) apply('nextStage', ph.next(next), true);
      }
      out.strong = st.vibrationEnabled;
    } else if (e.kind === 'countdown') { apply('countdown', String(e.left)); out.light = st.vibrationEnabled; }
    else if (e.kind === 'timeWarning') { apply('timeWarning', ph.left(e.left)); out.light = st.vibrationEnabled; }
    else if (e.kind === 'halfway') { apply('halfway', ph.halfway); out.strong = st.vibrationEnabled; }
    else if (e.kind === 'finished') { apply('workoutEnd', ph.end); out.flash = st.flashEnabled; out.strong = st.vibrationEnabled; }
  }
  out.sounds = [...new Set(workStarted ? [...starts, ...ends] : [...ends, ...starts])].slice(0, 2);
  return out;
}

export const CATEGORIES = { 'Jiu-Jitsu': '🥋', HIIT: '⚡', Tabata: '🔥', Funcional: '🤸', 'Musculação': '🏋️', Boxe: '🥊', MMA: '👊',
  'Circuit Training': '🔁', Corrida: '🏃', Alongamento: '🧘', Personalizado: '⏱️' };
export const makeTimer = (name, category, config) => ({ id: uid(), name, category, config: makeConfig(config), favorite: false, lastUsed: 0 });
const steps = (names, work, rest) => names.map(name => ({ name, work, rest }));
export function templates() {
  const J = 'Jiu-Jitsu', t = makeTimer;
  return [
    t('Rola na academia', J, { work: 300, rest: 60, rounds: 6 }),
    t('Rola longo', J, { work: 480, rest: 90, rounds: 5 }),
    t('Aula completa', J, { warmUp: 600, work: 300, rest: 60, coolDown: 300, rounds: 6 }),
    t('Drill com troca de lado', J, { work: 120, rest: 20, rounds: 8, halfwayAlert: true }),
    t('Treino posicional', J, { work: 120, rest: 30, roundInterval: 60, rounds: 2,
      exercises: steps(['Guarda fechada', 'Meia-guarda', 'Cem quilos', 'Montada', 'Costas'], 120, 30) }),
    t('Queda e pegada', J, { work: 60, rest: 30, cycleInterval: 120, rounds: 6, cycles: 2 }),
    t('Preparação para campeonato', J, { warmUp: 300, work: 360, rest: 120, recovery: 60, coolDown: 180, rounds: 4 }),
    t('Rei da mesa', J, { work: 180, rest: 15, rounds: 10 }),
    t('HIIT 40/20', 'HIIT', { warmUp: 120, work: 40, rest: 20, cycleInterval: 60, coolDown: 120, rounds: 8, cycles: 2 }),
    t('Tabata clássico', 'Tabata', { work: 20, rest: 10, rounds: 8 }),
    t('Treinamento funcional', 'Funcional', { work: 45, rest: 15, roundInterval: 60, rounds: 3,
      exercises: steps(['Agachamento', 'Flexão', 'Prancha', 'Avanço'], 45, 15) }),
    t('Musculação', 'Musculação', { work: 45, rest: 90, cycleInterval: 120, rounds: 4, cycles: 4 }),
    t('Boxe 12 rounds', 'Boxe', { work: 180, rest: 60, rounds: 12 }),
    t('MMA 5 rounds', 'MMA', { work: 300, rest: 60, rounds: 5 }),
    t('Circuit Training', 'Circuit Training', { warmUp: 180, work: 40, rest: 20, roundInterval: 90, coolDown: 180, rounds: 3,
      exercises: steps(['Burpee', 'Corda', 'Remada', 'Kettlebell swing', 'Abdominal'], 40, 20) }),
    t('Corrida intervalada', 'Corrida', { warmUp: 300, work: 60, rest: 120, coolDown: 300, rounds: 8 }),
    t('Alongamento', 'Alongamento', { work: 60, rest: 10, rounds: 8, halfwayAlert: true }),
    t('Treino personalizado', 'Personalizado', { work: 60, rest: 30, rounds: 5 }),
  ];
}

export const FIGHT_TIMES = [['Adulto branca', 300], ['Adulto azul', 360], ['Adulto roxa', 420], ['Adulto marrom', 480], ['Adulto preta', 600],
  ['Juvenil', 300], ['Master 1 branca e azul', 300], ['Master 1 roxa, marrom e preta', 360], ['Master 2 em diante', 300]];

/** 2ª punição: vantagem ao adversário; 3ª: 2 pontos; 4ª: desclassificação. */
export class Scoreboard {
  constructor() { this.s = [0, 1].map(() => ({ points: 0, advantages: 0, penalties: 0 })); this.past = []; }
  change(f) { this.past.push(structuredClone(this.s)); f(this.s); }
  points(n, i) { this.change(s => { s[i].points += n; }); }
  advantage(i) { this.change(s => { s[i].advantages++; }); }
  penalty(i) {
    if (this.s[i].penalties >= 4) return;
    this.change(s => {
      const n = ++s[i].penalties;
      if (n === 2) s[1 - i].advantages++;
      if (n === 3) s[1 - i].points += 2;
    });
  }
  undo() { if (this.past.length) this.s = this.past.pop(); }
  get disqualified() { const i = this.s.findIndex(x => x.penalties >= 4); return i < 0 ? null : i; }
  get outcome() {
    if (this.disqualified !== null) return { winner: 1 - this.disqualified, title: 'Desclassificação' };
    const [a, b] = this.s;
    if (a.points !== b.points) return { winner: a.points > b.points ? 0 : 1, title: 'Pontos' };
    if (a.advantages !== b.advantages) return { winner: a.advantages > b.advantages ? 0 : 1, title: 'Vantagens' };
    if (a.penalties !== b.penalties) return { winner: a.penalties < b.penalties ? 0 : 1, title: 'Menos punições' };
    return { winner: null, title: 'Decisão do árbitro' };
  }
}

/** Rodízio pelo método do círculo: ninguém repete dupla até todos terem treinado entre si. */
export function pairings(names, count) {
  if (names.length < 2) return [];
  const list = names.length % 2 ? [...names, null] : [...names], n = list.length, out = [];
  for (let r = 0; r < count; r++) {
    const pairs = [];
    let resting = null;
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a !== null && b !== null) pairs.push([a, b]); else resting = a ?? b;
    }
    out.push({ pairs, resting });
    list.splice(1, 0, list.pop());
  }
  return out;
}

const dayStart = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export function weekly(records, weeks, now = new Date()) {
  const cur = dayStart(now);
  cur.setDate(cur.getDate() - cur.getDay());
  return Array.from({ length: weeks }, (_, i) => {
    const start = new Date(cur), end = new Date(cur);
    start.setDate(cur.getDate() - 7 * (weeks - 1 - i));
    end.setDate(cur.getDate() - 7 * (weeks - 2 - i));
    const s = records.filter(r => r.date >= +start && r.date < +end).reduce((a, r) => a + r.total, 0);
    return { start, minutes: Math.round(s / 60) };
  });
}
export function streak(records, now = new Date()) {
  const days = new Set(records.map(r => +dayStart(r.date))), d = dayStart(now);
  if (!days.has(+d)) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(+d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
