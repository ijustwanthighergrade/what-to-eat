// 載入 Google Maps JavaScript API、呼叫 Place.searchByText、把 Place 轉成純物件 ShopData。
// 模組載入時不碰 window / document / google；只有被呼叫的函式才會用到，所以測試可以直接 import。
// 金鑰只會被放進 Google 官方載入網址（maps.googleapis.com）的 key 參數，不 log、不放進我們的 URL。

import {
  PLACE_FIELDS,
  SEARCH_LANGUAGE,
  SEARCH_MAX_RESULTS,
  SEARCH_REGION,
} from './config.js';
import { normalizePriceLevel, safeHttpsUrl } from './shops.js';

let loadedKey = null;
let placesLibPromise = null;
let authFailed = false;

// ---------- 載入 Maps JavaScript API ----------

/**
 * Google 官方文件的「動態載入（Dynamic Library Import）」啟動程式（bootstrap loader），
 * 出處：https://developers.google.com/maps/documentation/javascript/load-maps-js-api
 * 它只建立 google.maps.importLibrary，真正的 API 要到第一次 importLibrary 才會下載。
 * 內容照官方範例，只把函式包起來讓 key 由參數帶入。
 */
function installBootstrapLoader(options) {
  // eslint-disable-next-line
  (g=>{var h,a,k,p="The Google Maps JavaScript API",c="google",l="importLibrary",q="__ib__",m=document,b=window;b=b[c]||(b[c]={});var d=b.maps||(b.maps={}),r=new Set,e=new URLSearchParams,u=()=>h||(h=new Promise(async(f,n)=>{await (a=m.createElement("script"));e.set("libraries",[...r]+"");for(k in g)e.set(k.replace(/[A-Z]/g,t=>"_"+t[0].toLowerCase()),g[k]);e.set("callback",c+".maps."+q);a.src=`https://maps.${c}apis.com/maps/api/js?`+e;d[q]=f;a.onerror=()=>h=n(Error(p+" could not load."));a.nonce=m.querySelector("script[nonce]")?.nonce||"";m.head.append(a)}));d[l]?console.warn(p+" only loads once. Ignoring:",g):d[l]=(f,...n)=>r.add(f)&&u().then(()=>d[l](f,...n))})(options);
}

/** 目前頁面載入 Maps API 時用的金鑰（沒載入過是 null）。 */
export function getLoadedKey() {
  return loadedKey;
}

/**
 * 載入 places 函式庫。金鑰一旦用於載入就不能在同一頁面更換
 * （官方 loader 只會載入一次），要換金鑰請重新整理頁面。
 */
export function loadPlacesLibrary(apiKey) {
  if (!apiKey) return Promise.reject(makeError('NO_KEY', '尚未設定 Google 金鑰'));
  if (loadedKey !== null && loadedKey !== apiKey) {
    return Promise.reject(makeError('KEY_CHANGED', '金鑰已變更，請重新整理頁面後再搜尋'));
  }
  if (!placesLibPromise) {
    loadedKey = apiKey;
    authFailed = false;
    // Google 在金鑰無效等情況會呼叫這個全域函式（官方機制）。
    window.gm_authFailure = () => { authFailed = true; };
    installBootstrapLoader({ key: apiKey, v: 'weekly' });
    placesLibPromise = window.google.maps.importLibrary('places').catch((e) => {
      placesLibPromise = null; // 允許重試
      loadedKey = null;
      throw e;
    });
  }
  return placesLibPromise;
}

// ---------- 錯誤 ----------

export function makeError(code, message, raw = '') {
  const err = new Error(message);
  err.code = code;
  err.raw = raw;
  return err;
}

function redact(text, apiKey) {
  let s = String(text ?? '');
  if (apiKey) s = s.split(apiKey).join('［金鑰已隱藏］');
  return s;
}

/**
 * 把各種錯誤轉成 { code, message(中文), raw(原始訊息，已遮蔽金鑰) }。
 * 不吞錯：判斷不出來時一樣回傳 UNKNOWN 並附原始訊息。
 */
export function classifyError(err, apiKey = '') {
  if (err && err.code && ['NO_KEY', 'KEY_CHANGED'].includes(err.code)) {
    return { code: err.code, message: err.message, raw: '' };
  }
  const raw = redact(err && (err.message || String(err)), apiKey);
  const rawCode = redact(err && err.code ? String(err.code) : '', apiKey);
  const hay = `${rawCode} ${raw}`;
  let code = 'UNKNOWN';
  let message = '搜尋時發生未知錯誤';
  if (authFailed || /InvalidKey|API key not valid|API_KEY_INVALID|ApiKeyNotFound|RefererNotAllowed|referer|REQUEST_DENIED|Invalid API key/i.test(hay)) {
    code = 'KEY_INVALID';
    message = '金鑰無效，或這個網址沒有被允許使用這把金鑰（請檢查金鑰、網站限制與 API 限制）';
  } else if (/not enabled|has not been used|SERVICE_DISABLED|ApiNotActivated|API_NOT_ACTIVATED|PERMISSION_DENIED/i.test(hay)) {
    code = 'API_NOT_ENABLED';
    message = '尚未啟用所需的 API（需要啟用「Places API (New)」與「Maps JavaScript API」），或金鑰沒有權限';
  } else if (/quota|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|OVER_DAILY_LIMIT|rate limit|429/i.test(hay)) {
    code = 'QUOTA';
    message = '配額已用完或請求太頻繁，請稍後再試，或到 Google Cloud 檢查配額';
  } else if (/network|Failed to fetch|could not load|NetworkError|ERR_|timeout|offline/i.test(hay)) {
    code = 'NETWORK';
    message = '網路錯誤，無法連到 Google，請檢查連線後重試';
  } else if (/INVALID_ARGUMENT|invalid field|Unknown field/i.test(hay)) {
    code = 'BAD_REQUEST';
    message = '請求格式被 Google 拒絕（可能是欄位名稱有誤）';
  }
  return { code, message, raw };
}

