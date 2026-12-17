import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyError, describeGeoError, moneyToNumber, placeToShopData } from '../js/places.js';

test('Place → ShopData：欄位轉換（LatLng 方法、PriceRange、Review、ReviewSummary）', () => {
  const place = {
    id: 'ChIJ123',
    displayName: '好店',
    formattedAddress: '台北市某路 1 號',
    location: { lat: () => 25.03, lng: () => 121.56 },
    rating: 4.6,
    userRatingCount: 321,
    priceLevel: 'MODERATE',
    priceRange: {
      startPrice: { currencyCode: 'TWD', units: 200, nanos: 0 },
      endPrice: { currencyCode: 'TWD', units: 400, nanos: 500000000 },
    },
    googleMapsURI: 'https://maps.google.com/?cid=1',
    reviews: [{
      rating: 5, text: '超好吃', relativePublishTimeDescription: '1 個月前',
      googleMapsURI: 'https://maps.google.com/?review=1',
      authorAttribution: { displayName: '阿美', photoURI: 'https://lh3.googleusercontent.com/a', uri: 'https://maps.google.com/contrib/1' },
    }, {
      rating: 3, text: 'x', authorAttribution: { displayName: '壞人', photoURI: 'javascript:alert(1)', uri: 'data:text/html,x' },
    }],
    reviewSummary: { text: '摘要', disclosureText: '免責', flagContentURI: 'https://x.example/flag', reviewsURI: 'https://x.example/r' },
  };
  const s = placeToShopData(place);
  assert.equal(s.id, 'ChIJ123');
  assert.equal(s.name, '好店');
  assert.equal(s.lat, 25.03);
  assert.equal(s.lng, 121.56);
  assert.equal(s.priceLevel, 'MODERATE');
  assert.deepEqual(s.priceRange, { currency: 'TWD', start: 200, end: 400.5 });
  assert.equal(s.mapsUrl, 'https://maps.google.com/?cid=1');
  assert.equal(s.reviews[0].authorName, '阿美');
  assert.equal(s.reviews[0].mapsUrl, 'https://maps.google.com/?review=1');
  assert.equal(s.reviews[0].relativeTime, '1 個月前');
  // 不安全的網址一律變 null
  assert.equal(s.reviews[1].authorPhotoUrl, null);
  assert.equal(s.reviews[1].authorUrl, null);
  assert.deepEqual(s.reviewSummary, { text: '摘要', disclosureText: '免責', flagUrl: 'https://x.example/flag', reviewsUrl: 'https://x.example/r' });
});

test('Place → ShopData：缺資料時為 null / 空陣列，endPrice 缺 = 無上限', () => {
  const s = placeToShopData({
    id: 'p', displayName: 'N', location: { lat: 1, lng: 2 },
    priceRange: { startPrice: { currencyCode: 'TWD', units: '1000' } },
  });
  assert.equal(s.rating, null);
  assert.equal(s.userRatingCount, null);
  assert.equal(s.priceLevel, null);
  assert.equal(s.mapsUrl, null);
  assert.deepEqual(s.reviews, []);
  assert.equal(s.reviewSummary, null);
  assert.deepEqual(s.priceRange, { currency: 'TWD', start: 1000, end: null });
  assert.equal(s.lat, 1);
});

test('Money 轉數字：units 可以是數字或字串，加上 nanos', () => {
  assert.equal(moneyToNumber({ units: 12, nanos: 250000000 }), 12.25);
  assert.equal(moneyToNumber({ units: '300' }), 300);
  assert.equal(moneyToNumber(null), null);
});

test('起訖幣別不同的 priceRange 視為沒有區間', () => {
  const s = placeToShopData({
    id: 'p', displayName: 'N', location: { lat: 1, lng: 2 },
    priceRange: { startPrice: { currencyCode: 'TWD', units: 1 }, endPrice: { currencyCode: 'USD', units: 2 } },
  });
  assert.equal(s.priceRange, null);
});

test('錯誤分類：金鑰、API 未啟用、配額、網路、未知；原始訊息保留且金鑰被遮蔽', () => {
  const k = 'TEST_KEY_ABCD';
  assert.equal(classifyError(new Error('RefererNotAllowedMapError'), k).code, 'KEY_INVALID');
  assert.equal(classifyError(new Error('Places API (New) has not been used in project 1 before or it is disabled'), k).code, 'API_NOT_ENABLED');
  assert.equal(classifyError(new Error('RESOURCE_EXHAUSTED: quota exceeded'), k).code, 'QUOTA');
  assert.equal(classifyError(new Error('Failed to fetch'), k).code, 'NETWORK');
  const unk = classifyError(new Error(`weird ${k} thing`), k);
  assert.equal(unk.code, 'UNKNOWN');
  assert.ok(unk.raw.includes('weird') && !unk.raw.includes(k));
  assert.ok(unk.message);
});

test('定位錯誤訊息', () => {
  assert.match(describeGeoError({ code: 1 }), /拒絕/);
  assert.match(describeGeoError({ code: 3 }), /逾時/);
});
