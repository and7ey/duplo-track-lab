import { useEffect, useMemo, useRef, useState } from 'react';
import { checkLayout } from './domain/verify';
import {
  expectedTarget,
  generateLayout,
  recommendation,
  type GenerateFailure,
} from './domain/generate';
import {
  formatDate,
  loadState,
  newRecord,
  plural,
  recentFingerprints,
  saveState,
  type AppState,
} from './domain/storage';
import { DEFAULT_INVENTORY, type Inventory, type LayoutRecord } from './domain/types';
import { totalLengthMm } from './domain/builder';
import { InventoryPanel } from './components/InventoryPanel';
import { TrackCanvas } from './components/TrackCanvas';
import { HistoryModal } from './components/HistoryModal';
import { TrackThumb } from './components/TrackThumb';
import { PartIcon } from './components/PieceShape';

function inventoryEquals(a: Inventory, b: Inventory): boolean {
  return (
    a.curve === b.curve &&
    a.straight === b.straight &&
    a.switch === b.switch &&
    a.level === b.level
  );
}

function countsLine(record: LayoutRecord): string {
  const c = record.layout.counts;
  const bits: string[] = [];
  bits.push(`${c.curve} ${plural(c.curve, 'кривая', 'кривые', 'кривых')}`);
  if (c.straight) bits.push(`${c.straight} ${plural(c.straight, 'прямая', 'прямые', 'прямых')}`);
  if (c.switch) bits.push(`${c.switch} ${plural(c.switch, 'стрелка', 'стрелки', 'стрелок')}`);
  if (c.level) bits.push(`${c.level} ${plural(c.level, 'переезд', 'переезда', 'переездов')}`);
  return bits.join(' · ');
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState(DEFAULT_INVENTORY));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GenerateFailure | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const initialised = useRef(false);
  const busyRef = useRef(false);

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
  }, [layout]);

  useEffect(() => {
    saveState(state);
  }, [state]);

  const target = expectedTarget(state.inventory, state.fraction);
  const advice = recommendation(state.inventory);
  const dirty =
    !!current &&
    (!inventoryEquals(current.inventory, state.inventory) ||
      current.fraction !== state.fraction);

  const runGenerate = (
    inventory: Inventory = state.inventory,
    fraction: number = state.fraction,
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNote(null);
    setPlaying(false);
    setSelected(null);

    window.setTimeout(() => {
      try {
        const result = generateLayout({
          inventory,
          fraction,
          avoid: recentFingerprints(state.history),
        });
        if (result.ok) {
          const record = newRecord(inventory, fraction, result.layout);
          setState((s) => ({
            ...s,
            inventory,
            fraction,
            history: [record, ...s.history].slice(0, 48),
            currentId: record.id,
          }));
          setNote(result.note ?? null);
        } else {
          setError(result);
        }
      } catch (err) {
        setError({
          ok: false,
          reason: 'Не получилось собрать трек.',
          advice:
            'Попробуй изменить количество деталей или нажать «Собрать другой трек».',
          missingCurves: 0,
        });
        console.error(err);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    }, 40);
  };

  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    if (!current) runGenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateInventory = (next: Inventory) => {
    setState((s) => ({ ...s, inventory: next }));
    setNote(null);
    setError(null);
  };

  const updateFraction = (fraction: number) => {
    setState((s) => ({ ...s, fraction }));
    setNote(null);
    setError(null);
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
    setHistoryOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
  };

  const clearHistory = () => {
    if (!window.confirm('Удалить все сохранённые треки? Детали останутся в наборе.')) {
      return;
    }
    setState((s) => ({ ...s, history: [], currentId: null }));
    setPlaying(false);
    setSelected(null);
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
        <a className="brand" href="./" aria-label="Дупло-Путь — на главную">
          <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="23" fill="none" stroke="#2a9d8f" strokeWidth="9" />
            <circle cx="32" cy="12" r="7" fill="#e14b3b" />
            <circle cx="52" cy="32" r="5" fill="#f2b705" />
            <circle cx="32" cy="32" r="5" fill="#24324d" />
          </svg>
          <span className="brand-text">
            <span className="brand-title">Дупло-Путь</span>
            <span className="brand-sub">конструктор железных дорог</span>
          </span>
        </a>
        <div className="header-actions">
          <button
            type="button"
            className="header-btn"
            onClick={() => setHistoryOpen(true)}
          >
            <span aria-hidden="true">◷</span> История
            {state.history.length > 0 && (
              <span className="count-pill">{state.history.length}</span>
            )}
          </button>
          <a className="header-btn ghost" href="#inventory">
            <span className="label-long">Мои детали</span>
            <span className="label-short">Детали</span>
          </a>
        </div>
      </header>

      <main className="shell">
        <section className="stage" id="stage" aria-label="Сгенерированный трек">
          <div className="stage-card">
            <div className="stage-top">
              <div className="stage-title">
                <p className="eyebrow">Твой трек</p>
                <h2>{layout ? layout.name : 'Пока пусто'}</h2>
                {layout && (
                  <p className="stage-meta">
                    {countsLine(current!)} · всего {layout.total}{' '}
                    {plural(layout.total, 'деталь', 'детали', 'деталей')}
                    {switchCount > 0 ? (
                      <> · поезд проедет обе ветки</>
                    ) : (
                      <> · {layout.lapsToCover} {plural(layout.lapsToCover, 'круг', 'круга', 'кругов')} до полного проезда</>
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
                  <span>Номера</span>
                </label>
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={state.route}
                    onChange={(e) =>
                      setState((s) => ({ ...s, route: e.target.checked }))
                    }
                  />
                  <span>Маршрут</span>
                </label>
                {layout && (
                  <button
                    type="button"
                    className="reroll-btn"
                    onClick={() => runGenerate()}
                    disabled={busy}
                  >
                    ↻ Другой трек
                  </button>
                )}
              </div>
            </div>

            {layout && check ? (
              <>
                <TrackCanvas
                  layout={layout}
                  check={check}
                  numbers={state.numbers}
                  showRoute={state.route}
                  playing={playing}
                  selected={selected}
                  onSelect={setSelected}
                  onTogglePlay={() => setPlaying((v) => !v)}
                />
                <div className="stage-bottom">
                  <div className="legend">
                    <span><i className="dot curve" /> кривая</span>
                    <span><i className="dot straight" /> прямая</span>
                    <span><i className="dot switch" /> стрелка</span>
                    <span><i className="dot level" /> переезд</span>
                  </div>
                  <div className="stage-stats">
                    <span>≈ {(totalLength / 1000).toFixed(1)} м пути</span>
                    <span>крупные детали: {layout.total}</span>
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
                <h3>Соберём первый трек?</h3>
                <p>
                  Отметь, какие рельсы у тебя есть, и нажми «Собрать трек». Мы
                  предложим замкнутую дорогу, по которой поезд проедет целиком.
                </p>
                <button type="button" className="generate-btn compact" onClick={() => runGenerate()}>
                  Собрать трек
                </button>
              </div>
            )}
            {busy && (
              <div className="busy-veil" aria-live="polite">
                <span className="spinner" />
                <span>Подбираю форму трека…</span>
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
                  Добавить {error.missingCurves}{' '}
                  {plural(error.missingCurves, 'кривую', 'кривые', 'кривых')}
                </button>
              )}
            </div>
          )}

          {note && <div className="callout soft-callout">{note}</div>}

          {selectedPiece && (
            <div className="selection-card">
              <div className="selection-icon">
                <PartIcon kind={selectedPiece.kind} width={92} height={56} />
              </div>
              <div>
                <strong>
                  Деталь {selectedPiece.id + 1} ·{' '}
                  {selectedPiece.kind === 'switch'
                    ? 'стрелка'
                    : selectedPiece.kind === 'curve'
                      ? 'кривая'
                      : selectedPiece.kind === 'level'
                        ? 'переезд'
                        : 'прямая'}
                </strong>
                <p>
                  {selectedNeighbours.length > 0
                    ? `Соединяется с деталями ${selectedNeighbours.join(' и ')}.`
                    : 'Соединения не найдены.'}
                  {selectedPiece.kind === 'switch' &&
                    ' Рычаг переключает левую и правую ветки.'}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSelected(null)}
                aria-label="Снять выделение"
              >
                ✕
              </button>
            </div>
          )}

          {layout && switchCount > 0 && (
            <div className="switch-tip">
              <span className="tip-badge">Стрелки</span>
              <p>
                У стрелки нет прямого проезда: поезд всегда уходит в левую или
                правую ветку. Переключи рычаг после круга — и он проедет вторую
                ветку. Кнопка «Поехали» показывает, как это происходит.
              </p>
            </div>
          )}

          <section className="mini-history">
            <div className="mini-history-head">
              <h3>Недавние треки</h3>
              {state.history.length > 0 && (
                <button type="button" className="text-btn" onClick={() => setHistoryOpen(true)}>
                  Все {state.history.length}
                </button>
              )}
            </div>
            {state.history.length === 0 ? (
              <p className="muted">Сгенерируй первый трек — он появится здесь.</p>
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
                    <span>{record.layout.name}</span>
                    <small>{formatDate(record.createdAt)}</small>
                  </button>
                ))}
              </div>
            )}
          </section>
        </section>

        <aside className="sidebar">
          <InventoryPanel
            inventory={state.inventory}
            fraction={state.fraction}
            busy={busy}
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
            <h3>Как это работает</h3>
            <ol>
              <li>
                <span>1</span>
                Отметь детали, которые лежат в коробке.
              </li>
              <li>
                <span>2</span>
                Выбери, какую долю путей хочется задействовать.
              </li>
              <li>
                <span>3</span>
                Получи замкнутый трек: поезд сможет проехать все ветки, если
                переключать стрелки.
              </li>
            </ol>
            <p className="howto-note">
              Трек можно приблизить двумя пальцами, сдвинуть и вернуть целиком
              кнопкой «Весь трек».
            </p>
          </section>

          <section className="panel facts">
            <h3>Размеры DUPLO</h3>
            <ul>
              <li><span>Прямая</span><strong>128 мм</strong></li>
              <li><span>Кривая</span><strong>30° · R 256 мм</strong></li>
              <li><span>Круг</span><strong>12 кривых</strong></li>
              <li><span>Стрелка</span><strong>2 дуги по 30°</strong></li>
            </ul>
            <p>
              Геометрия сверена с обмерами duplo-schienen.de, onemetre.net и
              каталогом Trackplanner. Мосты и крестовые пересечения в этой
              версии не используются — для них нужна отдельная модель высоты.
            </p>
          </section>
        </aside>
      </main>

      <footer className="app-footer">
        <p>
          LEGO® и DUPLO® — товарные знаки LEGO Group. Этот сайт — неофициальный
          проект для маленьких машинистов и не связан с LEGO Group.
        </p>
        <p>
          {layout
            ? `Сейчас открыт трек «${layout.name}», ${layout.total} ${plural(layout.total, 'деталь', 'детали', 'деталей')}.`
            : 'Выбери детали и собери первый трек.'}
        </p>
      </footer>

      <HistoryModal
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
