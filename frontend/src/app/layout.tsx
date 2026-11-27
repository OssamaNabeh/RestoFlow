import type { Metadata, Viewport } from 'next';
import './globals.css';
import { I18nProvider } from '@/lib/i18n';

export const metadata: Metadata = {
  title: 'RestoFlow — نظام تشغيل المطاعم والطلب المباشر في مصر والشرق الأوسط',
  description:
    'منصة التشغيل السحابية متعددة المستأجرين لإدارة الكاشير Offline-First، الطباعة الحرارية الصامتة ESC/POS، الصالة الذكية، المخزون BOM، والذكاء الاصطناعي للمطاعم.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#059669',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        <I18nProvider defaultLocale="ar">{children}</I18nProvider>
      </body>
    </html>
  );
}
