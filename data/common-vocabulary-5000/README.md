# Mở rộng kho từ vựng lên 5.000 từ

Đã nhập và đọc lại PostgreSQL `english_learning` ngày 09/12/2026. Thêm **4.097 từ**, từ **903 lên 5.000**; giữ nguyên ID, nghĩa và các trường đã có của từ cũ. Dữ liệu tài khoản, bộ sưu tập, ôn tập và tiến độ không thay đổi. Có bản sao danh mục trước khi nhập trong `catalog_backup_20261209_153250.json`.

| Hạng mục | Trước | Sau |
|---|---:|---:|
| Từ và cụm từ | 903 | 5.000 |
| Mục nghĩa tiếng Việt | 902 | 11.541 |
| Câu ví dụ song ngữ | 6 | 466 |
| Chủ đề/nhóm | 17 | 27 |

Toàn bộ 4.097 từ mới có nghĩa tiếng Việt, loại từ và IPA. Điền IPA còn trống cho 813 từ cũ, nâng số từ có IPA lên 4.922; **78 từ/cụm từ cũ còn thiếu IPA**. Điền nghĩa cho bốn từ cũ chưa có nghĩa để cả 5.000 từ có nghĩa. 466 câu ví dụ thuộc **460 từ**, chưa phủ hết kho từ. Không tạo audio hay trình độ CEFR giả.

Có nhóm tổng “Tiếng Anh thông dụng” (4.097 từ mới), tám nhóm con 500 từ và nhóm cuối 97 từ. Các chủ đề cũ giữ nguyên. Android và Next.js dùng chung FastAPI/PostgreSQL, nên không cần nhập thêm một bản dữ liệu riêng cho web.

## Nguồn và chất lượng

Xem [ATTRIBUTION.md](ATTRIBUTION.md) để biết tác giả, giấy phép, nguồn từng trường và các thay đổi. Bộ tuyển chọn ưu tiên tần suất phụ đề OpenSubtitles 2018, loại tên riêng, từ có nhãn cổ/lóng/thô tục, mục dẫn chiếu lỗi và nhiều dạng chia/số nhiều bị sao chép từ nguyên thể. Yêu cầu có nghĩa tiếng Việt hợp lệ và IPA từ Wiktionary hoặc CMUdict. `editorial_senses.tsv` hiệu chỉnh một số mục thông dụng; nghĩa chính/câu ví dụ còn dùng bộ LensLearn đã soạn trước đó.

Dữ liệu được lọc tự động và rà soát một phần, **chưa thẩm định thủ công toàn bộ**. Thứ hạng phụ đề không phải danh sách CEFR chính thức; có thể còn nghĩa chuyên ngành hoặc cách diễn đạt cũ trong từ điển. Các trường `source_url`, `ipa_source`, `meaning_source` và `frequency_rank` trong JSON giúp tiếp tục kiểm duyệt. IPA chuyển từ CMUdict là IPA Mỹ rộng và có thể cần chỉnh theo từng nghĩa của từ đa âm.

## Các tệp chính

- `selected_words.json`: bộ bổ sung và dữ liệu điền vào các trường trống, kèm nguồn từng từ.
- `import_common.sql`: SQL PostgreSQL đầy đủ, có transaction, kiểm tra đích 903 từ ban đầu hoặc bản đã mở rộng, và chống nhập trùng. Chạy nguyên tệp trong đúng database đã migrate; không chạy seed/reset database.
- `database_validation.json`: kiểm thử trên bản sao schema trong một transaction rollback; nhập hai lần, kiểm tra 5.000 từ, khóa ngoại, bảo toàn dòng cũ và dữ liệu ngoài danh mục.
- `latest_import_result.json`: kết quả commit thật và kiểm tra lại bằng kết nối mới.
- `selection_audit.json`: số từ, số nghĩa, nguồn IPA, các nhóm và SHA-256.
- `sources/manifest.json`: URL tải, phiên bản và SHA-256 nguồn.
- `sources/selected_source_entries.json`: các nghĩa/phiên âm nguồn dùng để đối chiếu.
- `prepare_data.py`, `build_import.py`, `export_web.py`: tái tạo bộ từ, SQL và bản tải kèm giấy phép cho web. `catalog_before.json` là đầu vào cố định của đợt mở rộng này.

## Kiểm tra lại database

Dùng Python trong môi trường backend để đọc cấu hình sẵn có, không ghi mật khẩu vào lệnh:

```powershell
Set-Location D:\HocTap\DoAnChuyenNganh\ai-image-english-learning\backend
.\.venv\Scripts\python.exe -B D:\HocTap\DoAnChuyenNganh\ai-image-english-learning\data\common-vocabulary-5000\run_import.py --verify
```

`run_import.py` không tham số kiểm thử trên schema tạm từ baseline 903 từ; `--apply` chỉ cho phép nhập bản SQL đã kiểm thử với đúng bản danh mục ban đầu. Hai chế độ này cố ý chặn khi catalog đã thay đổi. Bản SQL tự chống trùng; không cần nhập lại sau khi đã hoàn thành.

Web hiển thị nguồn tại `/nguon-du-lieu`, cho tải phần bổ sung và các giấy phép. Khi phân phối dữ liệu trong APK hoặc bản xuất khác, giữ nội dung ghi công và giấy phép cùng bộ dữ liệu.
