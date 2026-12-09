import Link from 'next/link';
export default function NotFound() {
  return <main className="error-page"><span className="brand-mark">L</span><h1>Trang này chưa có trong hành trình.</h1><p>Trở về trang chủ để tiếp tục học cùng LensLearn.</p><Link className="button primary" href="/">Về trang chủ</Link></main>;
}
