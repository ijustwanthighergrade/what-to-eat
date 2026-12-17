// 設定與常數。純資料，不引用 DOM 或 google 全域物件。

export const SCHEMA_VERSION = 1;

/** 預設料理類別。query 預設等於 label，使用者可改。 */
export const DEFAULT_CATEGORY_LABELS = [
  '日式料理', '韓式料理', '泰式料理', '越南料理', '台式小吃', '便當',
  '火鍋', '拉麵', '義式料理', '美式漢堡', '素食', '早午餐',
];

export function makeDefaultCategories() {
  return DEFAULT_CATEGORY_LABELS.map((label, i) => ({
    id: `cat-${i + 1}`,
    label,
    query: label,
  }));
}

/** 距離選項（公尺） */
export const RADIUS_OPTIONS = [500, 1000, 2000, 3000];
export const DEFAULT_RADIUS = 1000;

/** 預算選項（每人、新台幣）。區間為 [min, max)，max 為 Infinity 代表無上限。 */
export const BUDGET_OPTIONS = [
  { id: 'any', label: '不限', min: 0, max: Infinity },
  { id: 'lt200', label: '200 以下', min: 0, max: 200 },
  { id: '200-400', label: '200～400', min: 200, max: 400 },
  { id: '400-1000', label: '400～1000', min: 400, max: 1000 },
  { id: 'gte1000', label: '1000 以上', min: 1000, max: Infinity },
];
export const DEFAULT_BUDGET_ID = 'any';

/**
 * 價位等級推估表（每人、新台幣，區間 [start, end)，end=null 為無上限）。
 * 注意：這是「推估」，Google 沒有公布各等級對應的金額；數字是依台灣餐飲行情抓的粗略值，
 * 可自行調整。畫面上凡是用這張表判斷的店，都會標示「（依價位等級推估）」。
 */
export const PRICE_LEVEL_ESTIMATE = {
  FREE: { start: 0, end: 1 },
  INEXPENSIVE: { start: 0, end: 200 },
  MODERATE: { start: 200, end: 400 },
  EXPENSIVE: { start: 400, end: 1000 },
  VERY_EXPENSIVE: { start: 1000, end: null },
};

export const PRICE_LEVEL_LABELS = {
  FREE: '免費',
  INEXPENSIVE: '平價',
  MODERATE: '中等價位',
  EXPENSIVE: '偏貴',
  VERY_EXPENSIVE: '很貴',
};

/** 評論推薦句關鍵字 */
export const REVIEW_KEYWORDS = [
  '好吃', '推薦', '必點', '美味', '好喝', '大推', '超讚', '回訪', '招牌', 'CP值',
];
export const MAX_HIGHLIGHT_SENTENCES = 3;
export const MAX_HIGHLIGHT_CHARS = 100;

/** 篩選預設值 */
export const DEFAULT_TOP_N = 8;            // 篩選後預設勾選進轉盤的家數
export const DEFAULT_EXCLUDE_DAYS = 3;     // 最近 N 天吃過的不再出現（0 = 不排除）
export const FAIR_WINDOW_DAYS = 14;        // 付錢公平權重的計算天數
export const MIN_WHEEL_ITEMS = 2;

/** Google Maps 搜尋參數 */
export const SEARCH_MAX_RESULTS = 20;
export const SEARCH_LANGUAGE = 'zh-TW';
export const SEARCH_REGION = 'tw';
export const PLACE_FIELDS = [
  'id', 'displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount',
  'priceLevel', 'priceRange', 'googleMapsURI', 'reviews', 'reviewSummary',
];

export const MAX_NAME_LENGTH = 40;
export const WHEEL_LABEL_MAX_CHARS = 8;
