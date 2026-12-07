import type { Inventory } from '../domain/types';
import { PRESETS } from '../domain/types';
import { PartIcon } from './PieceShape';

interface InventoryPanelProps {
  inventory: Inventory;
  fraction: number;
  busy: boolean;
  dirty: boolean;
  hasLayout: boolean;
  target: number;
  recommendation: string | null;
  onInventory: (next: Inventory) => void;
  onFraction: (f: number) => void;
  onGenerate: () => void;
  onScrollToCanvas: () => void;
}

const ROWS: {
  key: keyof Inventory;
  title: string;
  hint: string;
  min: number;
}[] = [
  { key: 'curve', title: 'Кривые', hint: '30° · 12 штук = круг', min: 0 },
  { key: 'straight', title: 'Прямые', hint: '128 мм', min: 0 },
  { key: 'switch', title: 'Стрелки', hint: 'Y-образные, ставятся парой', min: 0 },
  { key: 'level', title: 'Переезды', hint: 'по длине как прямая', min: 0 },
];

const FRACTIONS = [0.25, 0.5, 0.75, 1];
const FRACTION_LABELS = ['¼', '½', '¾', 'все'];

function sameInventory(a: Inventory, b: Inventory): boolean {
  return (
    a.curve === b.curve &&
    a.straight === b.straight &&
    a.switch === b.switch &&
    a.level === b.level
  );
}

export function InventoryPanel({
  inventory,
  fraction,
  busy,
  dirty,
  hasLayout,
  target,
  recommendation,
  onInventory,
  onFraction,
  onGenerate,
  onScrollToCanvas,
}: InventoryPanelProps) {
  const total =
    inventory.straight + inventory.curve + inventory.switch + inventory.level;
  const activePreset = PRESETS.find((p) => sameInventory(p.inventory, inventory));
  const index = Math.max(0, FRACTIONS.indexOf(fraction));

  const update = (key: keyof Inventory, delta: number) => {
    const next = { ...inventory, [key]: Math.max(0, Math.min(99, inventory[key] + delta)) };
    onInventory(next);
  };

  return (
    <section className="panel inventory-panel" id="inventory">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Шаг 1</p>
          <h2>Что у тебя есть?</h2>
        </div>
        <span className="total-badge">{total} шт.</span>
      </div>

      <div className="presets" aria-label="Быстрый выбор наборов">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset ${activePreset?.id === preset.id ? 'is-active' : ''}`}
            onClick={() => onInventory({ ...preset.inventory })}
            title={preset.hint}
          >
            <span>{preset.title}</span>
            <small>{preset.hint}</small>
          </button>
        ))}
      </div>

      <div className="part-rows">
        {ROWS.map((row) => (
          <div className="part-row" key={row.key}>
            <div className="part-icon-wrap">
              <PartIcon kind={row.key === 'level' ? 'level' : row.key} />
            </div>
            <div className="part-meta">
              <span className="part-title">{row.title}</span>
              <span className="part-hint">{row.hint}</span>
            </div>
            <div className="stepper">
              <button
                type="button"
                aria-label={`Убрать ${row.title}`}
                onClick={() => update(row.key, -1)}
                disabled={inventory[row.key] <= row.min}
              >
                −
              </button>
              <output aria-live="polite">{inventory[row.key]}</output>
              <button
                type="button"
                aria-label={`Добавить ${row.title}`}
                onClick={() => update(row.key, 1)}
                disabled={inventory[row.key] >= 99}
              >
                +
              </button>
            </div>
          </div>
        ))}
      </div>

      {inventory.switch % 2 === 1 && (
        <p className="inline-warning">
          Одна стрелка пока останется в запасе: в этой версии стрелки работают парой.
        </p>
      )}
      {recommendation && <p className="inline-warning">{recommendation}</p>}

      <div className="fraction-block">
        <div className="fraction-head">
          <div>
            <p className="eyebrow">Шаг 2</p>
            <h3>Сколько деталей взять?</h3>
          </div>
          <span className="target-badge">
            {target < 12 ? 'мин. 12 шт.' : `≈ ${target} шт.`}
          </span>
        </div>
        <input
          className="fraction-range"
          type="range"
          min={0}
          max={3}
          step={1}
          value={index}
          onChange={(e) => onFraction(FRACTIONS[Number(e.target.value)])}
          aria-label="Доля используемых деталей"
        />
        <div className="fraction-labels">
          {FRACTION_LABELS.map((label, i) => (
            <button
              key={label}
              type="button"
              className={index === i ? 'is-active' : ''}
              onClick={() => onFraction(FRACTIONS[i])}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="field-note">
          {target < 12
            ? `Замкнутый трек начинается с 12 деталей, поэтому соберём минимум, а не ${target}.`
            : `Возьмём примерно ${target} из ${total} деталей. Если ровно не получится — покажем ближайший замкнутый трек.`}
        </p>
      </div>

      <button
        type="button"
        className={`generate-btn ${dirty ? 'is-dirty' : ''}`}
        onClick={() => {
          onGenerate();
          onScrollToCanvas();
        }}
        disabled={busy}
      >
        <span className="spark" aria-hidden="true">
          ✦
        </span>
        {busy
          ? 'Собираю…'
          : dirty
            ? 'Пересобрать трек'
            : hasLayout
              ? 'Собрать другой трек'
              : 'Собрать трек'}
      </button>

      <p className="local-note">
        Детали и история сохраняются в этом браузере. Никаких аккаунтов и отправки
        данных.
      </p>
    </section>
  );
}
