const commonWeakPasswordFragments = [
  "123456",
  "password",
  "qwerty",
  "admin",
  "welcome",
  "letmein",
  "shadowlogic",
  "yinxi",
  "luojichanpin",
];

export function getPasswordPolicyIssues(password: string, email = "") {
  const issues: string[] = [];
  const normalizedPassword = password.toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();
  const emailLocalPart = normalizedEmail.split("@")[0] || "";
  const characterClassCount = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;

  if (password.length < 12) issues.push("至少 12 位");
  if (characterClassCount < 3) issues.push("包含大写字母、小写字母、数字、符号中的至少 3 类");
  if (/\s/.test(password)) issues.push("不能包含空格");
  if (/(.)\1{3,}/.test(password)) issues.push("不能有 4 个以上连续重复字符");
  if (commonWeakPasswordFragments.some((fragment) => normalizedPassword.includes(fragment))) {
    issues.push("不能包含常见弱密码或产品名");
  }
  if (emailLocalPart.length >= 3 && normalizedPassword.includes(emailLocalPart)) {
    issues.push("不能包含邮箱用户名");
  }

  return issues;
}
