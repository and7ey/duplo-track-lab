import { useEffect, useMemo, useRef, useState } from 'react';
import { checkLayout } from './domain/verify';
import {
  expectedTarget,
  recommendation,
  type GenerateFailure,
  type GenerateResult,
} from './domain/generate';
import { runSearch } from './domain/searchClient';
import type { SearchProgress } from './domain/searchProgress';
import {
  formatDate,
  hasSimpleOval,
  historyFingerprints,
  loadState,
  newRecord,
  recentFingerprints,
  saveState,
  type AppState,
} from './domain/storage';
import {
  DEFAULT_INVENTORY,
  PRESETS,
  type Inventory,
  type LayoutRecord,
} from './domain/types';
import {
  countUnit,
  describeCounts,
  layoutName,
  setDocumentLanguage,
  t,
  unitWord,
  type Lang,
} from './i18n';
import { totalLengthMm } from './domain/builder';
import { InventoryPanel } from './components/InventoryPanel';
import { TrackCanvas } from './components/TrackCanvas';
import { HistoryModal } from './components/HistoryModal';
import { TrackThumb } from './components/TrackThumb';
import { SearchBackdrop } from './components/SearchBackdrop';
import { PartIcon } from './components/PieceShape';

function inventoryEquals(a: Inventory, b: Inventory): boolean {
  return (
    a.curve === b.curve &&
    a.straight === b.straight &&
    a.switch === b.switch &&
    a.level === b.level &&
    a.crossing === b.crossing &&
    a.bridge === b.bridge
  );
}

function countsLine(record: LayoutRecord, lang: AppState['lang']): string {
  return describeCounts(lang, record.layout.counts);
}

function searchStatusText(lang: Lang, progress: SearchProgress): string {
  if (progress.phase === 'stage') {
    if (progress.family === 'port') return t(lang, 'stage.searchPort');
    if (progress.family === 'rewrite') return t(lang, 'stage.searchRewrite');
    if (progress.family === 'matching') return t(lang, 'stage.searchNetwork');
    return t(lang, 'stage.searchTemplates');
  }
  if (progress.family === 'matching') {
    if (progress.openPorts.length === 0) {
      return t(lang, 'stage.searchClosed');
    }
    return `${t(lang, 'stage.searchNetwork')} · ${t(
      lang,
      'stage.searchOpen',
      { n: progress.openPorts.length },
    )}`;
  }
  return `${t(lang, 'stage.searchVariant', {
    n: progress.batch,
  })} · ${countUnit(lang, progress.total, 'piece')}`;
}

