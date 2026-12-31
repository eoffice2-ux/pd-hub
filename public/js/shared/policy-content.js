/**
 * public/js/shared/policy-content.js
 * Layer 1 — Bundled default v1.0 policy fallback (mirrors sql_migrations/04_policy_versions_and_consents.sql)
 * and 100% XSS-safe Markdown-lite renderer (escapeHtml FIRST, zero raw HTML, strict CSP compatible).
 */

import { escapeHtml } from "./dom.js";

export const BUNDLED_POLICY_VERSION = "v1.0";
export const BUNDLED_POLICY_CONTACT = "engagement@eiu.edu.vn";

export const BUNDLED_POLICY_DEFAULT = {
  version: BUNDLED_POLICY_VERSION,
  contactEmail: BUNDLED_POLICY_CONTACT,
  titleVi: "Điều khoản Sử dụng & Chính sách Bảo vệ Dữ liệu Cá nhân",
  titleEn: "Terms of Use & Personal Data Protection Policy",
  contentVi: `## 1. Đơn vị chủ quản & Kênh liên hệ
Nền tảng **PD One-Stop Hub** do **Trường Đại học Quốc tế Miền Đông (EIU)** (Văn phòng Kết nối Cộng đồng — OCE & Trung tâm Phát triển Chuyên môn — PDC) quản lý và vận hành. Mọi yêu cầu, góp ý hoặc thực hiện quyền đối với dữ liệu cá nhân vui lòng liên hệ qua email: **engagement@eiu.edu.vn**.

## 2. Dữ liệu cá nhân được thu thập
- **Thông tin hồ sơ:** Họ và tên, địa chỉ email đăng nhập, giới tính, số điện thoại (nếu cung cấp), chức vụ, đơn vị hoặc doanh nghiệp công tác, khoa, phòng ban hoặc ngành học (đối với nhân sự và sinh viên EIU).
- **Dữ liệu học tập & vận hành:** Lịch sử đăng ký hoặc hủy khóa học, bản ghi điểm danh (gồm mã QR và kiểm tra địa chỉ IP Wi-Fi nội bộ khi điểm danh), phản hồi khảo sát khóa học, tình trạng cấp chứng chỉ.
- **Dữ liệu kỹ thuật & bảo mật:** Nhật ký truy cập hệ thống, thời điểm xác thực OTP hoặc mã PIN và phiên bản chính sách đã đồng ý.

## 3. Mục đích xử lý dữ liệu
Kích hoạt và quản lý tài khoản; tổ chức ghi danh, điểm danh và đánh giá chất lượng đào tạo; in, cấp và xác minh chứng chỉ; gửi thông báo vận hành lớp học và mã xác thực (OTP); tổng hợp báo cáo tiến độ và kết quả đào tạo cho đơn vị hoặc doanh nghiệp cử học viên tham gia; đảm bảo an toàn, phòng chống gian lận hệ thống.

## 4. Chia sẻ & tiếp cận dữ liệu
Dữ liệu chỉ được truy cập trong phạm vi cần thiết bởi:
- Giảng viên và điều phối viên đào tạo của EIU.
- Đại diện nhân sự hoặc đào tạo được phân quyền của chính doanh nghiệp hoặc đơn vị cử học viên thông qua Cổng Doanh nghiệp, giới hạn trong phạm vi đơn vị đó.
- Nhà cung cấp hạ tầng kỹ thuật phục vụ vận hành và xác thực (Cloudflare, hệ thống máy chủ EIU, Google hoặc Microsoft OAuth, dịch vụ gửi email).

EIU cam kết **không mua bán hoặc chuyển giao dữ liệu cá nhân cho mục đích thương mại của bên thứ ba**.

## 5. Thời gian xử lý & lưu trữ
Việc xử lý dữ liệu bắt đầu ngay khi bạn xác nhận đồng ý và hoàn tất hồ sơ; dữ liệu được lưu trữ trong suốt thời gian tài khoản hoạt động và theo thời hạn lưu trữ hồ sơ đào tạo, đối chiếu chứng chỉ của EIU hoặc cho đến khi bạn có yêu cầu xóa hợp lệ theo quy định pháp luật.

## 6. Quyền của người dùng (Chủ thể dữ liệu)
Theo quy định pháp luật Việt Nam về bảo vệ dữ liệu cá nhân, bạn có quyền được biết, quyền đồng ý hoặc rút lại sự đồng ý, quyền xem và chỉnh sửa thông tin hồ sơ, quyền yêu cầu hạn chế xử lý hoặc xóa dữ liệu, và quyền khiếu nại thông qua kênh liên hệ **engagement@eiu.edu.vn**.

## 7. Trách nhiệm & Quy tắc sử dụng nền tảng
Bạn cam kết khai báo trung thực và chính xác (đặc biệt Họ tên dùng để cấp chứng chỉ và đúng đơn vị công tác); tự bảo mật tài khoản, email và mã PIN; nghiêm cấm hành vi điểm danh hộ, giả mạo IP hoặc vị trí Wi-Fi, hoặc truy cập trái phép hệ thống. Việc không cung cấp đủ các thông tin bắt buộc hoặc từ chối, rút lại sự đồng ý có thể khiến hệ thống không thể kích hoạt tài khoản, ghi nhận điểm danh hoặc cấp chứng chỉ cho bạn.

## 8. Cập nhật chính sách
Khi chính sách có thay đổi quan trọng, EIU sẽ cập nhật số phiên bản và yêu cầu người dùng đọc, xác nhận lại khi đăng nhập.`,
  contentEn: `## 1. Data Controller & Contact
**PD One-Stop Hub** is operated by **Eastern International University (EIU)** (Office of Community Engagement — OCE & Professional Development Center — PDC). For inquiries or requests regarding your personal data, please contact **engagement@eiu.edu.vn**.

## 2. Personal Data Collected
- **Profile information:** Full name, login email, gender, phone number (if provided), job title or position, organization or company, and EIU school, office, or program (for EIU staff and students).
- **Training & operational records:** Course registrations and withdrawals, attendance check-ins (including QR codes and campus Wi-Fi IP verification), course feedback surveys, and certificate issuance records.
- **Technical & security logs:** Access logs, OTP or PIN verification timestamps, and policy consent records.

## 3. Purposes of Processing
Activating and managing your account; administering course enrollment, attendance tracking, and quality surveys; issuing and verifying certificates; sending operational notifications and OTP verification codes; compiling training progress reports for your sponsoring organization; and maintaining platform security and fraud prevention.

## 4. Data Sharing & Access
Access is strictly limited to:
- Authorized EIU instructors and training coordinators.
- Authorized HR or training representatives of your own sponsoring organization via the Client Portal (scoped exclusively to that organization).
- Essential technical infrastructure and authentication providers (Cloudflare, EIU servers, Google or Microsoft OAuth, email delivery services).

EIU **never sells personal data** to third parties.

## 5. Processing Period & Retention
Processing begins upon your consent and profile completion. Data is retained while your account remains active and for the retention period required for EIU training records and certificate verification, or until a valid deletion request is fulfilled in accordance with applicable law.

## 6. Your Data Subject Rights
Under applicable Vietnamese personal data protection laws, you have the right to be informed, to grant or withdraw consent, to access and update your profile, to request restriction or deletion of your data, and to file complaints by contacting **engagement@eiu.edu.vn**.

## 7. User Obligations & Acceptable Use
You agree to provide accurate information (especially your legal full name for certificates and your actual organization), safeguard your account and PIN, and refrain from proxy check-ins, Wi-Fi or IP spoofing, or unauthorized access. Declining mandatory fields or withdrawing consent may prevent account activation, attendance recording, or certificate issuance.

## 8. Policy Updates
Whenever material updates are made, EIU will publish a new policy version and require users to review and re-confirm upon their next sign-in.`
};

