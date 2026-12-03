// 讲稿预计时长：中文面试语速按 240 字/分钟估算（约 4 字/秒）。
// 只用于告诉学生「这一档实际要讲多久」，不参与证据判定，也不影响任何门禁结论。
export const speechCharsPerSecond = 4;

export function estimateSpeech(text) {
  const plain = String(text)
    .replace(/[*`>#\-\n\r\s]/g, "")
    .replace(/\*\*/g, "");
  const chars = [...plain].length;
  return { chars, seconds: Math.max(1, Math.round(chars / speechCharsPerSecond)) };
}

export function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`;
}

// 「预计 1 分 10 秒 · 约 280 字」，讲稿标题与 HTML 摘要共用。
export function paceLabel(text) {
  const { chars, seconds } = estimateSpeech(text);
  return `预计 ${formatDuration(seconds)} · 约 ${chars} 字`;
}
