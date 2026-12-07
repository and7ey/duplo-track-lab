import { useEffect } from 'react';
import type { LayoutRecord } from '../domain/types';
import { formatDate } from '../domain/storage';
import {
  countUnit,
  describeCounts,
  layoutName,
  t,
  type Lang,
} from '../i18n';
import { TrackThumb } from './TrackThumb';

interface HistoryModalProps {
  lang: Lang;
  open: boolean;
  records: LayoutRecord[];
  currentId: string | null;
  onOpen: (record: LayoutRecord) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function HistoryModal({
  lang,
  open,
  records,
  currentId,
  onOpen,
  onDelete,
  onClear,
  onClose,
}: HistoryModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal history-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <p className="eyebrow">{t(lang, 'history.eyebrow')}</p>
            <h2 id="history-title">{t(lang, 'history.title')}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t(lang, 'history.close')}
          >
            ✕
          </button>
        </div>

        {records.length === 0 ? (
          <div className="empty-history">
            <span aria-hidden="true">◯</span>
            <p>{t(lang, 'history.empty')}</p>
          </div>
        ) : (
          <>
            <p className="history-note">{t(lang, 'history.note')}</p>
            <ul className="history-list">
              {records.map((record) => (
                <li
                  key={record.id}
                  className={`history-item ${record.id === currentId ? 'is-current' : ''}`}
                >
                  <div className="history-thumb">
                    <TrackThumb layout={record.layout} />
                  </div>
                  <div className="history-body">
                    <div className="history-title-row">
                      <strong>
                        {layoutName(lang, record.layout.nameKey, record.layout.name)}
                      </strong>
                      <span>{formatDate(record.createdAt, lang)}</span>
                    </div>
                    <p>
                      {countUnit(lang, record.layout.total, 'piece')}
                      {' · '}
                      {describeCounts(lang, record.layout.counts)}
                    </p>
                    <div className="history-actions">
                      <button
                        type="button"
                        className="mini-btn primary"
                        onClick={() => onOpen(record)}
                      >
                        {t(lang, 'history.open')}
                      </button>
                      <button
                        type="button"
                        className="mini-btn ghost"
                        onClick={() => onDelete(record.id)}
                      >
                        {t(lang, 'history.delete')}
                      </button>
                      {record.id === currentId && (
                        <span className="current-pill">{t(lang, 'history.current')}</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <button type="button" className="clear-history" onClick={onClear}>
              {t(lang, 'history.clear')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
