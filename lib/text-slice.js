// UTF-16 切片工具：所有面向模型的分页/截断共用，避免把代理对切成孤立码元。
// safeSlice 返回实际生效的区间，调用方据此续页和记录连续阅读进度。
export function safeSlice(text, start, end) {
  const s = String(text ?? '');
  let a = Math.max(0, Math.min(s.length, Math.floor(Number(start) || 0)));
  let b = Math.max(a, Math.min(s.length, Math.floor(Number(end) || 0)));
  if (a > 0 && a < s.length && isLow(s.charCodeAt(a)) && isHigh(s.charCodeAt(a - 1))) a -= 1;
  if (b > a && b < s.length && isHigh(s.charCodeAt(b - 1)) && isLow(s.charCodeAt(b))) b -= 1;
  return { text: s.slice(a, b), start: a, end: b };
}

function isHigh(code) { return code >= 0xD800 && code <= 0xDBFF; }
function isLow(code) { return code >= 0xDC00 && code <= 0xDFFF; }

// 搜索片段允许把结尾的半个代理对向前补全（不突破整篇文本边界），
// 与分页“尾端退一”相反，但同样保证输出不是孤立代理。
export function sliceTextSafely(text, start, end) {
  const s = String(text ?? '');
  let a = Math.max(0, Math.min(s.length, Math.floor(Number(start) || 0)));
  let b = Math.max(a, Math.min(s.length, Math.floor(Number(end) || 0)));
  if (a > 0 && a < s.length && isLow(s.charCodeAt(a)) && isHigh(s.charCodeAt(a - 1))) a -= 1;
  if (b > a && b < s.length && isHigh(s.charCodeAt(b - 1)) && isLow(s.charCodeAt(b))) b += 1;
  return s.slice(a, b);
}
