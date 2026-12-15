import React from 'react';
import { Badge } from './UI/Badge';
import { useAIStatus } from '../hooks/useAIStatus';

const LOOK = {
  ready: { tone: 'success', label: 'AI ready', dot: 'bg-success' },
  busy: { tone: 'warning', label: 'AI busy', dot: 'bg-warning' },
  exhausted: { tone: 'danger', label: 'AI limit reached', dot: 'bg-danger' },
};

const AIStatusBadge = ({ apiBase }) => {
  const { status, message } = useAIStatus(apiBase);
  const look = LOOK[status] || LOOK.ready;
  return (
    <Badge tone={look.tone} dot title={message} aria-label={`${look.label}. ${message || ''}`}>
      {look.label}
    </Badge>
  );
};

/** The same state as a quiet sidebar row (a dot alone in the collapsed sidebar). */
export function AIStatusRow({ apiBase, rail = false }) {
  const { status, message } = useAIStatus(apiBase);
  const look = LOOK[status] || LOOK.ready;
  const label = look.label === 'AI ready' ? 'AI scoring ready' : look.label;
  return (
    <div
      role="status"
      title={message}
      className={`flex h-9 items-center text-sm text-ink-muted ${rail ? 'w-10 justify-center' : 'gap-3 px-2.5'}`}
    >
      <span aria-hidden="true" className="flex w-[18px] justify-center">
        <span className={`w-2 h-2 rounded-full ${look.dot}`} />
      </span>
      <span className={rail ? 'sr-only' : 'truncate'}>{label}</span>
    </div>
  );
}

export default AIStatusBadge;
