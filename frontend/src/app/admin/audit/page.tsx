'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Search,
  Lock,
  Code2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';
import { DEMO_AUDIT_LOGS, type DemoAuditEntry } from '@/lib/demo-data';
import { Badge, Card } from '@/components/ui';

export default function AdminImmutableAuditLogPage() {
  const { t } = useI18n();
  const [logs, setLogs] = useState<DemoAuditEntry[]>(DEMO_AUDIT_LOGS);
  const [severityFilter, setSeverityFilter] = useState<'all' | 'critical' | 'warning' | 'info'>(
    'all'
  );
  const [query, setQuery] = useState<string>('');
  const [expandedId, setExpandedId] = useState<string | null>(DEMO_AUDIT_LOGS[0].id);

  useEffect(() => {
    apiRequest<unknown>('/audit-logs', { fallbackData: null }).then((res) => {
      if (Array.isArray(res) && res.length > 0 && res[0]?.action) {
        const mapped: DemoAuditEntry[] = res.map((row: Record<string, unknown>, idx: number) => ({
          id: String(row.id || `live-aud-${idx}`),
          createdAt: String(row.created_at || new Date().toISOString()),
          actorNameAr: String(row.actor_name || 'مستخدم موثق'),
          actorRole: String(row.actor_role || 'Staff'),
          branchNameAr: String(row.branch_name || 'الفرع النشط'),
          action: (row.action as DemoAuditEntry['action']) || 'PRICE_LIST_UPDATED',
          severity: 'info',
          entityType: String(row.entity_type || 'record'),
          entityId: String(row.entity_id || '—'),
          ipAddress: String(row.ip_address || '127.0.0.1'),
          summaryAr: `حدث مسجل من الخادم: ${String(row.action)} على ${String(row.entity_type)}`,
          oldValues: (row.old_values as Record<string, unknown>) || {},
          newValues: (row.new_values as Record<string, unknown>) || {},
        }));
        setLogs([...mapped, ...DEMO_AUDIT_LOGS]);
      }
    });
  }, []);

  const filtered = useMemo(() => {
    return logs.filter((entry) => {
      if (severityFilter !== 'all' && entry.severity !== severityFilter) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        entry.summaryAr.toLowerCase().includes(q) ||
        entry.actorNameAr.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.entityId.toLowerCase().includes(q) ||
        entry.ipAddress.toLowerCase().includes(q)
      );
    });
  }, [logs, severityFilter, query]);

  return (
    <div className="space-y-6 text-start">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-slate-900 sm:text-3xl">
              {t(
                'سجل التدقيق الأمني غير القابل للتعديل (Immutable Audit Log)',
                'Immutable Financial & Security Audit Inspector'
              )}
            </h1>
            <Badge tone="emerald">
              <Lock className="h-3 w-3" />
              <span>Append-Only</span>
            </Badge>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
            {t(
              'يرصد كل تعديل أسعار، إلغاء بعد الطباعة (Post-Print Void)، خصم يدوي، فتح درج بدون بيع، أو تسوية مخزون مع حفظ القيم قبل وبعد JSONB',
              'Tracks every price edit, post-print void, manual discount, no-sale drawer open, and stock adjustment with JSONB diffs'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>
            {t(
              'محمي ضد UPDATE / DELETE على مستوى قاعدة البيانات',
              'Protected against UPDATE / DELETE via DB trigger'
            )}
          </span>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all' as const, ar: 'جميع الأحداث', en: 'All Events' },
            { id: 'critical' as const, ar: 'حرجة (إلغاء بعد الطباعة)', en: 'Critical Voids' },
            { id: 'warning' as const, ar: 'تحذيرات مالية وأسعار', en: 'Financial Warnings' },
            { id: 'info' as const, ar: 'عمليات قياسية موثقة', en: 'Verified Ops' },
          ].map((flt) => (
            <button
              key={flt.id}
              type="button"
              onClick={() => setSeverityFilter(flt.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                severityFilter === flt.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
              }`}
            >
              {t(flt.ar, flt.en)}
            </button>
          ))}
        </div>

        <div className="relative min-w-[260px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(
              'ابحث برقم الطلب، اسم الموظف، الحدث، أو IP...',
              'Filter by order ID, staff, action, or IP...'
            )}
            className="w-full rounded-2xl border border-slate-200 bg-white py-2 ps-10 pe-4 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Audit Entries List with Expandable JSONB Diff */}
      <div className="space-y-3">
        {filtered.map((entry) => {
          const expanded = expandedId === entry.id;
          const badgeTone =
            entry.severity === 'critical'
              ? 'rose'
              : entry.severity === 'warning'
                ? 'amber'
                : 'emerald';

          return (
            <Card key={entry.id} className="overflow-hidden">
              <div
                onClick={() => setExpandedId(expanded ? null : entry.id)}
                className="flex cursor-pointer flex-wrap items-start justify-between gap-4 p-4 transition hover:bg-slate-50/70"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={badgeTone}>{entry.action}</Badge>
                    <span className="font-mono text-xs font-extrabold text-slate-700">
                      {entry.entityType}: {entry.entityId}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {entry.createdAt}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-slate-900">{entry.summaryAr}</p>
                  <p className="text-xs text-slate-500">
                    👤 {entry.actorNameAr} ({entry.actorRole}) • 📍 {entry.branchNameAr} • 🌐 IP:{' '}
                    <code className="font-mono">{entry.ipAddress}</code>
                  </p>
                </div>

                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                >
                  <Code2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{t('فحص JSONB', 'JSONB Diff')}</span>
                  {expanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {expanded && (
                <div className="grid gap-4 border-t border-slate-200 bg-slate-950 p-4 text-xs lg:grid-cols-2">
                  <div>
                    <p className="mb-1.5 font-bold text-rose-400">
                      {t('القيم السابقة قبل الحدث (old_values JSONB)', 'Before (old_values JSONB)')}
                    </p>
                    <pre
                      dir="ltr"
                      className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900 p-3 font-mono text-[11px] text-rose-200"
                    >
                      {JSON.stringify(entry.oldValues, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1.5 font-bold text-emerald-400">
                      {t('القيم الجديدة المعتمدة (new_values JSONB)', 'After (new_values JSONB)')}
                    </p>
                    <pre
                      dir="ltr"
                      className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900 p-3 font-mono text-[11px] text-emerald-200"
                    >
                      {JSON.stringify(entry.newValues, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
