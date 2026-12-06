// The exact English labels the original normal homepage used for its paint
// operation dropdown and journal Operation column; preserved verbatim so the
// original bench controls keep their stable visible wording.
export const PAINT_LABELS = {
  'test-A': 'Cache A test value 2',
  'test-B': 'Cache B test value 3',
  'cached-A': 'Cache A final value 5',
  'cached-B': 'Cache B final value 7',
  'direct-A': 'Direct A final value 5',
  'direct-B': 'Direct B final value 7',
  fence: 'Publish dirty cells',
};

// Shared Chinese labels for the Tile Relay bench, work-order pages and
// independent display pages.  The keys are the physical action ids produced
// by src/journal.mjs move().
export const ACTION_LABELS = {
  'test-A': '缓存 A 测试值 2（真首刷）',
  'test-B': '缓存 B 测试值 3（基线对刷）',
  'cached-A': '缓存 A 目标值 5',
  'cached-B': '缓存 B 目标值 7',
  'direct-A': '直接提交 A 整块四格 = 5',
  'direct-B': '直接提交 B 整块四格 = 7',
  fence: 'Fence 逐格写回待写脏格',
};

export const SCREEN_LABELS = {
  clear: 'Clear · 显示端双块全冷',
  retained: 'Retained · 显示端旧驻 B 老格 3',
  masked: 'Masked · B 被遮住待补',
};

export const SCREEN_SHORT = { clear: 'Clear', retained: 'Retained', masked: 'Masked' };

export const VERDICT_TEXT = {
  'waiting-A': '待先实读 A',
  'waiting-B': 'A 已实读存票 · 待 B 真探',
  accepted: '5/7 收：Clear 两端都从公开 RAM 读到目标格',
  'stale-rejected': '5/3 真退：Retained 本地旧驻块返回老值 3，不是公开 RAM 的 7',
  'masked-pending': '遮挡待：Masked 真读 A=5，B 被遮住有待补',
  'A-mismatch': 'A 所见值不是 5，不予收屏',
  'clear-mismatch': 'Clear 的 B 未从公开 RAM 得到 7',
  'retained-mismatch': 'Retained 的 B 未命中真实旧驻 3',
  'masked-unexpected': 'Masked 的 B 不应给出常规像素',
};
