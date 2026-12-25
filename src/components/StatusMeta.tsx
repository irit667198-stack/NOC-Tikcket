import React from 'react';
import { getPriorityMeta, getStatusMeta, isTicketOverdue } from '../shared/utils';
import type { Ticket } from '../shared/types';

export const TicketStatusText: React.FC<{ status: Ticket['status'] }> = ({ status }) => {
  const meta = getStatusMeta(status);
  return <span className={`font-medium whitespace-nowrap ${meta.textClass}`}>{meta.label}</span>;
};

export const TicketPriorityText: React.FC<{ priority: Ticket['priority'] }> = ({ priority }) => {
  const meta = getPriorityMeta(priority);
  const labelOnly = meta.shortLabel.replace(/^[A-Z]\d\s*/, '');
  return (
    <span className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap ${meta.textClass}`}>
      <span className="font-mono tabular-nums ltr-inline">{priority}</span>
      <span className="font-sans">{labelOnly}</span>
    </span>
  );
};

export const OverdueNotice: React.FC<{ ticket: Pick<Ticket, 'status' | 'slaDueAt' | 'firstResponseAt'> }> = ({ ticket }) => {
  if (!isTicketOverdue(ticket)) return null;
  return <span className="font-medium text-rose-700 whitespace-nowrap">تاخیر SLA</span>;
};

export const MetaDot: React.FC = () => (
  <span className="text-slate-300 select-none" aria-hidden="true">·</span>
);