function readForceFlags() {
  if (typeof window === 'undefined') {
    return { crossing: false, bridge: false, reverse: false, synth: false };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    crossing: params.has('crossing'),
    bridge: params.has('bridge'),
    reverse: params.has('reverse'),
    synth: params.has('synth'),
  };
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState(DEFAULT_INVENTORY));
  const [busy, setBusy] = useState(false);
  const [generalOnly, setGeneralOnly] = useState(false);
  // Последний реальный кадр поиска: что уже собрано и какие порты открыты.
  const [searchProgress, setSearchProgress] =
    useState<SearchProgress | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAtRef = useRef(0);
  const prefetchedRef = useRef<{
    result: GenerateResult;
    key: string;
    historyLength: number;
  } | null>(null);
  const prefetchTokenRef = useRef(0);
  const prefetchingRef = useRef(false);
  const [error, setError] = useState<GenerateFailure | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<'history' | 'simple-oval' | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const initialised = useRef(false);
  const busyRef = useRef(false);
  const lang = state.lang;
  const forceOnceRef = useRef(readForceFlags());

  const current = useMemo(
    () => state.history.find((r) => r.id === state.currentId) ?? null,
    [state.history, state.currentId],
  );
  const layout = current?.layout ?? null;
  const check = useMemo(() => {
    if (!layout) return null;
    return checkLayout(layout.pieces, layout.joints, {
      piece: 0,
      entry: layout.startEntry,
    });
    // Положение стрелок не влияет на проверку проезда; не пересчитываем
    // маршрут при каждом тапе по стрелке.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout?.fingerprint]);

  useEffect(() => {
    saveState(state);
  }, [state]);

  useEffect(() => {
    setDocumentLanguage(lang);
  }, [lang]);

  // Пока идёт поиск, секунды тикают независимо от кадров воркера:
  // даже длинная A*-ветка не выглядит как «всё замерло».
  useEffect(() => {
    if (!busy) return;
    const tick = () =>
      setElapsedMs(performance.now() - startedAtRef.current);
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [busy]);

  const target = expectedTarget(state.inventory, state.fraction);
  const advice = recommendation(state.inventory, lang);
  const dirty =
    !!current &&
    (!inventoryEquals(current.inventory, state.inventory) ||
      current.fraction !== state.fraction);

  const searchKey = (
    inventory: Inventory,
    fraction: number,
    only: boolean,
  ) => `${JSON.stringify(inventory)}|${fraction}|${only}`;

  const searchOptions = (
    inventory: Inventory,
    fraction: number,
    history: LayoutRecord[],
    only: boolean,
    language: Lang,
  ) => ({
    inventory,
    fraction,
    avoid: recentFingerprints(history),
    seen: historyFingerprints(history),
    seenSimpleOval: hasSimpleOval(history),
    nameKeyCounts: history.reduce<Record<string, number>>((acc, record) => {
      const key = record.layout.nameKey ?? 'other';
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
    maxSeenTotal: history.reduce(
      (max, record) => Math.max(max, record.layout.total),
      0,
    ),
    previousSwitchCount: history[0]?.layout.counts.switch,
    generalOnly: only,
    forceCrossing: forceOnceRef.current.crossing,
    forceBridge: forceOnceRef.current.bridge,
    reverseJunctions: forceOnceRef.current.reverse,
    reverseSynthesis: forceOnceRef.current.synth,
    lang: language,
  });

  const clearForceFlags = () => {
    forceOnceRef.current = {
      crossing: false,
      bridge: false,
      reverse: false,
      synth: false,
    };
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    for (const key of ['crossing', 'bridge', 'reverse', 'synth']) {
      url.searchParams.delete(key);
    }
    const query = url.searchParams.toString();
    window.history.replaceState(
      {},
      '',
      `${url.pathname}${query ? `?${query}` : ''}${url.hash}`,
    );
  };

  const applyResult = (
    result: GenerateResult,
    inventory: Inventory,
    fraction: number,
  ): { history: LayoutRecord[] } | null => {
    if (!result.ok) {
      setRepeat(null);
      setError(result);
      return null;
    }
    const record = newRecord(inventory, fraction, result.layout);
    const history = [record, ...state.history].slice(0, 48);
    setState((s) => ({
      ...s,
      inventory,
      fraction,
      history: [record, ...s.history].slice(0, 48),
      currentId: record.id,
    }));
    setError(null);
    setNote(result.note ?? null);
    setRepeat(result.repeatKind ?? null);
    setPlaying(false);
    setSelected(null);
    setSearchProgress(null);
    clearForceFlags();
    return { history };
  };

  const schedulePrefetch = (
    inventory: Inventory,
    fraction: number,
    history: LayoutRecord[],
    only: boolean,
  ) => {
    const token = ++prefetchTokenRef.current;
    prefetchingRef.current = true;
    prefetchedRef.current = null;
    runSearch(searchOptions(inventory, fraction, history, only, lang))
      .then((result) => {
        if (token !== prefetchTokenRef.current) return;
        if (result.ok) {
          prefetchedRef.current = {
            result,
            key: searchKey(inventory, fraction, only),
            historyLength: history.length,
          };
        }
      })
      .catch(() => {
        // Фоновый прогрев не должен показывать ошибку пользователю.
      })
      .finally(() => {
        if (token === prefetchTokenRef.current) {
          prefetchingRef.current = false;
        }
      });
  };

  const runGenerate = (
    inventory: Inventory = state.inventory,
    fraction: number = state.fraction,
  ) => {
    if (busyRef.current) return;
    const key = searchKey(inventory, fraction, generalOnly);
    const ready = prefetchedRef.current;
    if (
      ready &&
      ready.key === key &&
      ready.historyLength === state.history.length &&
      ready.result.ok
    ) {
      prefetchedRef.current = null;
      prefetchTokenRef.current++;
      const applied = applyResult(ready.result, inventory, fraction);
      if (applied) {
        schedulePrefetch(inventory, fraction, applied.history, generalOnly);
      }
      return;
    }
    prefetchedRef.current = null;
    prefetchTokenRef.current++;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNote(null);
    setRepeat(null);
    setPlaying(false);
    setSelected(null);
    setSearchProgress(null);
    setElapsedMs(0);
    startedAtRef.current = performance.now();

    window.setTimeout(async () => {
      try {
        const result = await runSearch(
          searchOptions(
            inventory,
            fraction,
            state.history,
            generalOnly,
            lang,
          ),
          (progress) => setSearchProgress(progress),
        );
        const applied = applyResult(result, inventory, fraction);
        if (applied) {
          schedulePrefetch(inventory, fraction, applied.history, generalOnly);
        }
      } catch (err) {
        setError({
          ok: false,
          reason: t(lang, 'gen.error.generic.title'),
          advice: t(lang, 'gen.error.generic.advice'),
          missingCurves: 0,
        });
        console.error(err);
      } finally {
        // Не мигаем лоадером, если поиск занял считанные миллисекунды.
        const wait = Math.max(
          0,
          300 - (performance.now() - startedAtRef.current),
        );
        window.setTimeout(() => {
          busyRef.current = false;
          setBusy(false);
          setSearchProgress(null);
        }, wait);
      }
    }, 40);
  };

  // Смена инвентаря или режима делает фоновый прогрев недействительным.
  useEffect(() => {
    prefetchedRef.current = null;
    prefetchTokenRef.current++;
  }, [state.inventory, state.fraction, generalOnly]);

  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    const presetId = new URLSearchParams(window.location.search).get('preset');
    const preset = PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setState((s) => ({
        ...s,
        inventory: { ...preset.inventory },
        fraction: 1,
      }));
      runGenerate({ ...preset.inventory }, 1);
    } else if (!current) {
      const forced = forceOnceRef.current;
      // Если в URL просят конкретный тип трека, не тратим этот запрос
      // на стартовую генерацию с инвентарём по умолчанию.
      if (!forced.crossing && !forced.bridge && !forced.reverse && !forced.synth) {
        runGenerate();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateInventory = (
    next: Inventory | ((prev: Inventory) => Inventory),
  ) => {
    setState((s) => ({
      ...s,
      inventory:
        typeof next === 'function' ? next(s.inventory) : next,
    }));
    setNote(null);
    setError(null);
    setRepeat(null);
  };

  const updateFraction = (fraction: number) => {
    setState((s) => ({ ...s, fraction }));
    setNote(null);
    setError(null);
    setRepeat(null);
  };

  const openRecord = (record: LayoutRecord) => {
    setState((s) => ({
      ...s,
      currentId: record.id,
      inventory: { ...record.inventory },
      fraction: record.fraction,
    }));
    setPlaying(false);
    setSelected(null);
    setError(null);
    setNote(null);
    setRepeat(null);
    setHistoryOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleSwitch = (pieceId: number) => {
    setState((s) => {
      const history = s.history.map((record) => {
        if (record.id !== s.currentId) return record;
        return {
          ...record,
          layout: {
            ...record.layout,
            pieces: record.layout.pieces.map((piece) =>
              piece.id === pieceId && piece.kind === 'switch'
                ? {
                    ...piece,
                    switchState: (piece.switchState === 0 ? 1 : 0) as 0 | 1,
                  }
                : piece,
            ),
          },
        };
      });
      return { ...s, history };
    });
  };

  const deleteRecord = (id: string) => {
    setState((s) => {
      const history = s.history.filter((r) => r.id !== id);
      return {
        ...s,
        history,
        currentId:
          s.currentId === id ? history[0]?.id ?? null : s.currentId,
      };
    });
    setPlaying(false);
    setSelected(null);
    setNote(null);
    setRepeat(null);
  };

  const clearHistory = () => {
    if (!window.confirm(t(lang, 'history.confirm'))) {
      return;
    }
    setState((s) => ({ ...s, history: [], currentId: null }));
    setPlaying(false);
    setSelected(null);
    setNote(null);
    setRepeat(null);
    setHistoryOpen(false);
  };

  const selectedPiece =
    selected !== null && layout
      ? layout.pieces.find((p) => p.id === selected) ?? null
      : null;
  const selectedNeighbours =
    selectedPiece && layout
      ? layout.joints
          .filter(
            (j) => j.a.piece === selectedPiece.id || j.b.piece === selectedPiece.id,
          )
          .map((j) =>
            j.a.piece === selectedPiece.id ? j.b.piece + 1 : j.a.piece + 1,
          )
      : [];

  const switchCount = layout?.counts.switch ?? 0;
  const totalLength = layout ? totalLengthMm(layout.pieces) : 0;

  return (
    <div className="app">
      <header className="app-header">
        <a className="brand" href="./" aria-label={t(lang, 'brand.title')}>
          <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="23" fill="none" stroke="#2a9d8f" strokeWidth="9" />
            <circle cx="32" cy="12" r="7" fill="#e14b3b" />
            <circle cx="52" cy="32" r="5" fill="#f2b705" />
            <circle cx="32" cy="32" r="5" fill="#24324d" />
          </svg>
          <span className="brand-text">
            <span className="brand-title">{t(lang, 'brand.title')}</span>
            <span className="brand-sub">{t(lang, 'brand.sub')}</span>
          </span>
        </a>
        <div className="header-actions">
          <button
            type="button"
            className="header-btn lang-btn"
            aria-label={t(lang, 'header.lang')}
            onClick={() => {
              setNote(null);
              setError(null);
              setState((s) => ({
                ...s,
                lang: s.lang === 'ru' ? 'en' : 'ru',
              }));
            }}
          >
            {lang === 'ru' ? 'EN' : 'RU'}
          </button>
          <button
            type="button"
            className="header-btn"
            onClick={() => setHistoryOpen(true)}
          >
            <span aria-hidden="true">◷</span>
            <span className="history-label">
              {' '}
              {t(lang, 'header.history')}
            </span>
            {state.history.length > 0 && (
              <span className="count-pill">{state.history.length}</span>
            )}
          </button>
          <a className="header-btn ghost" href="#inventory">
            <span className="label-long">{t(lang, 'header.parts')}</span>
            <span className="label-short">{t(lang, 'header.partsShort')}</span>
          </a>
        </div>
      </header>

      <main className="shell">
        <section
          className="stage"
          id="stage"
          aria-label={layout ? layoutName(lang, layout.nameKey, layout.name) : t(lang, 'stage.empty')}
        >
          <div className="stage-card">
            <div className="stage-top">
              <div className="stage-title">
                <p className="eyebrow">{t(lang, 'stage.eyebrow')}</p>
                <h2>
                  {layout
                    ? layoutName(lang, layout.nameKey, layout.name)
                    : t(lang, 'stage.empty')}
                </h2>
                {layout && (
                  <p className="stage-meta">
                    {countsLine(current!, lang)} ·{' '}
                    {t(lang, 'stage.total', {
                      n: countUnit(lang, layout.total, 'piece'),
                    })}
                    {switchCount > 0 ? (
                      <> · {t(lang, 'stage.bothBranches')}</>
                    ) : (
                      <>
                        {' '}
                        ·{' '}
                        {t(lang, 'stage.laps', {
                          n: countUnit(lang, layout.lapsToCover, 'lap'),
                        })}
                      </>
                    )}
                  </p>
                )}
              </div>
              <div className="stage-toggles">
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={state.numbers}
                    onChange={(e) =>
                      setState((s) => ({ ...s, numbers: e.target.checked }))
                    }
                  />
                  <span>{t(lang, 'stage.numbers')}</span>
                </label>
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={state.route}
                    onChange={(e) =>
                      setState((s) => ({ ...s, route: e.target.checked }))
                    }
                  />
                  <span>{t(lang, 'stage.route')}</span>
                </label>
                {layout && (
                  <button
                    type="button"
                    className="reroll-btn"
                    onClick={() => runGenerate()}
                    disabled={busy}
                  >
                    ↻ {t(lang, 'stage.another')}
                  </button>
                )}
              </div>
            </div>

            {layout && check ? (
              <>
                <TrackCanvas
                  lang={lang}
                  layout={layout}
                  numbers={state.numbers}
                  showRoute={state.route}
                  playing={playing}
                  selected={selected}
                  onSelect={setSelected}
                  onToggleSwitch={toggleSwitch}
                  onTogglePlay={() => setPlaying((v) => !v)}
                />
                <div className="stage-bottom">
                  <div className="legend">
                    <span><i className="dot curve" /> {t(lang, 'stage.legend.curve')}</span>
                    <span><i className="dot straight" /> {t(lang, 'stage.legend.straight')}</span>
                    <span><i className="dot switch" /> {t(lang, 'stage.legend.switch')}</span>
                    <span><i className="dot level" /> {t(lang, 'stage.legend.level')}</span>
                    <span><i className="dot crossing" /> {t(lang, 'stage.legend.crossing')}</span>
                    <span><i className="dot bridge" /> {t(lang, 'stage.legend.bridge')}</span>
                  </div>
                  <div className="stage-stats">
                    <span>
                      {t(lang, 'stage.length', {
                        n: (totalLength / 1000).toFixed(1),
                      })}
                    </span>
                    <span>{t(lang, 'stage.pieces', { n: layout.total })}</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-stage">
                <div className="empty-drawing">
                  <svg viewBox="0 0 240 160" aria-hidden="true">
                    <ellipse cx="120" cy="112" rx="86" ry="34" fill="#efe6d2" />
                    <circle cx="120" cy="82" r="48" fill="none" stroke="#c9d2cf" strokeWidth="16" strokeDasharray="18 14" />
                    <path d="M 120 34 v 20" stroke="#2a9d8f" strokeWidth="8" strokeLinecap="round" />
                    <rect x="96" y="44" width="48" height="30" rx="8" fill="#e14b3b" />
                    <circle cx="108" cy="80" r="6" fill="#24324d" />
                    <circle cx="134" cy="80" r="6" fill="#24324d" />
                  </svg>
                </div>
                <h3>{t(lang, 'stage.emptyTitle')}</h3>
                <p>{t(lang, 'stage.emptyText')}</p>
                <button type="button" className="generate-btn compact" onClick={() => runGenerate()}>
                  {t(lang, 'stage.emptyButton')}
                </button>
              </div>
            )}
            {busy && (
              <div className="busy-veil" aria-live="polite">
                <SearchBackdrop progress={searchProgress} />
                <span className="spinner" />
                <span>{t(lang, 'stage.busy')}</span>
                {searchProgress && (
                  <span
                    className="search-status"
                    data-phase={searchProgress.phase}
                    data-family={searchProgress.family}
                    data-open={searchProgress.openPorts.length}
                  >
                    {searchStatusText(lang, searchProgress)}
                    {elapsedMs > 800 &&
                      ` · ${t(lang, 'stage.searchElapsed', {
                        n: (elapsedMs / 1000).toFixed(1),
                      })}`}
                  </span>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="callout error-callout">
              <div>
                <strong>{error.reason}</strong>
                <p>{error.advice}</p>
              </div>
              {error.missingCurves > 0 && (
                <button
                  type="button"
                  className="mini-btn primary"
                  onClick={() => {
                    const next = {
                      ...state.inventory,
                      curve: state.inventory.curve + error.missingCurves,
                    };
                    updateInventory(next);
                    setError(null);
                    runGenerate(next, state.fraction);
                  }}
                >
                  {t(lang, 'inv.add')}{' '}
                  {countUnit(lang, error.missingCurves, 'curve')}
                </button>
              )}
            </div>
          )}

          {!busy && note && (
            <div className="callout soft-callout">{note}</div>
          )}

          {!busy && repeat && (
            <div className="callout repeat-callout">
              <div>
                <strong>
                  {t(
                    lang,
                    repeat === 'simple-oval'
                      ? 'repeat.simple.title'
                      : 'repeat.history.title',
                  )}
                </strong>
                <p>
                  {t(
                    lang,
                    repeat === 'simple-oval'
                      ? 'repeat.simple.text'
                      : 'repeat.history.text',
                  )}
                </p>
              </div>
            </div>
          )}

          {selectedPiece && (
            <div className="selection-card">
              <div className="selection-icon">
                <PartIcon kind={selectedPiece.kind} width={92} height={56} />
              </div>
              <div>
                <strong>
                  {t(lang, 'sel.piece', {
                    n: selectedPiece.id + 1,
                    type: unitWord(lang, 1, selectedPiece.kind),
                  })}
                </strong>
                <p>
                  {selectedNeighbours.length > 0
                    ? t(lang, 'sel.connects', {
                        list: selectedNeighbours.join(', '),
                      })
                    : t(lang, 'sel.none')}
                  {selectedPiece.kind === 'switch' && (
                    <>
                      {' '}
                      {t(
                        lang,
                        selectedPiece.switchState === 0
                          ? 'sel.switch.left'
                          : 'sel.switch.right',
                      )}
                    </>
                  )}
                  {selectedPiece.kind === 'bridge' &&
                    (selectedPiece.bridgeSpan ?? 0) > 0 && (
                      <>
                        {' '}
                        {t(lang, 'sel.bridgeSpan', {
                          n: selectedPiece.bridgeSpan ?? 0,
                        })}
                      </>
                    )}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSelected(null)}
                aria-label={t(lang, 'sel.clear')}
              >
                ✕
              </button>
            </div>
          )}

          {layout && switchCount > 0 && (
            <div className="switch-tip">
              <span className="tip-badge">{t(lang, 'tip.switches')}</span>
              <p>{t(lang, 'tip.text')}</p>
            </div>
          )}

          <section className="mini-history">
            <div className="mini-history-head">
              <h3>{t(lang, 'mini.recent')}</h3>
              {state.history.length > 0 && (
                <button type="button" className="text-btn" onClick={() => setHistoryOpen(true)}>
                  {t(lang, 'mini.all', { n: state.history.length })}
                </button>
              )}
            </div>
            {state.history.length === 0 ? (
              <p className="muted">{t(lang, 'mini.empty')}</p>
            ) : (
              <div className="mini-history-row">
                {state.history.slice(0, 4).map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    className={`mini-track ${record.id === state.currentId ? 'is-current' : ''}`}
                    onClick={() => openRecord(record)}
                  >
                    <TrackThumb layout={record.layout} />
                    <span>
                      {layoutName(lang, record.layout.nameKey, record.layout.name)}
                    </span>
                    <small>{formatDate(record.createdAt, lang)}</small>
                  </button>
                ))}
              </div>
            )}
          </section>
        </section>

        <aside className="sidebar">
          <InventoryPanel
            lang={lang}
            inventory={state.inventory}
            fraction={state.fraction}
            busy={busy}
            generalOnly={generalOnly}
            onGeneralOnly={setGeneralOnly}
            dirty={dirty}
            hasLayout={!!current}
            target={target}
            recommendation={advice}
            onInventory={updateInventory}
            onFraction={updateFraction}
            onGenerate={() => runGenerate()}
            onScrollToCanvas={() => {
              if (window.matchMedia('(max-width: 1120px)').matches) {
                document
                  .getElementById('stage')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
          />

          <section className="panel howto">
            <h3>{t(lang, 'how.title')}</h3>
            <ol>
              <li>
                <span>1</span>
                {t(lang, 'how.step1')}
              </li>
              <li>
                <span>2</span>
                {t(lang, 'how.step2')}
              </li>
              <li>
                <span>3</span>
                {t(lang, 'how.step3')}
              </li>
            </ol>
            <p className="howto-note">{t(lang, 'how.note')}</p>
          </section>

          <section className="panel facts">
            <h3>{t(lang, 'facts.title')}</h3>
            <ul>
              <li><span>{t(lang, 'facts.straight')}</span><strong>{t(lang, 'facts.straightValue')}</strong></li>
              <li><span>{t(lang, 'facts.curve')}</span><strong>{t(lang, 'facts.curveValue')}</strong></li>
              <li><span>{t(lang, 'facts.circle')}</span><strong>{t(lang, 'facts.circleValue')}</strong></li>
              <li><span>{t(lang, 'facts.switch')}</span><strong>{t(lang, 'facts.switchValue')}</strong></li>
              <li><span>{t(lang, 'facts.bridge')}</span><strong>{t(lang, 'facts.bridgeValue')}</strong></li>
            </ul>
            <p>{t(lang, 'facts.source')}</p>
          </section>
        </aside>
      </main>

      <footer className="app-footer">
        <p>{t(lang, 'footer.tm')}</p>
        <p>
          {layout
            ? t(lang, 'footer.current', {
                name: layoutName(lang, layout.nameKey, layout.name),
                n: countUnit(lang, layout.total, 'piece'),
              })
            : t(lang, 'footer.empty')}
        </p>
      </footer>

      <HistoryModal
        lang={lang}
        open={historyOpen}
        records={state.history}
        currentId={state.currentId}
        onOpen={openRecord}
        onDelete={deleteRecord}
        onClear={clearHistory}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
}
