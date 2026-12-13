import type { Region, RegionId, VehicleType } from '../types';

// 模擬配送區域：座標為各行政區概略中心點，僅供模擬距離與地圖展示使用
export const REGIONS: Region[] = [
  {
    id: 'TPE', name: '臺北市', depotName: '臺北內湖物流中心', depot: { lat: 25.0784, lng: 121.5753 }, neighbors: ['NTP'],
    districts: [
      { name: '中正區', lat: 25.0324, lng: 121.5199 }, { name: '大安區', lat: 25.0264, lng: 121.5436 },
      { name: '信義區', lat: 25.0330, lng: 121.5654 }, { name: '中山區', lat: 25.0640, lng: 121.5330 },
      { name: '松山區', lat: 25.0500, lng: 121.5777 }, { name: '士林區', lat: 25.0930, lng: 121.5246 },
      { name: '內湖區', lat: 25.0690, lng: 121.5890 }, { name: '文山區', lat: 24.9890, lng: 121.5700 },
    ],
  },
  {
    id: 'NTP', name: '新北市', depotName: '新北五股物流中心', depot: { lat: 25.0827, lng: 121.4381 }, neighbors: ['TPE', 'TYN'],
    districts: [
      { name: '板橋區', lat: 25.0143, lng: 121.4672 }, { name: '新莊區', lat: 25.0360, lng: 121.4500 },
      { name: '三重區', lat: 25.0615, lng: 121.4880 }, { name: '中和區', lat: 24.9990, lng: 121.4990 },
      { name: '永和區', lat: 25.0080, lng: 121.5160 }, { name: '新店區', lat: 24.9670, lng: 121.5420 },
      { name: '土城區', lat: 24.9720, lng: 121.4430 }, { name: '汐止區', lat: 25.0630, lng: 121.6400 },
    ],
  },
  {
    id: 'TYN', name: '桃園市', depotName: '桃園南崁物流中心', depot: { lat: 25.0480, lng: 121.2930 }, neighbors: ['NTP', 'HSZ'],
    districts: [
      { name: '桃園區', lat: 24.9937, lng: 121.3010 }, { name: '中壢區', lat: 24.9650, lng: 121.2250 },
      { name: '蘆竹區', lat: 25.0450, lng: 121.2920 }, { name: '龜山區', lat: 25.0300, lng: 121.3500 },
      { name: '八德區', lat: 24.9530, lng: 121.2920 }, { name: '平鎮區', lat: 24.9450, lng: 121.2180 },
    ],
  },
  {
    id: 'HSZ', name: '新竹市', depotName: '新竹科學園區轉運站', depot: { lat: 24.7800, lng: 121.0000 }, neighbors: ['TYN', 'TXG'],
    districts: [
      { name: '東區', lat: 24.8010, lng: 120.9710 }, { name: '北區', lat: 24.8160, lng: 120.9580 },
      { name: '香山區', lat: 24.7790, lng: 120.9300 },
    ],
  },
  {
    id: 'TXG', name: '臺中市', depotName: '臺中西屯物流中心', depot: { lat: 24.1810, lng: 120.6170 }, neighbors: ['HSZ'],
    districts: [
      { name: '西屯區', lat: 24.1810, lng: 120.6400 }, { name: '北屯區', lat: 24.1820, lng: 120.6860 },
      { name: '南屯區', lat: 24.1380, lng: 120.6430 }, { name: '西區', lat: 24.1410, lng: 120.6670 },
      { name: '大里區', lat: 24.0990, lng: 120.6780 }, { name: '豐原區', lat: 24.2520, lng: 120.7180 },
    ],
  },
  {
    id: 'TNN', name: '臺南市', depotName: '臺南永康物流中心', depot: { lat: 23.0260, lng: 120.2550 }, neighbors: ['KHH'],
    districts: [
      { name: '東區', lat: 22.9800, lng: 120.2240 }, { name: '中西區', lat: 22.9920, lng: 120.1990 },
      { name: '永康區', lat: 23.0260, lng: 120.2570 }, { name: '安平區', lat: 22.9920, lng: 120.1660 },
      { name: '北區', lat: 23.0090, lng: 120.2080 }, { name: '仁德區', lat: 22.9720, lng: 120.2510 },
    ],
  },
  {
    id: 'KHH', name: '高雄市', depotName: '高雄前鎮物流中心', depot: { lat: 22.5950, lng: 120.3070 }, neighbors: ['TNN'],
    districts: [
      { name: '前鎮區', lat: 22.5950, lng: 120.3190 }, { name: '苓雅區', lat: 22.6240, lng: 120.3120 },
      { name: '三民區', lat: 22.6470, lng: 120.3000 }, { name: '左營區', lat: 22.6870, lng: 120.2960 },
      { name: '鳳山區', lat: 22.6270, lng: 120.3570 }, { name: '鼓山區', lat: 22.6450, lng: 120.2740 },
      { name: '楠梓區', lat: 22.7270, lng: 120.3260 },
    ],
  },
];

export const REGION_MAP: Record<RegionId, Region> = Object.fromEntries(REGIONS.map((r) => [r.id, r])) as Record<RegionId, Region>;
export const regionName = (id: RegionId) => REGION_MAP[id]?.name ?? id;

// 車種參數（模擬假設）
export const VEHICLE_SPECS: Record<VehicleType, { maxLoadKg: number; speedKmh: number; costPerKm: number; fixedCost: number; maxItemKg: number }> = {
  機車: { maxLoadKg: 50, speedKmh: 30, costPerKm: 3, fixedCost: 300, maxItemKg: 20 },
  小型貨車: { maxLoadKg: 600, speedKmh: 35, costPerKm: 8, fixedCost: 800, maxItemKg: 300 },
  中型貨車: { maxLoadKg: 1200, speedKmh: 32, costPerKm: 12, fixedCost: 1300, maxItemKg: 800 },
  大型貨車: { maxLoadKg: 2500, speedKmh: 28, costPerKm: 18, fixedCost: 2000, maxItemKg: 2500 },
};

export const STOP_MINUTES = 8;          // 每個停靠點平均卸貨時間（分鐘）
export const ROAD_FACTOR = 1.35;        // 直線距離換算道路距離係數
