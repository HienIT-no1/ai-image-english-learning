# Bộ dữ liệu từ vựng LensLearn — 525 từ

Chuẩn bị ngày **22/10/2026**, dành cho backend FastAPI/PostgreSQL trong dự án
`D:\HocTap\DoAnChuyenNganh\ai-image-english-learning`.

**Đây là bộ dữ liệu đã chuẩn bị và kiểm thử nhập. Chưa nhập vào database đang dùng.**

## Nội dung

Mỗi từ có: **từ tiếng Anh, nghĩa tiếng Việt, từ loại, phiên âm IPA giọng Mỹ,
câu ví dụ tiếng Anh, bản dịch câu ví dụ, chủ đề và nhóm trình độ**.

| Nhóm trình độ trong file | Số từ |
|---|---:|
| BEGINNER | 375 |
| INTERMEDIATE | 125 |
| ADVANCED | 25 |
| **Tổng** | **525** |

Các nhóm trình độ là gợi ý biên soạn phục vụ ứng dụng, **không phải phân loại CEFR
đã được chứng nhận cho từng từ**. Trình độ trong database hiện tại được giữ lại;
ví dụ `bank` đang là INTERMEDIATE sẽ không bị đổi sang BEGINNER.

Mỗi chủ đề có 25 từ:

| Chủ đề | Slug |
|---|---|
| Động vật | animals |
| Đồ ăn | food |
| Đồ vật | objects |
| Địa điểm | places |
| Thiên nhiên | nature |
| Tính từ | adjectives |
| Gia đình và quan hệ | family |
| Cơ thể | body |
| Quần áo và phụ kiện | clothes |
| Nhà ở | home |
| Học tập | school |
| Hoạt động hằng ngày | actions |
| Động từ thông dụng | daily-verbs |
| Du lịch và giao thông | travel |
| Nghề nghiệp | jobs |
| Thời gian | time |
| Màu sắc và số đếm | colors-numbers |
| Cảm xúc và tính cách | feelings |
| Sức khỏe | health |
| Công nghệ | technology |
| Học thuật và công việc nâng cao | academic |

## Các file

- `vocabulary.csv`: xem và lọc dữ liệu, UTF-8 có BOM để mở bằng Excel.
- `vocabulary.json`: cùng dữ liệu, thêm metadata và danh sách chủ đề.
- `import_postgresql.sql`: chạy trực tiếp trong pgAdmin Query Tool.
- `content.txt`: nguồn nội dung Anh–Việt có thể chỉnh sửa.
- `build_pack.py`: tạo lại CSV, JSON, SQL và báo cáo kiểm tra bằng Python chuẩn.
- `validation.json`: kết quả kiểm tra dữ liệu và SHA-256 của các file chính.
- `postgresql_validation.json`: kết quả chạy SQL trên hai schema thử nghiệm tạm.
- `verify_postgresql.py`: tái kiểm thử khi có PostgreSQL và môi trường backend.
- `sources/`: nguồn phát âm, giấy phép, revision và các phiên âm ARPABET đã chọn.

## Cách nhập vào hệ thống sau khi xem dữ liệu

1. Mở pgAdmin, kết nối PostgreSQL và chọn database **`english_learning`**.
2. Database phải có schema dự án, tối thiểu migration `0002_topics`.
   Bản đã kiểm thử hiện ở `0006_word_shooter`. File này không tạo database hay
   thay thế các migration của backend.
3. Chuột phải database → **Query Tool** → **Open File**, chọn `import_postgresql.sql`.
4. Chạy **toàn bộ file**, từ `BEGIN` đến `COMMIT`, không chỉ chạy một phần bôi đen.
5. Kết quả cuối gồm `pack_words`, `with_ipa`, `with_part_of_speech`, `with_meaning`,
   `with_example`: mỗi cột phải bằng **525**. Nếu có lỗi, chạy `ROLLBACK;` và kiểm tra
   thông báo trước khi chạy lại. Không tiếp tục chạy từng đoạn của một lần nhập lỗi.
6. Refresh Tables. Trên app, vào Từ vựng → chọn **Tất cả** và tải lại màn hình.

File nhập xử lý trong một giao dịch. Với từ đã tồn tại, script chỉ điền IPA,
từ loại và trình độ khi trường đó rỗng; thêm nghĩa khi chưa có nghĩa hợp lệ.
Câu ví dụ mới trong bộ dữ liệu được thêm nếu chưa có câu tiếng Anh giống hệt;
ví dụ cũ được giữ nguyên. Chủ đề và quan hệ từ–chủ đề được thêm khi chưa có.
Không thay ID cũ, không xóa từ, không chỉnh tài khoản, bộ sưu tập hay tiến độ học.

