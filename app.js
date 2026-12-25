import * as C from './core.js';
import * as S from './sound.js';
import { LOGO } from './logo.js';
const { Engine, Stopwatch, Scoreboard, fmt, KINDS, makeConfig, makeTimer, totalDuration } = C;

// ---------- Dados (ficam só neste aparelho) ----------
const read = (k, d) => { try { return JSON.parse(localStorage.getItem('gc.' + k)) ?? d; } catch { return d; } };
let storageWarned = false;
function write(k, v) {
  try { v === null ? localStorage.removeItem('gc.' + k) : localStorage.setItem('gc.' + k, JSON.stringify(v)); }
  catch { if (!storageWarned) { storageWarned = true; ask('Não foi possível salvar', 'O navegador está sem espaço ou em modo privado.', [{ t: 'Entendi' }]); } }
}
const db = {
  timers: read('timers', null) ?? C.templates(), workouts: read('workouts', []), laps: read('laps', []), fights: read('fights', []),
  students: read('students', []), settings: C.mergeSettings(read('settings', {})),
};
const save = k => write(k, db[k]);
if (!read('timers', null)) save('timers');
const watch = new Stopwatch(read('watch', undefined));
const now = () => Date.now() / 1000;

// ---------- Ajudantes ----------
const root = document.getElementById('root'), dlg = document.getElementById('dlg'), flash = document.getElementById('flash');
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const date = t => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const icon = c => C.CATEGORIES[c] ?? '⏱️';
/** Opções de lista: valores simples ou pares [valor, texto]. */
const opts = (list, cur) => list.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`; }).join('');
const act = (a, v) => `data-a="${a}"${v === undefined ? '' : ` data-v="${esc(v)}"`}`;
const bind = p => `data-p="${esc(p)}"`;
const sel = (label, p, list, cur, extra = '') => `<label class="row"><span class="grow">${label}</span><select ${bind(p)} aria-label="${esc(label)}">${opts(list, cur)}</select>${extra}</label>`;
const chk = (label, p, on, sub = '') => `<label class="row"><span class="grow">${label}${sub && `<br><small>${sub}</small>`}</span><input type="checkbox" ${bind(p)}${on ? ' checked' : ''}></label>`;
const step = (label, p, v) => `<div class="row"><span class="grow">${label}</span><span class="step"><button ${act('step', p + ':-1')} aria-label="Diminuir ${esc(label)}">−</button><output>${v}</output><button ${act('step', p + ':1')} aria-label="Aumentar ${esc(label)}">+</button></span></div>`;
function dur(label, p, secs, sub = '') {
  const part = (u, max, v, name) => `<select data-p="${p}" data-u="${u}" aria-label="${esc(label)}: ${name}">${range(0, max).map(n => `<option value="${n}"${n === v ? ' selected' : ''}>${n}${u}</option>`).join('')}</select>`;
  return `<div class="row"><span class="grow">${label}${sub && `<br><small>${sub}</small>`}</span><span class="dur">${part('h', 23, Math.floor(secs / 3600), 'horas')}${part('m', 59, Math.floor(secs % 3600 / 60), 'minutos')}${part('s', 59, secs % 60, 'segundos')}</span></div>`;
}
const head = (title, left = `<button class="link" ${act('back')}>‹ Voltar</button>`, right = '<span class="link"></span>') => `<header>${left}<h1>${esc(title)}</h1>${right}</header>`;
const empty = (i, t, x) => `<div class="empty"><span style="font-size:44px">${i}</span><b>${t}</b>${x}</div>`;
function ask(title, text, buttons) {
  return new Promise(done => {
    dlg.innerHTML = `<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${buttons.map((b, i) => `<button class="btn ${b.main ? '' : 'alt'} ${b.danger ? 'danger' : ''}" data-i="${i}">${esc(b.t)}</button>`).join('')}`;
    dlg.onclick = e => { const i = e.target.dataset?.i; if (i !== undefined) { dlg.close(); done(buttons[i].v); } };
    dlg.oncancel = () => done(undefined);
    if (dlg.open) dlg.close();
    dlg.showModal();
  });
}

// ---------- Navegação ----------
const ui = { tab: 'treinar', stack: [], cat: 'Todos', hist: 'treinos', roll: { rounds: 5, minutes: 5, rest: 60 }, pairs: { rounds: 5, minutes: 5, rest: 60, list: [] } };
const top = () => ui.stack.at(-1);
const push = s => { ui.stack.push(s); render(); };
const pop = () => { ui.stack.pop(); render(); };
let shown = '';
function render() {
  const t = top(), key = t ? ui.stack.length + t.id : ui.tab, y = shown === key ? $('.scroll')?.scrollTop : 0;
  const f = document.activeElement?.dataset, focus = f?.a ? `[data-a="${CSS.escape(f.a)}"]${f.v === undefined ? '' : `[data-v="${CSS.escape(f.v)}"]`}` : f?.p ? `[data-p="${CSS.escape(f.p)}"]${f.u ? `[data-u=${f.u}]` : ''}` : '';
  root.innerHTML = t ? SCREENS[t.id](t) : `<div class="screen">${TABS[ui.tab]()}${tabbar()}</div>`;
  if ($('.scroll')) $('.scroll').scrollTop = y;
  if (focus && shown === key) $(focus)?.focus({ preventScroll: true });
  shown = key;
  paint();
}
const tabbar = () => `<nav aria-label="Seções">${[['treinar', '⏱️', 'Treinar'], ['tatame', '🥋', 'Tatame'], ['cronometro', '🏁', 'Cronômetro'], ['historico', '📊', 'Histórico'], ['ajustes', '⚙️', 'Ajustes']]
  .map(([id, i, t]) => `<button ${act('tab', id)} class="${ui.tab === id ? 'on' : ''}"${ui.tab === id ? ' aria-current="page"' : ''}><i aria-hidden="true">${i}</i>${t}</button>`).join('')}</nav>`;
function theme() {
  const t = db.settings.theme, dark = t === 'dark' || t === 'system' && matchMedia('(prefers-color-scheme:dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme);

// ---------- Abas ----------
const summary = c => `${c.cycles > 1 ? `${c.cycles} ciclos · ` : ''}${c.exercises.length ? `${c.rounds}x ${c.exercises.length} exercícios` : `${c.rounds}x ${fmt.clock(c.work)}`} · total ${fmt.short(totalDuration(c))}`;
const timerRow = t => `<div class="row"><button class="grow" style="text-align:left;display:flex;gap:12px;align-items:center;min-height:48px" ${act('open', t.id)}><span class="emoji" aria-hidden="true">${icon(t.category)}</span><span><b>${t.favorite ? '★ ' : ''}${esc(t.name)}</b><small>${summary(t.config)}</small></span></button><button class="play" ${act('start', t.id)} aria-label="Começar ${esc(t.name)}"></button></div>`;
const categories = () => [...new Set([...Object.keys(C.CATEGORIES), ...db.timers.map(t => t.category)])];
const standalone = () => navigator.standalone || matchMedia('(display-mode:standalone)').matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);

const TABS = {
  treinar() {
    const used = categories().filter(c => db.timers.some(t => t.category === c));
    if (ui.cat !== 'Todos' && !used.includes(ui.cat)) ui.cat = 'Todos';
    const list = db.timers.filter(t => ui.cat === 'Todos' || t.category === ui.cat).sort((a, b) => b.favorite - a.favorite);
    const recent = db.timers.filter(t => t.lastUsed).sort((a, b) => b.lastUsed - a.lastUsed).slice(0, 5);
    const hint = !standalone() && !read('hint', false) ? `<div class="install"><b>Instale no celular</b><br>${isIOS ? 'No Safari, toque em Compartilhar e depois em <b>Adicionar à Tela de Início</b>.' : 'No menu do navegador, escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.'} Depois abra sempre pelo ícone: os dados do ícone e do navegador são separados.<br><button ${act('hint')}>Entendi</button></div>` : '';
    return `<header class="big">${LOGO}<h1>Grappling Class</h1><button class="link" style="font-size:30px" ${act('new')} aria-label="Criar temporizador">＋</button></header><div class="scroll">${hint}
      ${recent.length ? `<h2>Recentes</h2><div class="chips">${recent.map(t => `<button ${act('start', t.id)}>▶\uFE0E ${esc(t.name)}</button>`).join('')}</div>` : ''}
      <div class="chips" role="group" aria-label="Categorias">${['Todos', ...used].map(c => `<button ${act('cat', c)} class="${c === ui.cat ? 'on' : ''}" aria-pressed="${c === ui.cat}">${esc(c)}</button>`).join('')}</div>
      ${list.length ? `<div class="card">${list.map(timerRow).join('')}</div>` : empty('⏱️', 'Nenhum temporizador', 'Toque em ＋ para criar um.')}</div>`;
  },
  tatame() {
    const r = ui.roll;
    return `<header class="big"><h1>Tatame</h1></header><div class="scroll"><h2>Rola rápido</h2><div class="card">${step('Rolas', 'roll.rounds', r.rounds)}
      ${sel('Tempo de cada rola', 'roll.minutes', range(1, 15).map(n => [n, n + ' min']), r.minutes)}${sel('Descanso', 'roll.rest', RESTS, r.rest)}
      <div class="pad"><button class="btn" ${act('roll')}>▶\uFE0E Começar os rolas</button></div></div><p class="note">Total: ${fmt.short(totalDuration(rollConfig(r)))}, com 10 s de preparação.</p>
      <h2>Aula e campeonato</h2><div class="card"><button class="row" ${act('fight')}><span class="emoji">🏆</span><span class="grow"><b>Placar de luta</b><small>Pontos, vantagens e punições, com tempo por faixa</small></span>›</button>
      <button class="row" ${act('pairs')}><span class="emoji">👥</span><span class="grow"><b>Rodízio de duplas</b><small>Monta as duplas de cada round sem repetir</small></span>›</button></div></div>`;
  },
  cronometro() {
    const n = now(), t = watch.elapsed(n), on = watch.running, d = watch.laps.map(l => l.duration), lo = Math.min(...d), hi = Math.max(...d);
    return `<header class="big"><h1>Cronômetro</h1></header><div class="scroll"><div class="watch" id="w">${fmt.stopwatch(t)}</div><p class="dim" style="text-align:center;margin:0 auto" id="wl">&nbsp;</p>
      <div class="two"><button class="btn alt" ${act(on ? 'lap' : 'wreset')} ${!on && !t ? 'disabled' : ''}>${on ? 'Volta' : 'Reiniciar'}</button><button class="btn" ${act('wtoggle')}>${on ? 'Pausar' : t ? 'Continuar' : 'Iniciar'}</button></div>
      ${!on && t ? `<button class="btn alt" ${act('wsave')}>Salvar resultado</button>` : ''}
      ${watch.laps.length ? `<h2>Voltas</h2>${lapList([...watch.laps].reverse(), d.length > 1 ? lo : -1, d.length > 1 ? hi : -1)}` : ''}</div>`;
  },
  historico() {
    const seg = `<div class="seg">${[['treinos', 'Treinos'], ['voltas', 'Cronômetro'], ['lutas', 'Lutas']].map(([v, t]) => `<button ${act('hist', v)} class="${ui.hist === v ? 'on' : ''}" aria-pressed="${ui.hist === v}">${t}</button>`).join('')}</div>`;
    return `<header class="big"><h1>Histórico</h1></header><div class="scroll">${seg}${{ treinos: histWorkouts, voltas: histLaps, lutas: histFights }[ui.hist]()}</div>`;
  },
  ajustes() {
    const s = db.settings, v = S.voices(s.voiceLanguage);
    return `<header class="big"><h1>Ajustes</h1></header><div class="scroll"><h2>Sons</h2><div class="card">${chk('Sons ligados', 'set.soundsEnabled', s.soundsEnabled)}
      ${S.isIOS && !s.mixWithMusic ? '<div class="row"><span class="grow">Volume<br><small>Use os botões laterais do iPhone</small></span></div>' : `<label class="row">Volume<input type="range" min="0" max="1" step="0.05" value="${s.volume}" ${bind('set.volume')}></label>`}
      <button class="row" ${act('cues')}><span class="grow">Sons e voz de cada aviso</span>›</button>
      ${isIOS ? chk('Tocar junto com minha música', 'set.mixWithMusic', s.mixWithMusic, 'Ligado, os alertas podem ficar mudos com o iPhone no silencioso. Desligado, a música pode parar.') : ''}
      <button class="row" ${act('test')}><span class="grow link" style="padding:0">Testar som e voz</span></button></div><p class="note" id="diag" role="status"></p>
      <h2>Voz</h2><div class="card">${chk('Voz ligada', 'set.voiceEnabled', s.voiceEnabled)}${sel('Idioma', 'set.voiceLanguage', [['pt-BR', 'Português'], ['en-US', 'Inglês'], ['es-ES', 'Espanhol']], s.voiceLanguage)}
      ${v.length > 1 ? sel('Voz', 'set.voiceName', [['', 'Padrão'], ...v.map(x => [x.name, x.name])], s.voiceName) : ''}<label class="row">Velocidade<input type="range" min="0.6" max="1.6" step="0.1" value="${s.voiceRate}" ${bind('set.voiceRate')}></label></div>
      <h2>Avisos</h2><div class="card">${sel('Contagem dos últimos segundos', 'set.countdownFrom', [[0, 'Desligada'], ...[3, 5, 10].map(n => [n, n + ' s'])], s.countdownFrom)}
      ${sel('Aviso de tempo acabando', 'set.warningSeconds', [[0, 'Desligado'], ...[10, 15, 30, 60].map(n => [n, `Faltando ${n} s`])], s.warningSeconds)}
      ${chk('Piscar a tela', 'set.flashEnabled', s.flashEnabled)}${S.canVibrate ? chk('Vibrar', 'set.vibrationEnabled', s.vibrationEnabled) : ''}</div>
      ${S.canVibrate ? '' : '<p class="note">Este navegador não permite vibração.</p>'}
      <h2>Aparência</h2><div class="card">${sel('Tema', 'set.theme', [['system', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']], s.theme)}${sel('Tela de treino', 'set.runStyle', [['fullColor', 'Cor da etapa'], ['highContrast', 'Fundo preto']], s.runStyle)}
      ${chk('Manter a tela acesa', 'set.keepScreenOn', s.keepScreenOn, S.canKeepAwake ? '' : 'Este navegador não permite. Aumente o bloqueio automático nos ajustes do celular.')}</div>
      <h2>Cores das etapas</h2><div class="card">${Object.entries(KINDS).map(([k, t]) => `<label class="row"><span class="grow">${t}</span><input type="color" value="${s.colors[k]}" ${bind('set.colors.' + k)}></label>`).join('')}</div>
      <p class="note">Mantenha a tela acesa durante o treino. Com ela bloqueada, os sons podem parar, mas o tempo continua certo quando você voltar.</p>
      <p class="note">Temporizadores e histórico ficam só neste aparelho. Apagar o app da Tela de Início apaga esses dados.</p>
      <button class="btn alt danger" ${act('defaults')}>Restaurar ajustes padrão</button><div class="about">${LOGO}<b>Grappling Class</b><small>Versão 4</small></div></div>`;
  },
};
const RESTS = [0, 15, 30, 45, 60, 90, 120, 180].map(n => [n, fmt.short(n)]);
const rollConfig = r => makeConfig({ work: r.minutes * 60, rest: r.rest, rounds: r.rounds });
const lapList = (laps, lo = -1, hi = -1) => `<div class="card">${laps.map(l => `<div class="row"><span class="grow">Volta ${l.number}${l.duration === lo ? ' <small>mais rápida</small>' : l.duration === hi ? ' <small>mais lenta</small>' : ''}</span><span style="text-align:right"><b>${fmt.stopwatch(l.duration)}</b><small>parcial ${fmt.stopwatch(l.split)}</small></span></div>`).join('')}</div>`;
const del = (what, id) => `<button class="link danger" ${act('del', what + ':' + id)} aria-label="Apagar">✕</button>`;
function histWorkouts() {
  const w = db.workouts;
  if (!w.length) return empty('📊', 'Nenhum treino ainda', 'Os treinos feitos aparecem aqui.');
  const weeks = C.weekly(w, 8), hi = Math.max(1, ...weeks.map(x => x.minutes));
  return `<div class="tiles">${[[weeks.at(-1).minutes + ' min', 'Nesta semana'], [w.length, 'Treinos feitos'], [C.streak(w), 'Dias seguidos'], [fmt.short(w.filter(r => r.category === 'Jiu-Jitsu').reduce((a, r) => a + r.total, 0)), 'Tempo de tatame']].map(([v, t]) => `<div class="tile"><b>${v}</b><small>${t}</small></div>`).join('')}</div>
    <h2>Minutos por semana</h2><div class="card bars">${weeks.map(x => { const d = x.start.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); return `<div role="img" aria-label="Semana de ${d}: ${x.minutes} minutos">${x.minutes || '&nbsp;'}<i style="height:${x.minutes ? Math.max(4, 90 * x.minutes / hi) : 1}px"></i>${d}</div>`; }).join('')}</div>
    <h2>Treinos</h2><div class="card">${w.map(r => `<div class="row"><button class="grow" style="text-align:left" ${act('record', r.id)}><b>${esc(r.name)}</b><small>${date(r.date)}<br>${fmt.clock(r.total)} · ${r.rounds}/${r.roundsPlanned} rounds${r.completed ? '' : ' · encerrado antes'}</small></button>${del('workouts', r.id)}</div>`).join('')}</div>`;
}
const histLaps = () => db.laps.length ? `<div class="card">${db.laps.map(r => `<div class="row"><button class="grow" style="text-align:left" ${act('lapsrec', r.id)}><b>${esc(r.name)} · ${fmt.stopwatch(r.total)}</b><small>${date(r.date)} · ${r.laps.length} voltas</small></button>${del('laps', r.id)}</div>`).join('')}</div>` : empty('🏁', 'Nenhum resultado', 'Pause o cronômetro e toque em Salvar resultado.');
const winText = (names, o) => o.winner === null ? 'Empate: decisão do árbitro' : `Vitória de ${names[o.winner]} · ${o.title}`;
const histFights = () => db.fights.length ? `<div class="card">${db.fights.map(f => `<div class="row"><span class="grow"><b>${esc(f.names[0])} ${f.scores[0].points} x ${f.scores[1].points} ${esc(f.names[1])}</b><small>${esc(winText(f.names, f.outcome))}<br>${date(f.date)} · ${fmt.clock(f.duration)}</small></span>${del('fights', f.id)}</div>`).join('')}</div>` : empty('🥋', 'Nenhuma luta', 'Use o Placar de luta, na aba Tatame.');

// ---------- Telas ----------
const wrap = (h, body) => `<div class="screen">${h}<div class="scroll">${body}</div></div>`;
const facts = r => `<h2>Números</h2><div class="card">${[['Duração total', fmt.clock(r.total)], ['Tempo de exercício', fmt.clock(r.work)], ['Tempo de descanso', fmt.clock(r.rest)], ['Rounds', `${r.rounds} de ${r.roundsPlanned}`], ['Ciclos', `${r.cycles} de ${r.cyclesPlanned}`]].map(([a, b]) => `<div class="row"><span class="grow">${a}</span>${b}</div>`).join('')}</div>`;
const diary = r => `<h2>Diário (opcional)</h2><div class="card">${sel('Esforço', 'rec.effort', [[0, 'Não informar'], ...range(1, 10).map(n => [n, n + ' de 10'])], r.effort)}${sel('Kimono', 'rec.gi', [['', 'Não informar'], ['gi', 'Com kimono'], ['nogi', 'Sem kimono']], r.gi)}<div class="row"><textarea ${bind('rec.note')} aria-label="Anotações" placeholder="Técnicas, com quem treinou, o que melhorar">${esc(r.note)}</textarea></div></div>`;
const rec = id => db.workouts.find(r => r.id === id);
const SCREENS = {
  editor({ t, isNew }) {
    const c = t.config, ex = c.exercises;
    return wrap(head(isNew ? 'Novo temporizador' : 'Editar', `<button class="link" ${act('back')}>Cancelar</button>`, `<button class="link" ${act('saveTimer')}>Salvar</button>`), `
      <div class="card"><div class="row"><span class="grow">Tempo total estimado</span><b id="total">${fmt.clock(totalDuration(c))}</b></div></div>
      <h2>Nome e categoria</h2><div class="card"><div class="row"><input type="text" ${bind('ed.name')} value="${esc(t.name)}" placeholder="Nome" aria-label="Nome" maxlength="60"></div>${sel('Categoria', 'ed.category', [...new Set([...categories(), t.category]), ['+', 'Criar nova…']], t.category)}</div>
      <h2>Antes</h2><div class="card">${dur('Preparação', 'ed.config.preparation', c.preparation)}${dur('Aquecimento', 'ed.config.warmUp', c.warmUp)}</div>
      <h2>Round</h2><div class="card">${step('Rounds', 'ed.config.rounds', c.rounds)}${ex.length ? '' : dur('Exercício', 'ed.config.work', c.work) + dur('Descanso', 'ed.config.rest', c.rest)}${dur('Entre rounds', 'ed.config.roundInterval', c.roundInterval, ex.length ? '' : 'Soma ao descanso')}
      ${chk('Sem descanso no último round', 'ed.config.skipLastRest', c.skipLastRest)}${chk('Avisar na metade', 'ed.config.halfwayAlert', c.halfwayAlert, 'Para trocar de lado')}</div>
      <h2>Exercícios dentro do round (opcional)</h2><div class="card">${ex.map((e, i) => `<div class="row"><input type="text" ${bind(`ed.config.exercises.${i}.name`)} value="${esc(e.name)}" placeholder="Exercício ${i + 1}" aria-label="Nome do exercício ${i + 1}" maxlength="40"><button class="link" ${act('exUp', i)} ${i ? '' : 'disabled'} aria-label="Subir">↑</button><button class="link danger" ${act('exDel', i)} aria-label="Apagar exercício">✕</button></div>${dur('Exercício', `ed.config.exercises.${i}.work`, e.work)}${dur('Descanso', `ed.config.exercises.${i}.rest`, e.rest)}`).join('')}<button class="row" ${act('exAdd')}><span class="grow link" style="padding:0">＋ Adicionar exercício</span></button></div>
      <h2>Ciclos</h2><div class="card">${step('Ciclos', 'ed.config.cycles', c.cycles)}${dur('Recuperação', 'ed.config.recovery', c.recovery, 'No fim de cada ciclo')}${dur('Entre ciclos', 'ed.config.cycleInterval', c.cycleInterval)}</div>
      <h2>Depois</h2><div class="card">${dur('Desaquecimento', 'ed.config.coolDown', c.coolDown)}</div>
      ${isNew ? '' : `<br><button class="btn alt" ${act('dup', t.id)}>Duplicar</button><br><button class="btn alt danger" ${act('delTimer', t.id)}>Apagar temporizador</button>`}`);
  },
  detail({ recId: id }) {
    const t = db.timers.find(x => x.id === id), c = t.config, line = (a, v) => v ? `<div class="row"><span class="grow">${a}</span>${fmt.clock(v)}</div>` : '';
    return wrap(head(t.name, undefined, `<button class="link" ${act('edit', id)}>Editar</button>`), `<div class="card"><div class="row"><span class="emoji">${icon(t.category)}</span><span class="grow"><b>${esc(t.category)}</b><small>${summary(c)}</small></span><button class="link" style="font-size:26px" ${act('fav', id)} aria-label="Favorito" aria-pressed="${t.favorite}">${t.favorite ? '★' : '☆'}</button></div></div>
      <br><button class="btn" ${act('start', id)}>▶\uFE0E Começar</button><h2>Etapas</h2><div class="card">${line('Preparação', c.preparation)}${line('Aquecimento', c.warmUp)}
      ${c.exercises.length ? c.exercises.map(e => `<div class="row"><span class="grow">${esc(e.name || 'Exercício')}</span>${fmt.clock(e.work)} + ${fmt.clock(e.rest)}</div>`).join('') : line('Exercício', c.work) + line('Descanso', c.rest)}
      ${line('Intervalo entre rounds', c.roundInterval)}${line('Recuperação', c.recovery)}${line('Intervalo entre ciclos', c.cycleInterval)}${line('Desaquecimento', c.coolDown)}</div>
      <br><button class="btn alt" ${act('dup', id)}>Duplicar</button><br><button class="btn alt danger" ${act('delTimer', id)}>Apagar temporizador</button>`);
  },
  models: ({ list }) => wrap(head('Novo temporizador'), `<button class="btn" ${act('blank')}>Começar do zero</button><h2>Ou use um modelo</h2><div class="card">${list.map((t, i) => `<button class="row" ${act('model', i)}><span class="emoji">${icon(t.category)}</span><span class="grow"><b>${esc(t.name)}</b><small>${summary(t.config)}</small></span>›</button>`).join('')}</div>`),
  cues() {
    return wrap(head('Sons e voz'), Object.entries(C.CUES).map(([k, t]) => { const c = db.settings.cues[k], p = `set.cues.${k}.`; return `<h2>${t}</h2><div class="card">${k === 'nextStage' ? '' : chk('Som', p + 'soundOn', c.soundOn) + sel('Tipo de som', p + 'sound', Object.entries(C.SOUNDS), c.sound, `<button class="link" ${act('hear', k)} aria-label="Ouvir">▶\uFE0E</button>`)}${chk('Voz', p + 'voiceOn', c.voiceOn)}</div>`; }).join(''));
  },
  record({ recId: id }) {
    const r = rec(id);
    return wrap(head(r.name), `<div class="card">${[['Data', date(r.date)], ['Categoria', esc(r.category)], ['Situação', r.completed ? 'Concluído' : 'Encerrado antes']].map(([a, b]) => `<div class="row"><span class="grow">${a}</span>${b}</div>`).join('')}</div>${facts(r)}${diary(r)}<br><button class="btn" ${act('repeat', id)}>Repetir este treino</button>${db.timers.some(t => t.id === r.timerId) ? '' : `<br><button class="btn alt" ${act('keep', id)}>Salvar como temporizador</button>`}`);
  },
  lapsrec({ recId: id }) { const r = db.laps.find(x => x.id === id); return wrap(head(r.name), `<div class="watch">${fmt.stopwatch(r.total)}</div><p class="dim" style="text-align:center">${date(r.date)}</p>${r.laps.length ? lapList(r.laps) : ''}`); },
  summary({ recId: id, name, completed }) {
    const r = rec(id);
    return wrap(head('Resumo', `<button class="link" ${act('again')}>Repetir</button>`, `<button class="link" ${act('back')}>Concluir</button>`), `<div class="card empty" style="padding:24px"><span style="font-size:48px">${completed ? '✅' : '⏹️'}</span><b style="font-size:24px">${completed ? 'Treino concluído!' : 'Treino encerrado'}</b>${esc(name)}</div>${r ? facts(r) + diary(r) : ''}`);
  },
  pairs() {
    const p = ui.pairs;
    return wrap(head('Rodízio de duplas'), `<h2>Alunos (${db.students.length})</h2><div class="card"><form class="row" data-f="student"><input type="text" id="student" placeholder="Nome do aluno" aria-label="Nome do aluno" maxlength="40" enterkeyhint="done" autocomplete="off"><button class="link" aria-label="Adicionar aluno" style="font-size:24px">＋</button></form>${db.students.map((s, i) => `<div class="row"><span class="grow">${esc(s)}</span><button class="link danger" ${act('delStudent', i)} aria-label="Apagar ${esc(s)}">✕</button></div>`).join('')}</div>
      <h2>Treino</h2><div class="card">${step('Rounds', 'pairs.rounds', p.rounds)}${sel('Tempo de round', 'pairs.minutes', range(1, 15).map(n => [n, n + ' min']), p.minutes)}${sel('Descanso', 'pairs.rest', RESTS, p.rest)}<div class="pad"><button class="btn ${p.list.length ? 'alt' : ''}" ${act('draw')} ${db.students.length < 2 ? 'disabled' : ''}>Sortear duplas</button></div></div>
      ${p.list.length ? `<br><button class="btn" ${act('startPairs')}>▶\uFE0E Começar</button>${p.list.map((x, i) => `<h2>Round ${i + 1}</h2><div class="card">${x.pairs.map(y => `<div class="row">${esc(y.join('  x  '))}</div>`).join('')}${x.resting ? `<div class="row dim">Descansa: ${esc(x.resting)}</div>` : ''}</div>`).join('')}` : ''}`);
  },
  fightSetup(s) {
    return wrap(head('Placar de luta'), `<h2>Atletas</h2><div class="card">${[0, 1].map(i => `<div class="row"><input type="text" ${bind('fs.names.' + i)} value="${esc(s.names[i])}" placeholder="Atleta ${i + 1}" aria-label="Atleta ${i + 1}" maxlength="30"></div>`).join('')}</div>
      <h2>Tempo da luta</h2><div class="card">${dur('Tempo', 'fs.seconds', s.seconds)}</div><br><button class="btn" ${act('openFight')} ${s.seconds ? '' : 'disabled'}>Abrir placar · ${fmt.clock(s.seconds)}</button>
      <h2>Tempo por categoria (IBJJF)</h2><div class="card">${C.FIGHT_TIMES.map(([t, n]) => `<button class="row" ${act('ftime', n)}><span class="grow">${t}</span>${fmt.short(n)}</button>`).join('')}</div><p class="note">Confira o regulamento do seu campeonato, pois as regras podem mudar.</p>`);
  },
  fight(f) {
    const ended = fightEnded(f), sub = f.sub !== null;
    const side = (i, color) => { const s = f.board.s[i], n = esc(f.names[i]); return `<div class="fs" style="background:${color}"><div><span class="who"><b>${n}</b><span class="adv">Vantagens ${s.advantages}</span><br>Punições ${s.penalties}</span><span class="pts" aria-label="${s.points} pontos">${s.points}</span></div><div class="keys">${[2, 3, 4].map(p => `<button ${act('pt', i + ':' + p)} ${f.saved ? 'disabled' : ''} aria-label="Somar ${p} pontos para ${n}">+${p}</button>`).join('')}<button ${act('adv', i)} ${f.saved ? 'disabled' : ''} aria-label="Vantagem para ${n}">Vant.</button><button ${act('pen', i)} ${f.saved ? 'disabled' : ''} aria-label="Punição para ${n}">Pun.</button></div></div>`; };
    return `<div class="fight"><div class="fclock"><button ${act('closeFight')} aria-label="Fechar">✕</button><span class="digits" id="fd">00:00</span><button class="pp" ${act('pp')} ${ended ? 'disabled' : ''} aria-label="${run.engine.status === 'running' ? 'Pausar luta' : 'Iniciar luta'}">${run.engine.status === 'running' ? '❚❚' : '▶\uFE0E'}</button></div>
      <div class="sides">${side(0, '#C81E34')}${side(1, '#1864AB')}</div>${ended ? `<div class="res" role="status">${esc(winText(f.names, fightOutcome(f)))}</div>` : ''}
      <div class="foot keys"><button ${act('undo')} ${f.saved || !f.board.past.length && !sub ? 'disabled' : ''}>Desfazer</button><button ${act('submit')} ${f.saved || sub ? 'disabled' : ''}>Finalização</button><button ${act('saveFight')} ${f.saved || !ended ? 'disabled' : ''}>${f.saved ? 'Salvo' : 'Salvar'}</button></div></div>`;
  },
  run() {
    const e = run.engine;
    return `<div class="run" id="run"><div class="fill" id="fill"></div><div class="top"><span>${esc(run.timer.name)}</span><span class="paused" id="paused">❚❚ Pausado</span></div>
      <div class="main"><div class="stage" id="stage" role="status"></div><div class="digits" id="digits"></div><div class="bar"><i id="sb"></i></div><div class="nxt" id="nxt"></div><div class="pairs" id="pairs"></div></div>
      <div class="side"><div><div class="nums"><span>ROUND<b id="rn"></b></span>${e.config.cycles > 1 ? '<span>CICLO<b id="cn"></b></span>' : ''}</div><div class="dots ${e.config.rounds > 12 ? 'many' : ''}" id="dots"></div><div style="text-align:center;font-size:15px;margin-top:5px" id="left"></div></div>
      <div class="bar thin"><i id="tb"></i></div><div class="between"><span id="el"></span><span id="rt"></span></div>
      <div class="ctl"><button ${act('adj', -10)} aria-label="Tirar 10 segundos">−10</button><button ${act('prev')} aria-label="Etapa anterior">❙◀\uFE0E</button><button class="pp" id="pp" ${act('pp')}></button><button ${act('nextS')} aria-label="Próxima etapa">▶\uFE0E❙</button><button ${act('adj', 10)} aria-label="Somar 10 segundos">+10</button></div>
      <div class="ctl3"><button ${act('restart')}>Reiniciar</button><button id="skip" ${act('skip')}>Pular intervalo</button><button ${act('stop')}>Encerrar</button></div></div></div>`;
  },
};

// ---------- Treino em andamento ----------
let run = null, ticker = null, lastCheck = 0;
function begin(timer, { list = [], engine, startedAt, settings = db.settings, fight } = {}) {
  if (run || !C.isRunnable(timer.config)) return;
  S.unlock(settings);
  run = { timer, settings, fight, list, startedAt: startedAt ?? Date.now(), engine: engine ?? new Engine(timer.config, settings.countdownFrom, settings.warningSeconds) };
  if (settings.keepScreenOn) S.keepAwake(true);
  ticker = setInterval(tick, 50);
  if (fight) return push(fight);
  const saved = db.timers.find(t => t.id === timer.id);
  if (saved) { saved.lastUsed = Date.now(); save('timers'); }
  push({ id: 'run' });
  if (!engine) control(e => e.start(now()));
}
function control(f) {
  if (!run) return;
  S.wakeAudio();
  handle(f(run.engine) ?? []);
  checkpoint();
  if (run?.fight && top()?.id === 'fight') render(); else paint();
}
function tick() {
  if (run?.engine.status === 'running') {
    const ev = run.engine.advance(now());
    handle(ev);
    if (run && (ev.length || now() - lastCheck > 2)) checkpoint();
  }
  paint();
}
function handle(ev) {
  const t = now(), cue = C.planCues(ev, run.engine, t, run.settings);
  S.perform(cue, run.settings);
  if (cue.flash) { flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); }
  if (run.engine.status === 'finished' && !run.over) {
    run.over = true;
    if (run.fight) return render();
    finish(ev.some(e => e.kind === 'finished'));
  }
}
function release() { clearInterval(ticker); S.relax(); S.keepAwake(false); run = null; }
function makeRecord(timer, e, startedAt, completed) {
  return { id: C.uid(), timerId: timer.id, name: timer.name, category: timer.category, config: e.config, date: startedAt, total: e.elapsedTotal(now()), work: e.workSeconds, rest: e.restSeconds,
    rounds: e.roundsCompleted, roundsPlanned: e.config.rounds * e.config.cycles, cycles: e.cyclesCompleted, cyclesPlanned: e.config.cycles, completed, effort: 0, gi: '', note: '' };
}
function finish(completed) {
  const { timer, engine, startedAt, list } = run, r = makeRecord(timer, engine, startedAt, completed);
  if (r.total >= 1) { db.workouts.unshift(r); save('workouts'); }
  release();
  write('session', null);
  ui.stack.pop();
  push({ id: 'summary', timer, list, name: timer.name, completed, recId: r.id });
}
function checkpoint() {
  if (!run || run.fight || !run.engine.active) return;
  lastCheck = now();
  write('session', { timer: run.timer, list: run.list, engine: run.engine.pausedCopy(now()), startedAt: run.startedAt, savedAt: Date.now() });
}
const put = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
const scale = (id, axis, v) => { const el = document.getElementById(id); if (el) el.style.transform = `scale${axis}(${v})`; };
function paint() {
  const n = now(), t = top();
  if (!t && ui.tab === 'cronometro') {
    put('w', fmt.stopwatch(watch.elapsed(n)));
    if (watch.laps.length) put('wl', `Volta ${watch.laps.length + 1}: ${fmt.stopwatch(watch.currentLap(n))}`);
    return;
  }
  if (!run) return;
  const e = run.engine, s = e.current;
  if (t?.id === 'fight') return put('fd', fmt.countdown(e.remainingInStage(n)));
  if (t?.id !== 'run' || !s) return;
  const box = $('#run'), color = run.settings.colors[s.kind], hc = run.settings.runStyle === 'highContrast', ink = hc || !C.prefersBlackText(color) ? '#fff' : '#000', soft = a => ink === '#fff' ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
  if (box.dataset.c !== color + hc) {
    box.dataset.c = color + hc;
    for (const [k, v] of Object.entries({ rbg: hc ? '#000' : color, rink: ink, rtrack: soft(.28), rkey: soft(.18), rfill: hc ? color + '66' : 'rgba(0,0,0,.12)' })) box.style.setProperty('--' + k, v);
  }
  const p = e.stageProgress(n), title = C.stageTitle(s), left = fmt.countdown(e.remainingInStage(n)), paused = e.status === 'paused';
  scale('fill', 'Y', p); scale('sb', 'X', p); scale('tb', 'X', e.overallProgress(n));
  put('stage', title); $('#stage').classList.toggle('long', title.length > 13);
  put('digits', left); $('#digits').classList.toggle('hour', left.length > 5);
  put('nxt', e.next ? `A seguir: ${C.stageTitle(e.next)} · ${fmt.clock(e.next.duration)}` : 'Última etapa');
  put('rn', `${e.displayRound}/${e.config.rounds}`); put('cn', `${e.displayCycle}/${e.config.cycles}`);
  put('el', 'Decorrido ' + fmt.clock(e.elapsedTotal(n))); put('rt', 'Faltam ' + fmt.countdown(e.remainingTotal(n)));
  const planned = e.config.rounds * e.config.cycles;
  put('left', `${e.roundsCompleted} concluídos · ${planned - e.roundsCompleted} restantes`);
  $('#paused').style.visibility = paused ? 'visible' : 'hidden';
  $('#skip').disabled = !e.canSkipInterval;
  put('pp', paused ? '▶\uFE0E' : '❚❚'); $('#pp').setAttribute('aria-label', paused ? 'Continuar' : 'Pausar');
  const cy = e.displayCycle, dots = range(1, e.config.rounds).map(r => `<i class="${e.isRoundCompleted(r, cy) ? 'ok' : ''} ${r === e.displayRound ? 'now' : ''}"></i>`).join('');
  if ($('#dots').dataset.h !== dots) { $('#dots').innerHTML = dots; $('#dots').dataset.h = dots; }
  // No descanso, mostra as duplas do próximo round.
  const k = Math.min(e.displayRound + (['rest', 'roundInterval'].includes(s.kind) ? 1 : 0), run.list.length), pr = run.list[k - 1];
  if (pr) { const h = `Round ${k}: ` + pr.pairs.map(x => x.join(' x ')).join(' · ') + (pr.resting ? `\nDescansa: ${pr.resting}` : ''); put('pairs', h); }
}

// ---------- Luta ----------
const fightEnded = f => run?.over || f.sub !== null || f.board.disqualified !== null;
const fightOutcome = f => f.sub !== null ? { winner: f.sub, title: 'Finalização' } : f.board.outcome;
function score(f) {
  const b = top();
  f(b.board);
  if (b.board.disqualified !== null && run.engine.status === 'running') run.engine.pause(now());
  render();
}

// ---------- Ações ----------
const find = id => db.timers.find(t => t.id === id);
const A = {
  tab(v) { ui.tab = v; ui.stack = []; render(); }, back: pop, cat(v) { ui.cat = v; render(); }, hist(v) { ui.hist = v; render(); }, hint() { write('hint', true); render(); },
  new() { push({ id: 'models', list: C.templates() }); }, blank() { ui.stack.pop(); push({ id: 'editor', isNew: true, t: makeTimer('', ui.cat === 'Todos' ? 'Jiu-Jitsu' : ui.cat, { work: 300, rest: 60 }) }); },
  model(i) { const t = ui.stack.pop().list[i]; push({ id: 'editor', isNew: true, t }); },
  open(id) { push({ id: 'detail', recId: id }); }, edit(id) { push({ id: 'editor', t: structuredClone(find(id)) }); }, fav(id) { find(id).favorite = !find(id).favorite; save('timers'); render(); },
  dup(id) { const t = structuredClone(find(id)); Object.assign(t, { id: C.uid(), name: t.name + ' (cópia)', favorite: false, lastUsed: 0 }); db.timers.splice(db.timers.indexOf(find(id)) + 1, 0, t); save('timers'); ui.stack = []; render(); },
  async delTimer(id) { if (await ask('Apagar temporizador?', `"${find(id).name}" será apagado. O histórico continua salvo.`, [{ t: 'Apagar', v: 1, danger: true }, { t: 'Cancelar' }])) { db.timers = db.timers.filter(t => t.id !== id); save('timers'); ui.stack = []; render(); } },
  async saveTimer() {
    const { t, isNew } = top();
    t.config = C.sanitize(t.config);
    t.name = t.name.trim() || t.category;
    if (!C.isRunnable(t.config)) return void ask('Falta o tempo de exercício', 'Defina uma duração maior que zero.', [{ t: 'Entendi', main: true }]);
    if (isNew) db.timers.unshift(t); else db.timers[db.timers.findIndex(x => x.id === t.id)] = t;
    save('timers'); pop();
  },
  exAdd() { const c = top().t.config; c.exercises.push({ name: '', work: c.exercises.at(-1)?.work ?? (c.work || 60), rest: c.exercises.at(-1)?.rest ?? c.rest }); render(); },
  exDel(i) { top().t.config.exercises.splice(i, 1); render(); }, exUp(i) { const x = top().t.config.exercises; [x[i - 1], x[i]] = [x[i], x[i - 1]]; render(); },
  step(v) { const [p, d] = v.split(':'), max = { 'ed.config.rounds': 99, 'ed.config.cycles': 50 }[p] ?? 30; set(p, Math.min(max, Math.max(1, get(p) + +d))); if (p === 'pairs.rounds') ui.pairs.list = []; render(); },
  start(id) { begin(structuredClone(find(id))); },
  roll() { begin(makeTimer('Rola rápido', 'Jiu-Jitsu', rollConfig(ui.roll))); },
  pairs() { push({ id: 'pairs' }); }, delStudent(i) { db.students.splice(i, 1); save('students'); ui.pairs.list = []; render(); },
  draw() { const n = [...db.students]; for (let i = n.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [n[i], n[j]] = [n[j], n[i]]; } ui.pairs.list = C.pairings(n, ui.pairs.rounds); render(); },
  startPairs() { begin(makeTimer('Rodízio de duplas', 'Jiu-Jitsu', rollConfig(ui.pairs)), { list: ui.pairs.list }); },
  // treino
  pp() { control(e => e.status === 'running' ? e.pause(now()) : e.status === 'paused' ? e.resume(now()) : e.start(now())); },
  prev() { control(e => e.skipBack(now())); }, nextS() { control(e => e.skipForward(now())); }, skip() { control(e => e.skipInterval(now())); }, adj(v) { control(e => e.adjust(+v, now())); },
  async restart() { if (await ask('Reiniciar o treino?', 'A contagem volta para o começo.', [{ t: 'Reiniciar', v: 1, main: true }, { t: 'Cancelar' }]) && run) { run.startedAt = Date.now(); control(e => e.restart(now())); } },
  async stop() { if (await ask('Encerrar o treino?', 'O que você já fez fica salvo no histórico.', [{ t: 'Encerrar', v: 1, main: true }, { t: 'Continuar treinando' }]) && run) control(e => e.stop(now())); },
  again() { const s = ui.stack.pop(); begin(s.timer, { list: s.list }); },
  // cronômetro
  wtoggle() { watch.running ? watch.pause(now()) : watch.start(now()); S.keepAwake(watch.running && db.settings.keepScreenOn); saveWatch(); }, lap() { watch.lap(now()); saveWatch(); }, wreset() { watch.reset(); saveWatch(); },
  wsave() { const n = now(); db.laps.unshift({ id: C.uid(), name: `Cronômetro ${db.laps.length + 1}`, date: Date.now(), total: watch.elapsed(n), laps: watch.allLaps(n) }); save('laps'); watch.reset(); saveWatch(); ui.tab = 'historico'; ui.hist = 'voltas'; render(); },
  // histórico
  record(id) { push({ id: 'record', recId: id }); }, lapsrec(id) { push({ id: 'lapsrec', recId: id }); },
  async del(v) { const [k, id] = v.split(':'); if (await ask('Apagar este registro?', 'Não dá para desfazer.', [{ t: 'Apagar', v: 1, danger: true }, { t: 'Cancelar' }])) { db[k] = db[k].filter(x => x.id !== id); save(k); render(); } },
  repeat(id) { const r = rec(id); begin({ id: r.timerId, name: r.name, category: r.category, config: r.config }); },
  keep(id) { const r = rec(id), t = makeTimer(r.name, r.category, r.config); r.timerId = t.id; db.timers.unshift(t); save('timers'); save('workouts'); render(); },
  // ajustes
  cues() { push({ id: 'cues' }); }, hear(k) { S.unlock(db.settings); S.play([db.settings.cues[k].sound], db.settings); if (!run) S.relax(); },
  test() { S.unlock(db.settings); S.play(['gong'], db.settings); if (db.settings.voiceEnabled) { const p = C.phrases(db.settings.voiceLanguage); S.speak(`${p.round(1)}. ${p.left(10)}`, db.settings, 500); } if (!run) S.relax(); put('diag', 'Testando…'); setTimeout(() => put('diag', `Diagnóstico: versão 4 · ${standalone() ? 'ícone' : 'navegador'} · ${S.report()}`), 3000); },
  async defaults() { if (await ask('Restaurar ajustes?', 'Temporizadores e histórico não mudam.', [{ t: 'Restaurar', v: 1, main: true }, { t: 'Cancelar' }])) { db.settings = C.defaultSettings(); save('settings'); theme(); render(); } },
  // luta
  fight() { push({ id: 'fightSetup', names: ['', ''], seconds: 300 }); }, ftime(n) { top().seconds = +n; render(); $('.scroll').scrollTop = 0; },
  openFight() {
    const f = ui.stack.pop(), settings = structuredClone(db.settings);
    for (const k of ['roundStart', 'roundEnd', 'cycleStart', 'workoutEnd', 'workoutStart']) settings.cues[k].voiceOn = false;
    begin(makeTimer('Placar de luta', 'Jiu-Jitsu', { preparation: 0, work: f.seconds, rest: 0, rounds: 1 }), { settings, fight: { id: 'fight', names: f.names.map((n, i) => n.trim() || `Atleta ${i + 1}`), board: new Scoreboard(), sub: null, saved: false } });
  },
  pt(v) { const [i, n] = v.split(':').map(Number); score(b => b.points(n, i)); }, adv(i) { score(b => b.advantage(+i)); }, pen(i) { score(b => b.penalty(+i)); },
  undo() { const f = top(); if (f.sub !== null) { f.sub = null; render(); } else score(b => b.undo()); },
  async submit() { const f = top(), w = await ask('Quem finalizou?', '', [{ t: f.names[0], v: 0, main: true }, { t: f.names[1], v: 1, main: true }, { t: 'Cancelar' }]); if (w !== undefined) { if (run.engine.status === 'running') run.engine.pause(now()); f.sub = w; render(); } },
  saveFight() { const f = top(); db.fights.unshift({ id: C.uid(), date: Date.now(), names: f.names, scores: f.board.s, outcome: fightOutcome(f), duration: run.engine.elapsedTotal(now()) }); save('fights'); f.saved = true; render(); },
  async closeFight() { const f = top(); if (f.saved || run.engine.status === 'idle' && !f.board.past.length || await ask('Sair sem salvar?', '', [{ t: 'Sair sem salvar', v: 1, danger: true }, { t: 'Continuar' }])) { release(); pop(); } },
};
function saveWatch() { write('watch', watch); render(); }

// ---------- Campos ligados aos dados ----------
function target(p) {
  const [r, ...k] = p.split('.'), o = { set: db.settings, roll: ui.roll, pairs: ui.pairs, ed: top()?.t, fs: top(), rec: rec(top()?.recId) }[r];
  return [k.slice(0, -1).reduce((x, y) => x[y], o), k.at(-1), r];
}
const get = p => { const [o, k] = target(p); return o[k]; };
const set = (p, v) => { const [o, k] = target(p); o[k] = v; };
function changed(el, final) {
  const p = el.dataset.p;
  if (!p) return;
  const [o, k, r] = target(p);
  if (el.dataset.u) {
    const s = o[k], h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), v = +el.value;
    o[k] = { h: v * 3600 + s % 3600, m: h * 3600 + v * 60 + s % 60, s: h * 3600 + m * 60 + v }[el.dataset.u];
  } else o[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' || typeof o[k] === 'number' ? +el.value : el.value;
  if (r === 'set') { save('settings'); if (final && k === 'theme') theme(); }
  if (r === 'rec') save('workouts');
  if (final && el.tagName === 'SELECT' || final && el.type === 'checkbox') { if (p === 'ed.category' && el.value === '+') return newCategory(); render(); }
}
async function newCategory() {
  const t = top().t;
  t.category = 'Personalizado';
  dlg.innerHTML = '<form method="dialog"><h3>Nova categoria</h3><div class="card row" style="background:var(--key)"><input type="text" id="nc" maxlength="24" placeholder="Nome" aria-label="Nome da categoria"></div><button class="btn" value="ok">Criar</button><button class="btn alt" value="">Cancelar</button></form>';
  dlg.onclick = null;
  dlg.onclose = () => { dlg.onclose = null; const v = $('#nc')?.value.trim(); if (dlg.returnValue === 'ok' && v) t.category = v; render(); };
  dlg.showModal();
}
root.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { if (b.closest('label')) e.preventDefault(); A[b.dataset.a](b.dataset.v); } });
root.addEventListener('input', e => changed(e.target, false));
root.addEventListener('change', e => changed(e.target, true));
root.addEventListener('submit', e => {
  e.preventDefault();
  const base = $('#student').value.trim();
  if (!base) return;
  let name = base, n = 2;
  while (db.students.includes(name)) name = `${base} ${n++}`;
  db.students.push(name); save('students'); ui.pairs.list = [];
  render(); $('#student').focus();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    S.wakeAudio();
    if ((run && run.settings.keepScreenOn) || (watch.running && db.settings.keepScreenOn)) S.keepAwake(true);
    tick();
  } else checkpoint();
});
addEventListener('pagehide', checkpoint);
addEventListener('pointerdown', S.wakeAudio);
setInterval(() => { if (!run && watch.running) paint(); }, 50);

theme();
render();
navigator.storage?.persist?.();
window.speechSynthesis?.getVoices();
if ('serviceWorker' in navigator && !location.search.includes('teste')) navigator.serviceWorker.register('sw.js').catch(() => {});

// Treino interrompido: oferece continuar de onde parou.
const old = read('session', null);
if (old && Date.now() - old.savedAt < 24 * 3600e3) {
  const v = await ask('Treino interrompido', `O app foi fechado durante "${old.timer.name}".`, [{ t: 'Continuar de onde parou', v: 'go', main: true }, { t: 'Salvar no histórico', v: 'save' }, { t: 'Descartar', v: 'drop', danger: true }]);
  if (v === 'go') begin(old.timer, { list: old.list, engine: Engine.restore(old.engine), startedAt: old.startedAt });
  else {
    if (v === 'save') { db.workouts.unshift(makeRecord(old.timer, Engine.restore(old.engine), old.startedAt, false)); save('workouts'); render(); }
    if (v) write('session', null);
  }
} else if (old) write('session', null);
