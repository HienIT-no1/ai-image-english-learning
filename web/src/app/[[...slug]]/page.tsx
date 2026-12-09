import { notFound } from 'next/navigation';
import LensLearnApp from '@/components/lenslearn-app';

export default async function Page({params}:{params:Promise<{slug?:string[]}>}) {
  const {slug=[]} = await params;
  const paths=['','tu-vung','chu-de','luyen-tap','flashcard','quiz','tien-do','nhan-dien','tro-choi','ho-so','quan-tri','dang-nhap','dang-ky','thong-bao'];
  if (slug.length>1 || !paths.includes(slug[0]??'')) notFound();
  return <LensLearnApp />;
}
