/**
 * 日志脱敏：重启器会把 DSH 的启动输出写进 relaunch.log，其中可能带入口 token。
 * 这里在落盘前把常见凭据形状替换成 ***。
 */

const RULES = [
  // URL 查询参数：?token=xxx / &key=xxx
  [/([?&](?:token|access_token|key|secret|password|passwd|code)=)[^&\s"'<>]+/gi, '$1***'],
  // Bearer 头
  [/(\bBearer\s+)[A-Za-z0-9._~+/-]{8,}=*/gi, '$1***'],
  // 常见密钥前缀
  [/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-***'],
  [/\bgh[pousr]_[A-Za-z0-9]{8,}/g, 'gh*_***'],
  [/\bnpm_[A-Za-z0-9]{8,}/g, 'npm_***'],
  [/\bxox[baprs]-[A-Za-z0-9-]{8,}/g, 'xox*-***'],
];

/**
 * 把文本里的凭据形状打码。
 * @param {unknown} text - 原始文本。
 * @returns {string} 脱敏后的文本。
 */
export function scrubSecrets(text) {
  let value = String(text ?? '');
  for (const [pattern, replacement] of RULES) {
    value = value.replace(pattern, replacement);
  }
  return value;
}
