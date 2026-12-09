import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LensLearn — See it. Learn it.',
  description: 'Học tiếng Anh từ thế giới quanh bạn. Từ vựng TOEIC, Flashcard và luyện tập mỗi ngày.',
};
export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="vi"><body>{children}</body></html>;
}
