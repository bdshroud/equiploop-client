export type MaintenanceWindow = {
  _id?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: string;
  createdBy: string; // user ID or "system"
  createdAt?: string;
};

export type MaintenanceLog = {
  _id?: string;
  operatingHours: number;
  serviceType: string;
  notes?: string;
  performedAt: string; // YYYY-MM-DD or ISO
  performedBy: string; // user ID or "system"
};

export interface Equipment {
  _id: string;
  title: string;
  equipmentName: string;
  category: EquipmentCategory;
  rentalType: RentalType;
  rentalPrice: number;
  pricePerDay: number;
  availableQuantity: number;
  securityDeposit: number;
  condition: EquipmentCondition;
  brand: string;
  model: string;
  rentalTerms: string;
  description: string;
  images: string[];
  specifications: Record<string, string>;
  location: EquipmentLocation;
  availability: boolean;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  status: string; // Approved | Pending | Rejected | Hidden
  isFeatured: boolean;
  rating: number; // 4.5 to 5.0
  totalReviews: number;
  totalBookings: number;
  // NEW maintenance fields (optional – legacy equipment may not have these yet)
  operatingHours?: number;
  serviceIntervalHours?: number | null;
  lastServicedAt?: string | null;
  serviceStatus?: 'OK' | 'MAINTENANCE_DUE';
  maintenanceWindows?: MaintenanceWindow[];
  maintenanceLogs?: MaintenanceLog[];
  createdAt?: string;
  updatedAt?: string;
}

/** Shared EquipLoop domain types (mirrors server contract). */
export type EquipmentCategory =
  | "Construction Equipment"
  | "Photography Equipment"
  | "Vehicles & Transportation"
  | "Agriculture Equipment"
  | "Electronics"
  | "Event Equipment"
  | "Power Tools"
  | "Heavy Machinery"
  | "Material Handling"
  | "Generators & Power";

export type EquipmentCondition = "Brand New" | "Excellent" | "Good";

export type RentalType = "Daily" | "Weekly" | "Monthly";

export interface EquipmentLocation {
  city: string;
  state: string;
  address?: string;
}

/** Back-compat alias: the card component and browse page both refer to this name. */
export type EquipmentItem = Equipment;

/** Equipment list response (also used by the browse page). */
export interface EquipmentListResponse extends ApiResponse<Equipment[]> {
  pagination?: PaginatedInfo<Equipment>;
}

export type EquipmentSort =
  | "recently-added"
  | "price-asc"
  | "price-desc"
  | "rating-desc"
  | "popular";

export interface EquipmentFilters {
  search?: string;
  location?: string;
  category?: string;
  rentalType?: string; // "All" or a RentalType
  minPrice?: string;
  maxPrice?: string;
  availability?: string; // "" or "true"
  sort: EquipmentSort;
}

export interface PaginatedInfo<T = unknown> {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  items?: T[];
  data?: T[];
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  url?: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T> {
  pagination?: PaginatedInfo<T>;
}

export interface EquipmentReview {
  _id: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export type DepositStatus =
  | "NONE"
  | "AUTHORIZED"
  | "RELEASED"
  | "PARTIALLY_CAPTURED"
  | "CAPTURED"
  | "FAILED";

export interface BookingDepositInfo {
  depositAmount?: number;
  depositCurrency?: string;
  depositPaymentIntentId?: string | null;
  depositStatus?: DepositStatus;
  depositCapturedAmount?: number;
  depositCaptureReason?: string;
  depositReleasedAt?: string;
  depositCapturedAt?: string;
  securityDeposit?: number;
}

export interface BookingResponse extends BookingDepositInfo {
  _id: string;
  status?: string;
  paymentStatus?: string;
}

/** Better Auth payloads (see src/lib/auth.ts for configuration details). */
export interface BetterAuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role?: string;
  phone?: string;
  address?: string;
  image?: string | null;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface BetterAuthSession {
  id: string;
  token: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  expires?: boolean;
  ipAddress?: string;
  userAgent?: string;
}

export interface EquipLoopSession {
  user: BetterAuthUser;
  session: BetterAuthSession;
}

export interface EquipmentRecommendDateRange {
  startDate: string;
  endDate: string;
}

export interface RecommendedFilters {
  categories: string[];
  maxDailyRate: number | null;
  powerType: string | null;
  keywords: string[];
}

export interface EquipmentRecommendResponse {
  reasoning: string;
  extractedFilters: RecommendedFilters;
  results: Equipment[];
  fallbackUsed: boolean;
  dateRange?: EquipmentRecommendDateRange;
}

export interface QuoteLineItem {
  equipmentId: string;
  title: string;
  category: EquipmentCategory;
  dailyRate: number;
  durationDays: number;
  quantity: number;
  lineTotal: number;
  imageUrl: string;
}

export interface QuoteEstimateResponse {
  scopeSummary: string;
  estimatedOperatingHours: number;
  suggestedAttachments: string[];
  deliveryWindowNote: string;
  lineItems: QuoteLineItem[];
  subtotal: number;
  estimatedDeliveryFee: number;
  estimatedTotal: number;
  recommendedCategories: string[];
  durationDays: number;
  locationKm: number | null;
  fallbackUsed: boolean;
}
