import Link from 'next/link';
import type {Metadata} from 'next';

export const metadata: Metadata = {title:'Nguồn dữ liệu — LensLearn'};

export default function SourcesPage(){
  return <main className="sources-page">
    <Link className="text-link" href="/tu-vung">Về kho từ vựng</Link>
    <header><span className="eyebrow">LENSLEARN</span><h1>Nguồn dữ liệu</h1><p>Các nguồn đóng góp cho bộ từ vựng thông dụng, cập nhật ngày 09/12/2026.</p></header>
    <section className="panel"><h2>Nghĩa và loại từ</h2><p>Dữ liệu từ cộng đồng <a href="https://vi.wiktionary.org/">Wiktionary tiếng Việt</a>, trích xuất bởi <a href="https://kaikki.org/viwiktionary/">Kaikki.org / Wiktextract</a>. LensLearn lọc mục nhiễu, chọn nghĩa và hiệu chỉnh một số từ thông dụng. Mỗi mục trong bản tải có liên kết về trang gốc; bạn có thể xem tác giả ở phần lịch sử trang.</p><p>Câu ví dụ song ngữ do LensLearn soạn. Một số từ chưa có câu ví dụ. Nội dung TOEIC trước đó được nhập từ tài liệu người dùng cung cấp.</p></section>
    <section className="panel"><h2>Thứ tự và phát âm</h2><p>Thứ tự ưu tiên tham khảo <a href="https://github.com/hermitdave/FrequencyWords">FrequencyWords của hermitdave</a>, dựa trên OpenSubtitles 2018. Đây là bộ tuyển chọn để học, không phải danh sách CEFR chính thức.</p><p>Phiên âm lấy từ Wiktionary hoặc chuyển từ <a href="https://github.com/cmusphinx/cmudict">CMUdict</a> sang IPA Mỹ. Copyright © 1993–2015 Carnegie Mellon University. Nguồn phiên âm được ghi theo từng mục trong bản tải. Dữ liệu đã được lọc tự động và rà soát một phần; chưa được thẩm định thủ công toàn bộ.</p></section>
    <section className="panel"><h2>Giấy phép và bản tải</h2><p>Phần dữ liệu từ điển đã biên tập và tần suất được chia sẻ theo <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Khi sử dụng lại, cần giữ ghi công, dẫn giấy phép, thông báo thay đổi và chia sẻ phần chỉnh sửa theo cùng giấy phép. Các tác giả nguồn không bảo trợ LensLearn. Thông báo CMUdict đi kèm phần phiên âm tương ứng.</p><div className="sources-downloads"><a href="/data/common-vocabulary.json" download>Bộ bổ sung và nguồn từng từ (JSON)</a><a href="/data/ATTRIBUTION.md">Ghi công đầy đủ</a><a href="/data/CC-BY-SA-4.0.txt">Giấy phép CC BY-SA 4.0</a><a href="/data/CMUdict-LICENSE.txt">Thông báo và giấy phép CMUdict</a></div></section>
  </main>;
}