export function describeGeoError(err) {
  const code = err && err.code;
  if (code === 1) return '你拒絕了定位權限。請在瀏覽器網址列旁的權限設定允許定位，再按重試。';
  if (code === 2) return '無法取得目前位置（裝置定位不可用）。請確認定位功能已開啟後重試。';
  if (code === 3) return '定位逾時，請重試。';
  return `定位失敗：${(err && err.message) || '原因不明'}`;
}

export function getCurrentPosition(options = { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(Object.assign(new Error('此瀏覽器不支援定位'), { code: 2 }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      reject,
      options,
    );
  });
}

// ---------- Place → ShopData ----------

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** Money（units 在 JS 版是 number，REST 版是字串；nanos 為 10^-9 單位）→ 數字 */
export function moneyToNumber(m) {
  if (!m) return null;
  const units = toNum(m.units) ?? 0;
  const nanos = toNum(m.nanos) ?? 0;
  return units + nanos / 1e9;
}

function strOrNull(v) {
  return typeof v === 'string' && v !== '' ? v : null;
}

function convertPriceRange(pr) {
  if (!pr || !pr.startPrice) return null;
  const start = moneyToNumber(pr.startPrice);
  if (start === null) return null;
  const end = pr.endPrice ? moneyToNumber(pr.endPrice) : null;
  const currency = strOrNull(pr.startPrice.currencyCode);
  // 起訖幣別不一致時無法比較，當作沒有區間。
  if (pr.endPrice && strOrNull(pr.endPrice.currencyCode) !== currency) return null;
  return { currency, start, end };
}

function convertReview(r) {
  const a = r.authorAttribution || {};
  return {
    authorName: strOrNull(a.displayName) ?? '匿名',
    authorPhotoUrl: safeHttpsUrl(a.photoURI),
    authorUrl: safeHttpsUrl(a.uri),
    rating: toNum(r.rating),
    text: typeof r.text === 'string' ? r.text : '',
    relativeTime: strOrNull(r.relativePublishTimeDescription),
    mapsUrl: safeHttpsUrl(r.googleMapsURI),
  };
}

function convertReviewSummary(s) {
  if (!s || typeof s.text !== 'string' || s.text.trim() === '') return null;
  return {
    text: s.text,
    disclosureText: strOrNull(s.disclosureText),
    flagUrl: safeHttpsUrl(s.flagContentURI),
    reviewsUrl: safeHttpsUrl(s.reviewsURI),
  };
}

/** google.maps.places.Place → ShopData（純物件）。location 可能是 LatLng（lat() 方法）或字面值。 */
export function placeToShopData(place) {
  const loc = place.location;
  const lat = loc ? (typeof loc.lat === 'function' ? loc.lat() : loc.lat) : null;
  const lng = loc ? (typeof loc.lng === 'function' ? loc.lng() : loc.lng) : null;
  const name = typeof place.displayName === 'string' ? place.displayName : (place.displayName?.text ?? '');
  return {
    id: String(place.id),
    name,
    address: strOrNull(place.formattedAddress) ?? '',
    lat: toNum(lat),
    lng: toNum(lng),
    rating: toNum(place.rating),
    userRatingCount: toNum(place.userRatingCount),
    priceLevel: normalizePriceLevel(place.priceLevel),
    priceRange: convertPriceRange(place.priceRange),
    mapsUrl: safeHttpsUrl(place.googleMapsURI),
    reviews: Array.isArray(place.reviews) ? place.reviews.map(convertReview) : [],
    reviewSummary: convertReviewSummary(place.reviewSummary),
  };
}

// ---------- 搜尋 ----------

/**
 * 以文字搜尋附近店家。
 * 不使用 priceLevels 參數（會讓沒有價位資料的店消失），預算由本地篩選。
 */
export async function searchShops({ apiKey, query, center, radius, openNowOnly }) {
  try {
    const { Place } = await loadPlacesLibrary(apiKey);
    const request = {
      textQuery: query,
      fields: PLACE_FIELDS,
      locationBias: { center: { lat: center.lat, lng: center.lng }, radius },
      language: SEARCH_LANGUAGE,
      region: SEARCH_REGION,
      maxResultCount: SEARCH_MAX_RESULTS,
    };
    if (openNowOnly) request.isOpenNow = true;
    const { places } = await Place.searchByText(request);
    if (authFailed) throw makeError('KEY_INVALID', 'gm_authFailure');
    return (places ?? []).map(placeToShopData);
  } catch (e) {
    const info = classifyError(e, apiKey);
    const err = makeError(info.code, info.message, info.raw);
    throw err;
  }
}
