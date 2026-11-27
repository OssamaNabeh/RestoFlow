'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  UtensilsCrossed,
  Boxes,
  ChefHat,
  Truck,
  CreditCard,
  Gift,
  Sparkles,
  Building2,
  Users,
  Crown,
  ShieldCheck,
  MonitorSmartphone,
  Flame,
  LayoutGrid,
  Bike,
  Store,
  QrCode,
  Globe,
  Menu,
  X,
  Printer,
  LogOut,
  Home,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { DEMO_BRANCHES, DEMO_RESTAURANT } from '@/lib/demo-data';
import { getStoredSession, saveStoredSession } from '@/lib/api';
import { checkPrintBridgeStatus } from '@/lib/print-client';

interface AdminNavItem {
  href: string;
  labelAr: string;
  labelEn: string;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AdminNavGroup {
  groupAr: string;
  groupEn: string;
  items: AdminNavItem[];
}

const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    groupAr: 'القيادة والكتالوج',
    groupEn: 'Overview & Catalog',
    items: [
      {
        href: '/admin',
        labelAr: 'لوحة المالك و ROI العمولات',
        labelEn: 'Owner Dashboard & ROI',
        icon: LayoutDashboard,
      },
      {
        href: '/admin/menu',
        labelAr: 'بناء المنيو ومصفوفة القنوات',
        labelEn: 'Menu & Channel Prices',
        icon: UtensilsCrossed,
      },
    ],
  },
  {
    groupAr: 'المخزون والتكاليف (ERP)',
    groupEn: 'Inventory & Costing',
    items: [
      {
        href: '/admin/inventory',
        labelAr: 'المخزون، الوحدات والجرد',
        labelEn: 'Inventory & Stocktaking',
        icon: Boxes,
      },
      {
        href: '/admin/recipes',
        labelAr: 'الوصفات BOM والتجهيزات',
        labelEn: 'BOM & Prep Batches',
        icon: ChefHat,
      },
      {
        href: '/admin/suppliers',
        labelAr: 'الموردون والتحويلات المخزنية',
        labelEn: 'Suppliers & Transfers',
        icon: Truck,
      },
    ],
  },
  {
    groupAr: 'المدفوعات، النمو والذكاء الاصطناعي',
    groupEn: 'Payments, Growth & AI',
    items: [
      {
        href: '/admin/payments',
        labelAr: 'بوابات الدفع وفحص InstaPay',
        labelEn: 'Payments & InstaPay OCR',
        badge: 'OCR',
        icon: CreditCard,
      },
      {
        href: '/admin/loyalty',
        labelAr: 'الولاء ومحرك التحويل QR',
        labelEn: 'Loyalty & Direct QR',
        icon: Gift,
      },
      {
        href: '/admin/ai',
        labelAr: 'مركز الذكاء الاصطناعي العملي',
        labelEn: 'Practical AI Hub',
        badge: 'AI',
        icon: Sparkles,
      },
    ],
  },
  {
    groupAr: 'الحوكمة، الفروع والفوترة',
    groupEn: 'Governance & SaaS',
    items: [
      {
        href: '/admin/branches',
        labelAr: 'الفروع، الضرائب والطابعات',
        labelEn: 'Branches & Taxes',
        icon: Building2,
      },
      {
        href: '/admin/staff',
        labelAr: 'الموظفون، الورديات و Z-Report',
        labelEn: 'Staff, Shifts & Z-Report',
        icon: Users,
      },
      {
        href: '/admin/billing',
        labelAr: 'باقات الاشتراك و Feature Flags',
        labelEn: 'Billing & Feature Flags',
        icon: Crown,
      },
      {
        href: '/admin/audit',
        labelAr: 'سجل التدقيق الأمني (Immutable)',
        labelEn: 'Immutable Audit Log',
        icon: ShieldCheck,
      },
    ],
  },
];

