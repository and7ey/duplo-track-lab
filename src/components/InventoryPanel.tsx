import { Fragment, useState } from 'react';
import type { Inventory } from '../domain/types';
import { t, type Lang } from '../i18n';
import { PartIcon } from './PieceShape';

interface InventoryPanelProps {
  lang: Lang;
  inventory: Inventory;
  fraction: number;
  busy: boolean;
  dirty: boolean;
  hasLayout: boolean;
  target: number;
  recommendation: string | null;
  switchNotice: string | null;
  onInventory: (
    next: Inventory | ((prev: Inventory) => Inventory),
  ) => void;
  onFraction: (f: number) => void;
  onGenerate: () => void;
  onScrollToCanvas: () => void;
}

const FRACTIONS = [0.25, 0.5, 0.75, 1];
const FRACTION_LABELS = ['¼', '½', '¾'];


export function InventoryPanel({
  lang,
  inventory,
  fraction,
  busy,
  dirty,
  hasLayout,
  target,
  recommendation,
  switchNotice,
  onInventory,
  onFraction,
  onGenerate,
  onScrollToCanvas,
}: InventoryPanelProps) {
  const total =
    inventory.straight +
    inventory.curve +
    inventory.switch +
    inventory.level +
    inventory.crossing +
    inventory.bridge * 4;
  const [openSwitchInfo, setOpenSwitchInfo] = useState(false);
  const index = Math.max(0, FRACTIONS.indexOf(fraction));

  const rows: { key: keyof Inventory; labelKey: string; hintKey: string }[] = [
    { key: 'curve', labelKey: 'inv.curve', hintKey: 'inv.hint.curve' },
    { key: 'straight', labelKey: 'inv.straight', hintKey: 'inv.hint.straight' },
    { key: 'switch', labelKey: 'inv.switch', hintKey: 'inv.hint.switch' },
    { key: 'level', labelKey: 'inv.level', hintKey: 'inv.hint.level' },
    {
      key: 'crossing',
      labelKey: 'inv.crossing',
      hintKey: 'inv.hint.crossing',
    },
    { key: 'bridge', labelKey: 'inv.bridge', hintKey: 'inv.hint.bridge' },
  ];

  const update = (key: keyof Inventory, delta: number) => {
    onInventory((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(99, prev[key] + delta)),
    }));
  };

  const generateLabel = busy
    ? t(lang, 'inv.busy')
    : dirty
      ? t(lang, 'inv.rebuild')
      : hasLayout
        ? t(lang, 'inv.another')
        : t(lang, 'inv.generate');

  return (
    <section className="panel inventory-panel" id="inventory">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">{t(lang, 'inv.step1')}</p>
          <h2>{t(lang, 'inv.title')}</h2>
        </div>
        <span className="total-badge">
          {t(lang, 'inv.total', { n: total })}
        </span>
      </div>


      <div className="part-rows">
        {rows.map((row) => (
          <Fragment key={row.key}>
          <div className="part-row">
            <div className="part-icon-wrap">
              <PartIcon kind={row.key} />
            </div>
            <div className="part-meta">
              <span className="part-title-row">
                <span className="part-title">{t(lang, row.labelKey)}</span>
                {row.key === 'switch' && switchNotice && (
                  <button
                    type="button"
                    className="part-info-btn"
                    aria-label={t(lang, 'inv.switchInfo')}
                    aria-expanded={openSwitchInfo}
                    onClick={() => setOpenSwitchInfo((value) => !value)}
                  >
                    !
                  </button>
                )}
              </span>
              <span className="part-hint">{t(lang, row.hintKey)}</span>
            </div>
            <div className="stepper">
              <button
                type="button"
                aria-label={`${t(lang, 'inv.remove')}: ${t(lang, row.labelKey)}`}
                onClick={() => update(row.key, -1)}
                disabled={inventory[row.key] <= 0}
              >
                −
              </button>
              <output aria-live="polite">{inventory[row.key]}</output>
              <button
                type="button"
                aria-label={`${t(lang, 'inv.add')}: ${t(lang, row.labelKey)}`}
                onClick={() => update(row.key, 1)}
                disabled={inventory[row.key] >= 99}
              >
                +
              </button>
            </div>
          </div>
          {row.key === 'switch' && openSwitchInfo && switchNotice && (
            <div className="part-info-row">{switchNotice}</div>
          )}
          </Fragment>
        ))}
      </div>

      {recommendation && <p className="inline-warning">{recommendation}</p>}

      <div className="fraction-block">
        <div className="fraction-head">
          <div>
            <p className="eyebrow">{t(lang, 'inv.step2')}</p>
            <h3>{t(lang, 'inv.howMany')}</h3>
          </div>
          <span className="target-badge">
            {target < 12
              ? t(lang, 'inv.minTarget')
              : t(lang, 'inv.target', { n: target })}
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
          aria-label={t(lang, 'inv.fractionAria')}
        />
        <div className="fraction-labels">
          {[...FRACTION_LABELS, t(lang, 'inv.all')].map((label, i) => (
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
        {generateLabel}
      </button>

    </section>
  );
}
