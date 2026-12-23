# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/).

## [Unreleased]

### Added
- Quy trình phát triển bằng đội agent: `/uj-brainstorm`, `/uj-plan`, `/uj-build`, `/uj-ship`, `/uj-status`.
- Quy trình v2: `/uj-auto` (tự chạy từ yêu cầu đến merge), reviewer phản biện và cổng kiểm cuối trong `uj-build`, `scripts/uj-merge.mjs` merge PR dựa trên kết quả CI local, các gate của `ci-local` chạy song song theo RAM trống. GitHub Actions `CI` tạm tắt vì hết hạn mức.
- CI local `scripts/ci-local.mjs` và GitHub Actions: typecheck, lint, unit test + coverage, test Firestore rules trên emulator, build, bundle budget, npm audit, secret scan.
- Hook chặn commit/push khi CI chưa xanh, chặn trailer Co-Authored-By, chặn ghi file bí mật.
- Khung Cloud Functions (`unijob-web/functions`, Node 22, region `asia-southeast1`, database `kirigitejkf8095h`): helper xác thực/thành viên, ghi thông báo idempotent phía server, công thức phí nền tảng dùng chung, callable `ping`; CI chạy typecheck và test functions trên emulator.
- Thông báo phía server: trigger Firestore gửi thông báo khi có đơn ứng tuyển mới, đơn được chấp nhận/từ chối, người làm báo hoàn thành, job bị hủy hoặc hoàn thành; hàm định kỳ (30 phút, giờ Việt Nam) đóng job quá hạn sau khi hết ngày hạn chót; callable `sendJobInvite` cho lời mời. Tên người gửi lấy từ tài khoản Google HCMUT đã xác minh, liên kết trong tiêu đề/tên bị thay bằng "[liên kết]".
- Ký quỹ phía server: khi job chuyển từ "open" sang "đang làm" (người đăng chấp nhận ứng viên), Cloud Function tạo bản ghi ký quỹ `payments/{jobId}_{người làm}` (chỉ là sổ ghi, chưa chuyển tiền thật) và giải ngân khi job hoàn thành. Người đăng hoặc người làm có thể "Báo tranh chấp" trên trang thanh toán (callable `disputePayment`, lý do 10–500 ký tự); bên kia nhận thông báo.
- Xác nhận hoàn thành phía server: người làm "Báo hoàn thành" và người đăng "Xác nhận" qua callable `confirmCompletion`. Khi cả hai đã xác nhận, server chuyển job sang "đã hoàn thành", ghi lịch sử làm việc và giải ngân ký quỹ. Người làm xác nhận sau cùng giờ cũng hoàn tất được job.
- Giới hạn lời mời: mỗi người đăng gửi tối đa 20 lời mời mới mỗi ngày (theo giờ Việt Nam, tính chung mọi job); server đếm trong cùng giao dịch với lúc tạo thông báo nên gọi song song cũng không vượt được, mời lại người đã mời không bị tính. Vượt giới hạn thì ứng dụng báo rõ lý do. Cần bật TTL cho `inviteQuotas.expiresAt` thủ công một lần (xem `unijob-web/functions/README.md`).
- Khi job bị xoá, Cloud Function `onJobDeleted` tự xoá các tệp đính kèm của job đó trong Storage.
- Đánh giá sau công việc: khi job hoàn thành, người đăng và người làm đánh giá nhau một lần (1–5 sao, nhận xét tùy chọn tối đa 1000 ký tự) ngay ở trang chi tiết công việc mà thông báo mở ra; đã đánh giá thì hiện lại đánh giá đã gửi. Việc đã hoàn thành trong Quản lý công việc có nút "Mở phần đánh giá".

### Changed
- Nâng cấp thư viện: firebase-tools 16, ESLint 10, Vite React plugin 6, lucide-react 1; bỏ framer-motion, hai hiệu ứng mở dùng CSS và tắt khi người dùng chọn giảm chuyển động; functions dùng firebase-admin 14.7 và firebase-functions 7.4.1.
- Mỗi trang được tải riêng khi mở lần đầu nên trang chủ nhẹ hơn. Lỗi hiển thị hiện thông báo kèm nút tải lại thay vì trang trắng; tab đang mở lúc có bản mới tự tải lại một lần.
- Nâng Vite lên 8.3 (bản stable), vá các lỗ hổng high/critical từ `npm audit`, dọn lỗi ESLint.

