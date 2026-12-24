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
  // 命令行参数：--token xxx
  [/(--(?:token|access[-_]?token|key|secret|password)\s+)[^\s"'<>]+/gi, '$1***'],
  // 冒号/等号形态：token: xxx
  [/(\btoken\s*[:=]\s*)[^\s,"'<>]+/gi, '$1***'],
  // Cookie 头里的 token=xxx
  [/(\bCookie:[^\n]*?[A-Za-z0-9_-]*(?:token|session|auth)=)[^;\s]+/gi, '$1***'],
  // DSH 的 cookie 名是 dsh-auth-<hash>=，auth 与 = 之间还有 hash。
  [/(\bCookie:[^\n]*?dsh-auth-[A-Za-z0-9_-]*=)[^;\s]+/gi, '$1***'],
  // URL 里的 user:pass@
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1***@'],
  // JWT 形状
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, 'eyJ***'],
  // GitHub 细粒度 PAT
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, 'github_pat_***'],
  // AWS 访问密钥
  [/\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, 'AKIA***'],
  // Basic 认证头（base64 里可能就是 用户名:密码）
  [/(\bAuthorization\s*:\s*Basic\s+)[A-Za-z0-9+/=]{8,}/gi, '$1***'],
  // 其他认证方案（例如 Authorization: Token xxx）
  [/(\bAuthorization\s*:\s*)(?!Basic\b|Bearer\b)[A-Za-z][A-Za-z0-9_-]*\s+[^\s"']+/gi, '$1***'],
  // 常见自定义认证头
  [/(\bX-(?:Api-Key|Auth-Token|Access-Token)\s*:\s*)[^\s"']+/gi, '$1***'],
  // JSON / 键值对形态的敏感字段（保留键名，替换值）
  [
    /(["']?(?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|client[_-]?secret|secret|password|passwd|token)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi,
    '$1***',
  ],
  // 环境变量/配置里的 *_TOKEN= / *_SECRET= / *_API_KEY= / *_ACCESS_CODE= / *_PASSWORD=
  [/(\b[A-Za-z0-9_]*(?:TOKEN|SECRET|API_?KEY|ACCESS_?CODE|PASSWORD)\s*=)[^\s"'<>]+/gi, '$1***'],
  // 中文形态：访问码/口令/令牌/密码：xxx
  [/((?:访问码|访问口令|口令|令牌|密码|密钥)\s*[:：=]\s*)[^\s"'<>]+/g, '$1***'],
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

/**
 * 按行缓冲再脱敏：token 可能跨多个 data 块到达，必须凑齐一行再打码。
 * @param {(text: string) => void} write - 落盘函数，接收已脱敏文本。
 * @param {number} [maxBuffer] - 未换行内容的上限，超过后先冲刷避免内存膨胀。
 * @returns {{ push: (chunk: unknown) => void, flush: () => void }} 写入器。
 */
export function createLineScrubber(write, maxBuffer = 65536) {
  let pending = '';
  const emit = (text) => {
    if (text !== '') write(text);
  };
  return {
    push(chunk) {
      pending += String(chunk ?? '');
      let index = pending.indexOf('\n');
      while (index >= 0) {
        emit(scrubSecrets(pending.slice(0, index + 1)));
        pending = pending.slice(index + 1);
        index = pending.indexOf('\n');
      }
      if (pending.length > maxBuffer) {
        emit(scrubSecrets(pending));
        pending = '';
      }
    },
    flush() {
      if (pending !== '') {
        emit(scrubSecrets(pending));
        pending = '';
      }
    },
  };
}
