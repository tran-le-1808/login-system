/**
 * Che email khi cho người khác xem: "lananh@gmail.com" -> "la***@gmail.com".
 * Giữ tên miền vì frontend nhận ra tài khoản khách qua đuôi @guest.invalid.
 */
export function maskEmail(email?: string): string {
  const at = email?.lastIndexOf('@') ?? -1;
  if (!email || at < 1) return '';
  return `${email.slice(0, Math.min(2, at - 1))}***${email.slice(at)}`;
}
