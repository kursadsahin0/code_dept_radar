/**
 * Whether a string is a usable git branch name, following git's own ref-name rules: no control
 * characters or spaces, none of `~ ^ : ? * [ \`, no `..`, `//` or `@{`, and it may not start with
 * `/` or `-` or end with `/`, `.` or `.lock`.
 */
export function isValidBranchName(value: string): boolean {
  if (value.length === 0 || value.length > 255) return false;
  if (/[\u0000- \u007f~^:?*[\\]/.test(value)) return false;
  if (value.includes('..') || value.includes('//') || value.includes('@{')) return false;
  if (value.startsWith('/') || value.startsWith('-') || value.endsWith('/') || value.endsWith('.') || value.endsWith('.lock')) return false;
  return true;
}
