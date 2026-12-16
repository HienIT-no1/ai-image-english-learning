# Kiểm thử Android riêng với backend/database tạm

Bản `qa` có application ID `com.example.englishlearningapp.qa`, dùng API `http://127.0.0.1:8011/`. Các bản debug/release vẫn dùng `http://127.0.0.1:8000/`. Bản QA được cài riêng nên không ghi đè app của người dùng.

1. Chạy `web/tests/isolated_backend.py` từ thư mục backend bằng Python `.venv`. Helper tạo PostgreSQL tạm, migrate, sao chép riêng catalog và tạo `web_test_user` / `web_test_admin` với mật khẩu kiểm thử `LensLearnTest123!`. Không nhập thông tin đăng nhập thật vào test.
2. Chạy E2E web với backend tạm để tạo/sửa mục có tiền tố `qacrossplatform` và chủ đề có tiền tố `qa-cross-platform`; test Android sẽ xác nhận đọc được thay đổi này.
3. Chạy trên emulator đã chọn:

```powershell
$env:JAVA_HOME='D:\PhanMem\Android studio\jbr'
$env:ANDROID_SERIAL='emulator-5554'
& 'D:\PhanMem\AndroidStudioSDK\platform-tools\adb.exe' -s emulator-5554 reverse tcp:8011 tcp:8011
.\gradlew.bat -PinstrumentedBuildType=qa :app:connectedQaAndroidTest --console=plain
```

`FullFlowTest` chỉ chạy khi xác nhận đúng application ID QA và API 8011. Các bài kiểm tra dùng UI đăng nhập/tìm kiếm/lật thẻ, rồi gọi các repository thật trên Android để kiểm tra năm chế độ Quiz, lưu kết quả hai game, tiến độ/SRS, tài khoản, quyền quản trị, bảo toàn nghĩa/ví dụ, đồng bộ web–Android và ảnh YOLO thật. Bộ test không thay thế kiểm thử camera vật lý, âm thanh nghe được hoặc push notification trên điện thoại thật.

Unit test: `gradlew.bat :app:testDebugUnitTest`. Kết quả unit test nằm trong `app/build/test-results/`; báo cáo kiểm thử thiết bị nằm trong `app/build/reports/androidTests/` và `app/build/outputs/androidTest-results/`.

Kết thúc test, tạo `web/tests/stop-backend` để helper dừng backend và xóa database tạm. Xóa mapping cổng QA bằng `adb reverse --remove tcp:8011`. Có thể gỡ riêng `com.example.englishlearningapp.qa` sau khi đã lấy báo cáo.


## Payment lifecycle regression

After purchasing a VIP topic with `web_test_user` on the disposable QA backend, run:

```powershell
.\gradlew.bat -PinstrumentedBuildType=qa "-Pandroid.testInstrumentationRunnerArguments.class=com.example.englishlearningapp.PaymentLifecycleTest" :app:connectedQaAndroidTest
```

The test checks the shared purchase, three activity recreations, and closing a vocabulary screen while its load is pending. It only runs on the `.qa` package/port 8011 and skips when no purchased VIP fixture exists.