const QUICK_LAUNCH_APPS = [
  {
    href: '/pos',
    labelAr: 'الكاشير POS',
    labelEn: 'Quick POS',
    icon: MonitorSmartphone,
    accent: 'bg-emerald-600 text-white hover:bg-emerald-500',
  },
  {
    href: '/kds',
    labelAr: 'المطبخ KDS',
    labelEn: 'Kitchen KDS',
    icon: Flame,
    accent: 'bg-amber-500 text-slate-950 hover:bg-amber-400',
  },
  {
    href: '/tables',
    labelAr: 'خريطة الصالة',
    labelEn: 'Floor Tables',
    icon: LayoutGrid,
    accent: 'bg-slate-800 text-white hover:bg-slate-700',
  },
  {
    href: '/driver',
    labelAr: 'تطبيق الطيار',
    labelEn: 'Driver PWA',
    icon: Bike,
    accent: 'bg-slate-800 text-white hover:bg-slate-700',
  },
  {
    href: '/store/demo-grill',
    labelAr: 'المتجر المباشر',
    labelEn: 'Direct Store',
    icon: Store,
    accent: 'bg-teal-600 text-white hover:bg-teal-500',
  },
  {
    href: '/qr/T-05',
    labelAr: 'منيو طاولة T-05',
    labelEn: 'QR Table T-05',
    icon: QrCode,
    accent: 'bg-violet-600 text-white hover:bg-violet-500',
  },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { locale, toggleLocale, t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('br-maadi-01');
  const [bridgeOnline, setBridgeOnline] = useState<boolean>(false);
  const [userLabel, setUserLabel] = useState<string>('الحاج طارق المحروقي');

  useEffect(() => {
    const session = getStoredSession();
    if (session.branchId) {
      setSelectedBranchId(session.branchId);
    }
    if (session.user?.fullName) {
      setUserLabel(session.user.fullName);
    }
    checkPrintBridgeStatus().then((res) => setBridgeOnline(res.online));
  }, []);

  const handleBranchChange = (branchId: string) => {
    setSelectedBranchId(branchId);
    saveStoredSession({ branchId });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* RTL-Aware Fixed Sidebar (`start-0`) */}
      <aside
        className={cn(
          'fixed inset-y-0 start-0 z-50 flex w-72 flex-col border-e border-slate-800 bg-slate-950 text-slate-100 transition-transform duration-200 lg:translate-x-0',
          mobileMenuOpen
            ? 'translate-x-0'
            : locale === 'ar'
              ? 'translate-x-full lg:translate-x-0'
              : '-translate-x-full lg:translate-x-0'
        )}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 font-black text-slate-950 shadow-lg shadow-emerald-500/20">
              RF
            </div>
            <div className="text-start">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-white">
                  RestoFlow
                </span>
                <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  PRO
                </span>
              </div>
              <p className="truncate text-xs text-slate-400">
                {t(DEMO_RESTAURANT.nameAr, DEMO_RESTAURANT.nameEn)}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {ADMIN_NAV_GROUPS.map((group) => (
            <div key={group.groupEn} className="space-y-1">
              <p className="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {t(group.groupAr, group.groupEn)}
              </p>
              {group.items.map((item) => {
                const isActive =
                  item.href === '/admin'
                    ? pathname === '/admin'
                    : pathname === item.href || pathname?.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      'group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
                      isActive
                        ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                        : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          isActive
                            ? 'text-emerald-400'
                            : 'text-slate-400 group-hover:text-slate-200'
                        )}
                      />
                      <span>{t(item.labelAr, item.labelEn)}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={cn(
                          'rounded-md px-1.5 py-0.5 text-[10px] font-extrabold',
                          item.badge === 'AI'
                            ? 'bg-amber-400/20 text-amber-300'
                            : 'bg-sky-400/20 text-sky-300'
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Sidebar Footer: Print Bridge & Auth */}
        <div className="space-y-2.5 border-t border-slate-800/80 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs">
            <span className="flex items-center gap-2 text-slate-300">
              <Printer className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t('وكيل الطباعة ESC/POS', 'ESC/POS Bridge')}</span>
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 font-bold',
                bridgeOnline ? 'text-emerald-400' : 'text-amber-400'
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  bridgeOnline ? 'bg-emerald-400' : 'bg-amber-400'
                )}
              />
              {bridgeOnline ? t('متصل', 'Live') : t('وضع محاكاة', 'Spool')}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 text-xs">
            <Link
              href="/"
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 py-2 font-semibold text-slate-200 hover:bg-slate-800"
            >
              <Home className="h-3.5 w-3.5" />
              <span>{t('المنصة الرئيسية', 'Launchpad')}</span>
            </Link>
            <Link
              href="/login"
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
              title={t('تبديل الكاشير / تسجيل الدخول', 'Switch Cashier / Login')}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t('تبديل', 'Auth')}</span>
            </Link>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper (`lg:ps-72` respects RTL/LTR automatically!) */}
      <div className="flex min-h-screen flex-col lg:ps-72">
        {/* Topbar with Branch Selector, Quick Operational App Launchers & Locale Toggle */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
                aria-label="القائمة"
              >
                <Menu className="h-5 w-5" />
              </button>

              {/* Active Branch Context Selector */}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <select
                  value={selectedBranchId}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none sm:text-sm"
                  aria-label={t('الفرع النشط', 'Active Branch')}
                >
                  <option value="all">
                    {t('كل الفروع — سلسلة المحروسة (RLS)', 'All Branches (Chain View)')}
                  </option>
                  {DEMO_BRANCHES.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {t(branch.nameAr, branch.nameEn)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Launch Strip for All 6 Operational & Customer Apps */}
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_LAUNCH_APPS.map((app) => {
                const Icon = app.icon;
                return (
                  <Link
                    key={app.href}
                    href={app.href}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold shadow-xs transition',
                      app.accent
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">{t(app.labelAr, app.labelEn)}</span>
                    <span className="xl:hidden">
                      {locale === 'ar' ? app.labelAr.split(' ')[0] : app.labelEn.split(' ')[0]}
                    </span>
                  </Link>
                );
              })}

              <button
                type="button"
                onClick={toggleLocale}
                className="ms-1 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
              >
                <Globe className="h-3.5 w-3.5 text-emerald-600" />
                <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
              </button>

              <div className="hidden items-center gap-2 border-s border-slate-200 ps-3 md:flex">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-xs font-extrabold text-emerald-800">
                  ط
                </div>
                <div className="text-start leading-tight">
                  <p className="text-xs font-bold text-slate-800">{userLabel}</p>
                  <p className="text-[10px] font-semibold text-emerald-600">
                    {t('عزل RLS مفعّل', 'RLS Isolated')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
