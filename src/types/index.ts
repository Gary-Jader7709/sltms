// ===== SLTMS 資料模型 =====

export type RegionId = 'TPE' | 'NTP' | 'TYN' | 'HSZ' | 'TXG' | 'TNN' | 'KHH';

export interface LatLng { lat: number; lng: number }

export interface Region {
  id: RegionId;
  name: string;
  depotName: string;
  depot: LatLng;
  neighbors: RegionId[];
  districts: { name: string; lat: number; lng: number }[];
}

export type ShipmentStatus = '待派單' | '已派單' | '配送中' | '已送達' | '配送延遲' | '配送失敗' | '異常處理中';
export type Priority = '一般' | '優先' | '緊急';
export type CargoType = '一般貨物' | '易碎品' | '冷藏品' | '大型物件' | '文件';

export interface TimelineEvent { time: string; status: string; note: string }

export interface Shipment {
  id: string;              // 貨物編號 SHP-YYMMDD-XXXX
  orderNo: string;         // 訂單編號
  sender: string;
  recipient: string;
  address: string;
  phone: string;
  region: RegionId;
  dest: LatLng;            // 模擬目的地座標
  weightKg: number;
  cargoType: CargoType;
  priority: Priority;
  createdAt: string;       // ISO
  dueAt: string;           // 預計送達期限
  deliveredAt?: string;    // 實際送達時間
  dispatchedAt?: string;
  departedAt?: string;
  status: ShipmentStatus;
  vehicleId?: string;
  driverId?: string;
  progress: number;        // 0-100 模擬配送進度
  distanceKm: number;      // 物流中心至目的地之預估道路距離
  note: string;
  timeline: TimelineEvent[];
}

export type VehicleType = '機車' | '小型貨車' | '中型貨車' | '大型貨車';
export type VehicleStatus = '可用' | '配送中' | '維修中' | '停用';

export interface MaintenanceRecord {
  id: string;
  date: string;
  type: '定期保養' | '故障維修' | '輪胎更換' | '其他';
  description: string;
  costNTD: number;
  done: boolean;
}

export interface Vehicle {
  id: string;
  plate: string;
  type: VehicleType;
  maxLoadKg: number;
  regions: RegionId[];     // 服務區域（第一個為駐點）
  driverId?: string;
  status: VehicleStatus;
  deliveriesCount: number;
  maintenance: MaintenanceRecord[];
}

export type DriverStatus = '待命' | '配送中' | '休假' | '下班';

export interface Driver {
  id: string;
  name: string;
  phone: string;
  status: DriverStatus;
  vehicleId?: string;
  completedCount: number;
  onTimeCount: number;
}

export type ExceptionType = '車輛故障' | '配送延遲' | '貨物損壞' | '貨物遺失' | '收件人不在' | '配送地址錯誤' | '交通阻塞' | '其他異常';
export type Severity = '低' | '中' | '高' | '嚴重';
export type ExceptionStatus = '待處理' | '處理中' | '已解決';

export interface ReassignRecord {
  time: string;
  shipmentId: string;
  fromVehicleId?: string;
  toVehicleId: string;
  toDriverId?: string;
  etaBefore?: string;
  etaAfter: string;
}

export interface ExceptionEvent {
  id: string;              // EXC-YYMMDD-XXX
  occurredAt: string;
  shipmentIds: string[];
  vehicleId?: string;
  driverId?: string;
  type: ExceptionType;
  severity: Severity;
  description: string;
  status: ExceptionStatus;
  progressNote: string;
  result?: string;
  closedAt?: string;
  reassignments: ReassignRecord[];
  originalEtas?: Record<string, string>; // 故障當下各貨物原預計送達時間
}

export interface AppNotification {
  id: string;
  time: string;
  level: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  message: string;
  read: boolean;
  link?: string;
}

export type Role = '管理人員' | '調度人員' | '配送司機';

export interface AuditLog { id: string; time: string; role: Role; action: string; target: string }

export interface DispatchLog {
  id: string;
  time: string;
  shipmentId: string;
  vehicleId: string;
  driverId?: string;
  mode: '手動' | '智慧推薦' | '批次自動' | '異常改派';
  score?: number;
  reason: string;
}

export interface AppState {
  schemaVersion: number;
  seededAt: string;
  seq: number;             // 流水號產生器
  shipments: Shipment[];
  vehicles: Vehicle[];
  drivers: Driver[];
  exceptions: ExceptionEvent[];
  notifications: AppNotification[];
  dispatchLogs: DispatchLog[];
  auditLogs: AuditLog[];
}

export const SHIPMENT_STATUSES: ShipmentStatus[] = ['待派單', '已派單', '配送中', '已送達', '配送延遲', '配送失敗', '異常處理中'];
export const ACTIVE_STATUSES: ShipmentStatus[] = ['已派單', '配送中', '配送延遲', '異常處理中'];
export const PRIORITIES: Priority[] = ['一般', '優先', '緊急'];
export const CARGO_TYPES: CargoType[] = ['一般貨物', '易碎品', '冷藏品', '大型物件', '文件'];
export const VEHICLE_TYPES: VehicleType[] = ['機車', '小型貨車', '中型貨車', '大型貨車'];
export const VEHICLE_STATUSES: VehicleStatus[] = ['可用', '配送中', '維修中', '停用'];
export const DRIVER_STATUSES: DriverStatus[] = ['待命', '配送中', '休假', '下班'];
export const EXCEPTION_TYPES: ExceptionType[] = ['車輛故障', '配送延遲', '貨物損壞', '貨物遺失', '收件人不在', '配送地址錯誤', '交通阻塞', '其他異常'];
export const SEVERITIES: Severity[] = ['低', '中', '高', '嚴重'];