function formatInlineSafe(escapedLine) {
  let out = escapedLine.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(
    /\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g,
    '<a href="mailto:$1" class="pd-policy-link">$1</a>'
  );
  return out;
}

/**
 * Converts Markdown-lite policy text into sanitized HTML.
 * Escapes ALL HTML first so `<script>`, `<img onerror=...>`, etc. can never execute.
 */
export function renderSafePolicyMarkdown(rawText) {
  const safe = escapeHtml(String(rawText || "").replace(/\r\n/g, "\n"));
  const lines = safe.split("\n");
  const blocks = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      blocks.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith("## ")) {
      closeList();
      blocks.push(`<h3 class="pd-policy-h">${formatInlineSafe(line.slice(3).trim())}</h3>`);
      continue;
    }
    if (line.startsWith("### ")) {
      closeList();
      blocks.push(`<h4 class="pd-policy-h-sub">${formatInlineSafe(line.slice(4).trim())}</h4>`);
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) {
        blocks.push('<ul class="pd-policy-list">');
        inList = true;
      }
      blocks.push(`<li>${formatInlineSafe(line.slice(2).trim())}</li>`);
      continue;
    }
    closeList();
    blocks.push(`<p class="pd-policy-p">${formatInlineSafe(line)}</p>`);
  }
  closeList();
  return blocks.join("\n");
}
