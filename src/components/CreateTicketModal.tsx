import React, { useEffect, useMemo, useState } from 'react';
import { Paperclip, Search, Terminal, X } from 'lucide-react';
import { apiRequest, uploadAttachments } from '../lib/api';
import type { Organization, Ticket, TicketCategory, TicketPriority, User } from '../shared/types';
import {
  normalizeDigits,
  renderSmsTemplate,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
} from '../shared/utils';

interface Props {
  open: boolean;
  user: User;
  organizations: Organization[];
  onClose: () => void;
  onCreated: (ticket: Ticket) => void;
  onOpenSystemInfo: () => void;
}

const DEFAULT_BEHALF_TEMPLATE =
  '{customerName} گرامی، تیکت شما با کد [NOC] در سامانه پشتیبانی دهکده مجازی وب ثبت و به کارشناس {techName} ارجاع شد.';

export const CreateTicketModal: React.FC<Props> = ({
  open,
  user,
  organizations,
  onClose,
  onCreated,
  onOpenSystemInfo,
}) => {
  const isStaff = user.role === 'admin' || user.role === 'technician';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TicketCategory>('cisco_routing_switching');
  const [priority, setPriority] = useState<TicketPriority>('P2');
  const [organizationId, setOrganizationId] = useState(user.organizationId || '');
  const [deviceName, setDeviceName] = useState('');
  const [deviceIp, setDeviceIp] = useState('');
  const [deviceLocation, setDeviceLocation] = useState('');
  const [files, setFiles] = useState<File[]>([]);

  // Staff "create on behalf of customer" state
  const [customers, setCustomers] = useState<User[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [assignToSelf, setAssignToSelf] = useState(true);
  const [sendSms, setSendSms] = useState(true);
  const [smsText, setSmsText] = useState('');
  const [smsEdited, setSmsEdited] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setTitle('');
    setDescription('');
    setDeviceName('');
    setDeviceIp('');
    setDeviceLocation('');
    setFiles([]);
    setOrganizationId(user.organizationId || '');
    setSelectedCustomerId('');
    setCustomerName('');
    setCustomerMobile('');
    setSmsEdited(false);
    setAssignToSelf(true);
    setSendSms(true);

    if (isStaff) {
      apiRequest<{ users: User[] }>('/api/users?role=customer')
        .then((d) => setCustomers(d.users))
        .catch(() => {});
    }
  }, [open, isStaff, user.organizationId]);

  useEffect(() => {
    if (!isStaff || smsEdited) return;
    const preview = renderSmsTemplate(DEFAULT_BEHALF_TEMPLATE, {
      customerName: customerName || 'مشتری گرامی',
      techName: assignToSelf ? user.fullName : 'تیم فنی NOC',
    });
    setSmsText(preview);
  }, [isStaff, customerName, assignToSelf, user.fullName, smsEdited]);

  const filteredCustomers = useMemo(() => {
    const q = normalizeDigits(customerSearch.trim()).toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.mobile.includes(q) ||
        (c.organizationName || '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  if (!open) return null;

  const pickCustomer = (c: User) => {
    setSelectedCustomerId(c.id);
    setCustomerName(c.fullName);
    setCustomerMobile(c.mobile);
    if (c.organizationId) setOrganizationId(c.organizationId);
    setCustomerSearch('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        organizationId: organizationId || null,
        deviceName: deviceName.trim(),
        deviceIp: normalizeDigits(deviceIp.trim()),
        deviceLocation: deviceLocation.trim(),
        ...(isStaff
          ? {
              createdOnBehalf: true,
              customerId: selectedCustomerId || null,
              customerName: customerName.trim() || 'مشتری',
              customerMobile: normalizeDigits(customerMobile.trim()),
              assignToSelf,
              sendSms,
              smsText: sendSms ? smsText.trim() : '',
            }
          : {}),
      };
      const res = await apiRequest<{ ticket: Ticket; smsStatus?: string }>('/api/tickets', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (files.length > 0) {
        await uploadAttachments('ticket', res.ticket.id, files);
        const refreshed = await apiRequest<{ ticket: Ticket }>(`/api/tickets/${res.ticket.id}`);
        onCreated(refreshed.ticket);
      } else {
        onCreated(res.ticket);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تیکت');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isStaff ? 'ثبت تیکت از طرف مشتری' : 'ثبت تیکت جدید'}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isStaff ? 'ثبت تیکت از طرف مشتری' : 'ثبت تیکت پشتیبانی شبکه'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {isStaff
                ? 'جستجوی مشتری، پرشدن خودکار سازمان و شماره موبایل، همراه با پیش‌نمایش پیامک تایید ملی‌پیامک'
                : 'اطلاعات تجهیز و شرح مشکل را وارد کنید تا کارشناسان NOC در سریع‌ترین زمان رسیدگی کنند.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="بستن فرم تیکت"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {isStaff && (
            <div className="rounded-lg border border-sky-200/80 bg-sky-50/50 p-4 space-y-3">
              <div className="relative">
                <label htmlFor="cust-search" className="mb-1 block text-xs font-medium text-slate-700">
                  جستجو و انتخاب سریع مشتری
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="cust-search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="نام، شماره موبایل یا نام سازمان..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-3 text-sm outline-none focus:border-[#0F4C81]"
                  />
                </div>
                {customerSearch.trim() !== '' && filteredCustomers.length > 0 && (
                  <div className="mt-1 max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white shadow-md">
                    {filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => pickCustomer(c)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-right text-xs hover:bg-sky-50"
                      >
                        <span className="font-semibold text-slate-900">{c.fullName}</span>
                        <span className="text-slate-500">
                          {c.organizationName || '—'} · <span className="font-mono ltr-inline">{c.mobile || '—'}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="behalf-name" className="mb-1 block text-xs font-medium text-slate-700">
                    نام مشتری
                  </label>
                  <input
                    id="behalf-name"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="نام مشتری تماس‌گیرنده"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label htmlFor="behalf-mobile" className="mb-1 block text-xs font-medium text-slate-700">
                    شماره موبایل (جهت پیامک تایید)
                  </label>
                  <input
                    id="behalf-mobile"
                    dir="ltr"
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                    placeholder="09123456789"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums outline-none focus:border-[#0F4C81]"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="tkt-title" className="mb-1 block text-xs font-medium text-slate-700">
              عنوان مشکل یا درخواست
            </label>
            <input
              id="tkt-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: قطعی لینک VPN شعبه غرب"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="tkt-org" className="mb-1 block text-xs font-medium text-slate-700">
                سازمان طرف قرارداد
              </label>
              <select
                id="tkt-org"
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
              >
                <option value="">انتخاب سازمان...</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tkt-cat" className="mb-1 block text-xs font-medium text-slate-700">
                دسته‌بندی تخصصی
              </label>
              <select
                id="tkt-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
              >
                {TICKET_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tkt-prio" className="mb-1 block text-xs font-medium text-slate-700">
                اولویت (SLA)
              </label>
              <select
                id="tkt-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TicketPriority)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
              >
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">مشخصات تجهیز یا سیستم</span>
              <button
                type="button"
                onClick={onOpenSystemInfo}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline"
              >
                <Terminal className="h-3.5 w-3.5" />
                راهنمای درج نام سیستم و IP (Get-System-Info.bat)
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="نام تجهیز / Hostname"
                aria-label="نام تجهیز"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono ltr-inline outline-none focus:border-[#0F4C81]"
              />
              <input
                value={deviceIp}
                onChange={(e) => setDeviceIp(e.target.value)}
                placeholder="IP: 192.168.1.1"
                aria-label="آدرس IP تجهیز"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums ltr-inline outline-none focus:border-[#0F4C81]"
              />
              <input
                value={deviceLocation}
                onChange={(e) => setDeviceLocation(e.target.value)}
                placeholder="موقعیت / رک / طبقه"
                aria-label="موقعیت تجهیز"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="tkt-desc" className="mb-1 block text-xs font-medium text-slate-700">
              شرح کامل مشکل
            </label>
            <textarea
              id="tkt-desc"
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="زمان شروع اختلال، پیام خطا و اقدامات انجام‌شده..."
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm leading-6 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Paperclip className="h-3.5 w-3.5" />
              پیوست فایل (تصویر، PDF، لاگ، pcap، تنظیمات شبکه)
            </label>
            <input
              type="file"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-600 file:ml-3 file:rounded-md file:border-0 file:bg-[#0F4C81] file:px-3 file:py-1 file:text-xs file:font-medium file:text-white"
            />
            {files.length > 0 && (
              <div className="mt-1.5 text-xs text-slate-500">
                {files.length} فایل انتخاب شده: {files.map((f) => f.name).join('، ')}
              </div>
            )}
          </div>

          {isStaff && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={assignToSelf}
                    onChange={(e) => setAssignToSelf(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                  />
                  انتساب مستقیم به من ({user.fullName})
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={sendSms}
                    onChange={(e) => setSendSms(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                  />
                  ارسال پیامک تایید ثبت تیکت به مشتری (ملی‌پیامک)
                </label>
              </div>
              {sendSms && (
                <div>
                  <label htmlFor="sms-preview" className="mb-1 block text-xs font-medium text-slate-600">
                    متن پیامک (قابل ویرایش و پیش‌نمایش)
                  </label>
                  <textarea
                    id="sms-preview"
                    rows={2}
                    value={smsText}
                    onChange={(e) => {
                      setSmsEdited(true);
                      setSmsText(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 text-slate-800 outline-none focus:border-[#0F4C81]"
                  />
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800" role="alert">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
            >
              {submitting ? 'در حال ثبت...' : 'ثبت نهایی تیکت'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