Script khớp từ không phân biệt hoa/thường và khoảng trắng ở hai đầu, đồng thời
dừng nếu database đã có nhiều dòng khớp cùng một từ. Chạy lại không thêm bản ghi
trùng. Không có mật khẩu hay thông tin kết nối trong bộ dữ liệu.

## Đối chiếu với database hiện tại

Kiểm tra ngày 22/10/2026: database `english_learning` có 103 từ, 6 chủ đề,
100 dòng nghĩa và 6 câu ví dụ. **Toàn bộ 103 từ đã nằm trong bộ dữ liệu này**.

Kết quả nhập trên bản sao của kho hiện tại:

| Nội dung | Trước | Sau nhập thử |
|---|---:|---:|
| Từ vựng | 103 | **525** |
| Chủ đề | 6 | **21** |
| Dòng nghĩa | 100 | 526 |
| Câu ví dụ | 6 | 531 |

Sẽ thêm **422 từ mới**. Các từ `beautiful`, `pretty`, `rain`, `ugly` được bổ sung
nghĩa nếu vẫn còn thiếu. 93 từ thiếu IPA và từ loại sẽ được điền. Mỗi từ trong
bộ đều có ít nhất một câu ví dụ Anh–Việt sau nhập. Số dòng nghĩa và ví dụ có thể
lớn hơn số từ vì một từ có nhiều nghĩa hoặc nhiều câu ví dụ.

## Nguồn và giới hạn

Nghĩa tiếng Việt, câu ví dụ và bản dịch được biên soạn cho bộ dữ liệu này;
không lấy nguyên văn lời giải nghĩa hoặc ví dụ của một từ điển thương mại.

Phiên âm được chuyển tự động từ ARPABET sang **IPA rộng giọng Mỹ** dựa trên
[CMUdict chính thức](https://github.com/cmusphinx/cmudict), revision
`74790861f652b15e4ac49015a90074ad62a27690`. Bản gốc và [giấy phép](sources/LICENSE)
được giữ trong `sources/`. Giữ giấy phép này khi phân phối dữ liệu phát âm dẫn xuất.

Các từ đa cách đọc `read`, `wind`, `wound`, `close` được chọn cách đọc phù hợp với
câu ví dụ. Trọng âm của `accountability` được hiệu chỉnh khi biên soạn.
`stomachache` được ghép từ hai mục phát âm `stomach` và `ache`. Các lựa chọn này
được ghi trong `build_pack.py`; `sources/selected_pronunciations.json` lưu chuỗi
âm vị đã sử dụng. Đây không phải bản phiên âm đã được chuyên gia ngôn ngữ kiểm
định từng mục; có thể có biến thể phát âm khác phù hợp.

Không kèm file audio, URL audio giả hoặc ảnh minh họa; có thể tiếp tục dùng
Text-to-Speech của Android như hệ thống hiện tại.

## Kiểm thử đã thực hiện

- Đủ 525 từ duy nhất, 21 chủ đề; mỗi chủ đề 25 từ.
- Không có trường dữ liệu bắt buộc bị trống; mỗi câu ví dụ chứa từ đích.
- Đúng các giới hạn độ dài và giá trị trình độ của schema PostgreSQL hiện tại.
- Từ phù hợp bộ ký tự và độ dài mà trò Bắn chữ hiện hỗ trợ.
- Cả 525 từ đều có nguồn phát âm hoặc phép ghép nguồn được ghi lại.
- SQL chạy được trên bản sao kho hiện tại và trên kho trống có schema tương thích.
- Mỗi trường hợp đều nhập hai lần, xác nhận lần hai không đổi nội dung.
- Xác nhận giữ ID và các trường không rỗng, nghĩa và câu ví dụ cũ.
- Các schema thử nghiệm nằm trong giao dịch luôn rollback và đã được loại bỏ.
  Bảng và sequence của database hệ thống không bị cập nhật.

Tạo lại file sau khi sửa `content.txt`:

```powershell
python -B .\build_pack.py
```

Tái kiểm thử PostgreSQL từ thư mục `backend`, dùng Python của `.venv` và đường
dẫn đầy đủ đến `verify_postgresql.py`. Script đọc `.env` của backend nhưng chỉ
ghi kết quả vào `postgresql_validation.json` cạnh bộ dữ liệu.
