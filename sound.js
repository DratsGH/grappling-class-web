// Sons calculados (sem arquivos de terceiros), voz, vibração e tela acesa.
const LEN = { gong: 1.8, whistle: 0.6, beep: 0.18, wood: 0.45, buzzer: 0.8, chime: 1 };
const sine = (f, t) => Math.sin(2 * Math.PI * f * t);
const WAVE = {
  gong: t => [[520, 1, 2.2], [1040, .6, 3], [1383, .55, 3.6], [2106, .4, 5], [2987, .25, 7]].reduce((s, [f, a, d]) => s + a * sine(f, t) * Math.exp(-d * t), 0),
  whistle: t => Math.sin(2 * Math.PI * 2900 * t + 6 * Math.sin(2 * Math.PI * 38 * t)) * (.75 + .25 * sine(38, t)),
  beep: t => sine(1000, t) + .3 * sine(2000, t),
  wood: t => [0, .16].reduce((s, a) => t >= a ? s + (sine(1100, t - a) + .6 * sine(1870, t - a)) * Math.exp(-38 * (t - a)) : s, 0),
  buzzer: t => [1, 3, 5, 7].reduce((s, k) => s + sine(330 * k, t) / k, 0),
  chime: t => (sine(880, t) + .5 * sine(1320, t) + .25 * sine(2640, t)) * Math.exp(-4 * t),
};
let ctx, wake;
const buffers = {};
function buffer(id) {
  if (buffers[id]) return buffers[id];
  const total = LEN[id], b = ctx.createBuffer(1, Math.floor(total * ctx.sampleRate), ctx.sampleRate), d = b.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / ctx.sampleRate;
    d[i] = WAVE[id](t) * Math.min(1, t / .003) * Math.min(1, Math.max(0, total - t) / .02);
    peak = Math.max(peak, Math.abs(d[i]));
  }
  for (let i = 0; i < d.length; i++) d[i] *= .95 / peak;
  return buffers[id] = b;
}
// No iPhone, o modo silencioso cala o Web Audio, mas não um <audio> tocando. Uma faixa inaudível em
// repetição faz o sistema tratar o app como player, e os alertas saem mesmo no silencioso.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let loop, loopOn = false, loopTimer;
function quietTrack() {
  const n = 44100, v = new DataView(new ArrayBuffer(44 + n * 2)), txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, n, true); v.setUint32(28, n * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i % 2 ? 1 : -1, true);
  return URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
}
function startLoop() {
  if (!loop) {
    loop = new Audio(quietTrack());
    loop.loop = true;
    loop.setAttribute('playsinline', '');
  }
  if (loop.paused) loop.play().then(() => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }).catch(e => console.warn('faixa', e.name));
}
/** Libera o áudio do aparelho depois que os últimos alertas terminarem. */
export function relax() {
  clearTimeout(loopTimer);
  loopTimer = setTimeout(() => { loopOn = false; loop?.pause(); }, 8000);
}
export const loopState = () => ({ on: loopOn, playing: !!loop && !loop.paused, time: loop?.currentTime ?? 0 });
/** O iPhone só libera som depois de um toque: chamar dentro do toque. */
export function unlock(st) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = st.mixWithMusic ? 'ambient' : 'playback';
    clearTimeout(loopTimer);
    loopOn = isIOS && !st.mixWithMusic;
    if (loopOn) startLoop(); else loop?.pause();
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    Object.keys(LEN).forEach(buffer);
    if (st.voiceEnabled && window.speechSynthesis && !speechSynthesis.speaking) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  } catch (e) { console.warn('som', e); }
}
export const audioState = () => ctx?.state ?? 'none';
export const wakeAudio = () => { if (loopOn) startLoop(); if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); };
export function play(ids, st) {
  if (!ctx) return;
  let at = ctx.currentTime;
  for (const id of ids) {
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buffer(id);
    gain.gain.value = st.volume;
    src.connect(gain).connect(ctx.destination);
    src.start(at);
    at += Math.min(LEN[id], .6);
  }
}
export const voices = lang => (window.speechSynthesis?.getVoices() ?? []).filter(v => v.lang.replace('_', '-').startsWith(lang.slice(0, 2)));
export function speak(text, st, delay = 0) {
  if (!window.speechSynthesis || !text) return;
  setTimeout(() => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text), list = voices(st.voiceLanguage);
    u.lang = st.voiceLanguage;
    u.voice = list.find(v => v.name === st.voiceName) ?? list.find(v => v.lang.replace('_', '-') === st.voiceLanguage) ?? null;
    u.rate = st.voiceRate;
    u.volume = st.volume;
    speechSynthesis.speak(u);
  }, delay);
}
export const canVibrate = 'vibrate' in navigator;
export function perform(c, st) {
  if (c.sounds.length) play(c.sounds, st);
  if (c.speech.length) speak(c.speech.join('. '), st, c.sounds.length ? 450 : 0);
  if (canVibrate && (c.strong || c.light)) navigator.vibrate(c.strong ? 400 : 80);
}
export async function keepAwake(on) {
  try {
    if (!on) { const w = wake; wake = null; await w?.release(); return; }
    if ((!wake || wake.released) && document.visibilityState === 'visible') wake = await navigator.wakeLock?.request('screen');
  } catch { wake = null; }
}
export const canKeepAwake = 'wakeLock' in navigator;
