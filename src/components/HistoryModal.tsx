import { useEffect } from 'react';
import type { LayoutRecord } from '../domain/types';
import { formatDate, plural } from '../domain/storage';
import { TrackThumb } from './TrackThumb';

interface HistoryModalProps {
  open: boolean;
  records: LayoutRecord[];
  currentId: string | null;
  onOpen: (record: LayoutRecord) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function HistoryModal({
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
            <p className="eyebrow">Твоя коллекция</p>
            <h2 id="history-title">Собранные треки</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>

        {records.length === 0 ? (
          <div className="empty-history">
            <span aria-hidden="true">◯</span>
            <p>Здесь появятся треки, которые ты соберёшь.</p>
          </div>
        ) : (
          <>
            <p className="history-note">
              Храним последние {48} треков. Свежие генерации не повторяют то, что уже
              было за последние дни.
            </p>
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
                      <strong>{record.layout.name}</strong>
                      <span>{formatDate(record.createdAt)}</span>
                    </div>
                    <p>
                      {record.layout.total}{' '}
                      {plural(record.layout.total, 'деталь', 'детали', 'деталей')}
                      {' · '}
                      {record.layout.counts.curve}{' '}
                      {plural(record.layout.counts.curve, 'кривая', 'кривые', 'кривых')}
                      {record.layout.counts.switch > 0 &&
                        ` · ${record.layout.counts.switch} ${plural(
                          record.layout.counts.switch,
                          'стрелка',
                          'стрелки',
                          'стрелок',
                        )}`}
                    </p>
                    <div className="history-actions">
                      <button
                        type="button"
                        className="mini-btn primary"
                        onClick={() => onOpen(record)}
                      >
                        Открыть
                      </button>
                      <button
                        type="button"
                        className="mini-btn ghost"
                        onClick={() => onDelete(record.id)}
                      >
                        Удалить
                      </button>
                      {record.id === currentId && <span className="current-pill">сейчас</span>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <button type="button" className="clear-history" onClick={onClear}>
              Очистить историю
            </button>
          </>
        )}
      </div>
    </div>
  );
}