### Fixed
- Bổ sung index Firestore cho danh sách việc (lọc theo trạng thái, danh mục, khoa, việc gấp; sắp xếp theo ngày và mức lương). Deploy: `firebase deploy --only firestore:indexes` và chờ index tạo xong trước khi phát hành web.
- Sắp xếp "Khẩn cấp trước" giờ đưa việc gấp lên đầu (trước đây giống "Mới nhất").
- "Lưu nháp" không còn đăng công khai công việc: bản nháp lưu trên trình duyệt và tự điền lại khi mở trang đăng việc (không gồm tệp đính kèm).
- Bộ lọc Online/Offline giờ đọc đúng hình thức làm việc của job (trước đây so với tag nên hầu như không ra kết quả). Bấm "Áp dụng" không còn ngầm lọc lương 50.000đ–500.000đ; kéo hết thang nghĩa là "từ mức này trở lên". Lọc theo danh mục và việc gấp hiện thành thẻ gỡ được.
- Bỏ điểm đánh giá 4.8 giả: người đăng chưa có đánh giá hiện "Mới".
- Trang chi tiết công việc báo lỗi và cho thử lại khi không tải được, thay vì đứng ở khung chờ. Kết quả lọc cũ về chậm không còn ghi đè kết quả mới.
- Ứng tuyển giờ lưu người ứng tuyển vào job, nên không ứng tuyển trùng được nữa. Chấp nhận ứng viên giờ gán người làm và chuyển job sang "đang làm". Cả hai thao tác ghi nguyên tử.
- Người làm hủy việc giờ hoạt động (trước đây bị rules chặn): server mở lại job để tìm người khác, trừ điểm uy tín theo thời gian còn lại đến hạn chót và báo cho người đăng. Điểm trung bình đánh giá giờ được server cập nhật sau mỗi đánh giá.
- Đăng nhập chỉ còn một nút Google: bỏ tài khoản mẫu và form hỏi mật khẩu trường (trước đây nhập gì cũng bị bỏ qua). Lỗi đăng nhập hiện bằng tiếng Việt.
- Quản lý công việc: người đăng mở được trang xác nhận hoàn thành khi người làm đã báo xong (trước đây nút "Nhắn tin" không làm gì nên không xác nhận được); thông báo yêu cầu xác nhận mở thẳng trang này. Bỏ các nút và ô nhập không hoạt động, hiện ngày đăng thật, đếm đúng số việc đang chạy, báo lỗi kèm nút thử lại khi không tải được.
- Chứng nhận kinh nghiệm chỉ tính việc bạn đã làm (không tính việc bạn đăng), không bỏ sót việc cũ, không tự cộng 2 giờ cho việc không ghi số giờ, hiện ngày hoàn thành thay vì ngày đăng; bỏ ô QR giả và nút LinkedIn chưa hoạt động.
- Hồ sơ: việc đã hoàn thành, XP và huy hiệu tính cho người làm; điểm trung bình không còn trừ điểm phạt; việc đã hủy không còn ghi là "Mở"; hồ sơ người khác không lộ việc đăng ẩn danh; nhãn "Sinh viên xác thực" chỉ hiện trên hồ sơ của chính bạn (email của người khác là riêng tư, và chỉ tài khoản HCMUT đã xác minh mới đăng nhập được). "Xem hồ sơ chi tiết" của ứng viên mở đúng hồ sơ ứng viên.
- Trang thanh toán nói rõ ký quỹ hiện chỉ là sổ ghi, UniJob chưa thu, giữ hay chuyển tiền thật.
- Hạn chót luôn hiện theo ngày ở Việt Nam, kể cả khi thiết bị đặt múi giờ khác. Danh sách ứng viên báo lỗi kèm nút thử lại khi không tải được.

### Security
- Chỉ tài khoản có email `@hcmut.edu.vn` đã xác minh mới đọc/ghi được Firestore và Storage (rules chặn mọi tài khoản khác, kể cả tên miền giả dạng và tài khoản ẩn danh). Ứng dụng đăng xuất ngay tài khoản không hợp lệ, cả khi mở lại phiên cũ, và báo lý do. Tài khoản ngoài HCMUT đang dùng sẽ mất quyền truy cập khi deploy. Deploy functions trước, rồi rules (Firestore, Storage) và hosting cùng lúc.
- Tên và ảnh người đăng trên job phải khớp hồ sơ của chính người đó, hoặc là "Ẩn danh" không ảnh khi đăng ẩn danh (rules chặn khi tạo và khi sửa), nên không mạo danh người khác trên thẻ công việc được nữa. Job cũ vẫn sửa được các trường khác.
- Email, số điện thoại, MSSV và danh sách việc đã lưu chuyển sang `userPrivate/{uid}`, chỉ chủ tài khoản đọc được; trước đây mọi thành viên đều đọc được qua API. Dữ liệu cũ còn lộ cho đến khi chạy `scripts/migrate-private-profiles.mjs --apply`. Email lưu ở đó phải là email của tài khoản đăng nhập.
- Họ tên và ảnh hồ sơ do server lấy từ tài khoản Google HCMUT (Cloud Function `onUserWritten`), người dùng không tự đổi được nữa; tên và ảnh trong đơn ứng tuyển phải khớp hồ sơ. Trang hồ sơ hiện họ tên ở dạng chỉ đọc. XP và cấp độ trên hồ sơ người khác không tính điểm thưởng hoàn thiện hồ sơ, vì số điện thoại và MSSV của họ là riêng tư. Deploy functions trước, rồi rules và hosting cùng lúc, sau đó chạy script chuyển dữ liệu (xem `docs/backlog/security-holes.md`).
- Tiêu đề, mô tả, danh mục và thời lượng của job không sửa được nữa khi job không còn "open", kể cả trong chính lần ghi giao việc hoặc hủy (CV của người làm dựa vào các trường này).
- Thêm `storage.rules`: chỉ người đăng tải tệp đính kèm lên job của mình khi job còn "open" (tối đa 10MB, đúng các định dạng ứng dụng cho phép, tên file ≤ 200 ký tự), ai đăng nhập cũng xem được, không ai ghi đè, chỉ người đăng xoá; mọi đường dẫn khác bị chặn. `jobs.attachments` tối đa 10 mục. Deploy: `firebase deploy --only storage` (chấp nhận cấp quyền đọc Firestore cho Storage khi được hỏi), rồi rules Firestore và hosting cùng lúc.
- Client không còn tự ghi điểm uy tín, số đánh giá, điểm phạt, số job đang làm/đã hoàn thành, giới hạn nhận việc, xp/level/huy hiệu/role trên hồ sơ (rules chặn, kể cả khi tạo hồ sơ lần đầu). Người đăng không tự hủy job đang làm được nữa: mọi lần hủy đi qua callable `cancelJob` (phạt, hoàn ký quỹ, chặn hủy khi người làm đã báo hoàn thành). Deploy functions trước, rồi rules và hosting cùng lúc.
- Client không còn tạo/sửa `jobCompletions`, ghi `workHistory` hay tự chuyển job sang "đã hoàn thành" (rules chặn), nên người đăng không tự mở khoá đánh giá được nữa. Deploy functions trước, rồi rules và hosting cùng lúc.
- Client không còn tạo, giải ngân, hoàn tiền hay đánh dấu tranh chấp thanh toán (rules chặn mọi ghi vào `payments` và `jobs.paymentStatus`). Trang thanh toán đọc theo id của server; giao dịch cũ (id ngẫu nhiên) vẫn xem được nhưng cần quản trị viên rà soát. Deploy rules trước, rồi functions, rồi hosting.
- Client không còn tự tạo thông báo cho người khác (rules chặn `notifications.create`). Lời mời gửi qua callable `sendJobInvite`. Mỗi job chỉ có một doc hoàn thành (`jobCompletions/{jobId}`), chỉ người đăng và người làm đọc/sửa được và chỉ khi job đang làm. Client không ghi được `cancelReason`, không sửa `createdAt`, `updatedAt` phải là giờ server. Hạn chót lưu `null` (không có hạn) hoặc cuối ngày theo giờ Việt Nam và phải ở tương lai. Trước khi deploy cần chạy migrate đơn ứng tuyển và xử lý doc hoàn thành cũ (xem `docs/backlog/security-holes.md`).
- Siết Firestore rules cho jobs, applications, notifications, ratings: không tạo job dưới tên người khác, không sửa danh sách ứng viên của người khác, mỗi người một đơn cho mỗi job, không tự chấp nhận đơn của mình, chỉ đánh giá sau khi hoàn thành và giữa người đăng với người làm. Trước khi deploy rules cần chạy `unijob-web/scripts/migrate-applications.mjs`.
- Siết chuyển trạng thái job của người đăng (không mở lại job về "open", chỉ chuyển sang "đang làm" khi giao việc, chỉ duyệt đơn khi job còn "open") và làm cứng script migrate đơn ứng tuyển cũ (chỉ giữ các trường hợp lệ, kiểm tra như rules, không tự ứng tuyển, chỉ chuyển đơn `accepted` khi người đó được giao việc).
- Thêm npm override `@grpc/grpc-js` `^1.14.5`: firebase đang ghim `~1.9` (có lỗ hổng mức high). Gỡ override khi firebase cập nhật.
- Nâng cấp phụ thuộc để đóng các cảnh báo Dependabot/npm audit: firebase-admin 14.5, firebase-tools 15.34, react-router 7.18, vite/vitest cập nhật bản vá; thêm override `chokidar` `^4.0.3` và `gaxios>uuid` `^11.1.1` (cho firebase-tools); `npm audit` còn 0 high/critical (3 moderate dev-only qua firebase-tools).
- Hook guard-commit chặn commit/push nằm chung một lệnh với thao tác có thể sửa file (sed, redirect, substitution, tùy chọn git chạy được code), và chỉ cho phép một danh sách tùy chọn/biến môi trường an toàn trên chính lệnh commit/push.
