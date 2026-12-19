/** Response shapes from docs/wb-api-v1.md (only the fields SellerPulse uses). */

export interface WbCard {
  nmID: number;
  vendorCode: string;
  brand?: string;
  title?: string;
  subjectName?: string;
  photos?: { big?: string; c246x328?: string; tm?: string }[];
  sizes?: { chrtID: number; techSize?: string; skus?: string[] }[];
  updatedAt: string;
}

export interface WbCardsCursor {
  updatedAt?: string | null;
  nmID?: number;
}

export interface WbCardsPage {
  cards: WbCard[];
  cursor: { updatedAt: string | null; nmID: number; total: number };
}

export interface WbStockItem {
  nmId: number;
  chrtId: number;
  warehouseId: number;
  warehouseName: string;
  regionName: string;
  quantity: number;
  inWayToClient: number;
  inWayFromClient: number;
}

export type WbOrderStatus = 'created' | 'buyout' | 'cancel' | 'return' | 'returnDefective';

export interface WbFeedOrder {
  nmId: number;
  chrtId: number;
  srid: string;
  createdAt: string;
  updatedAt: string;
  status: WbOrderStatus;
  cancelType?: string;
  warehouseName: string;
  warehouseRegion: string;
  isMp: boolean;
  destinationCity: string;
  destinationDistrict: string;
  sellerPrice: number;
  isB2b: boolean;
}

export interface WbOrderFeedRequest {
  start: string;
  end?: string;
  snapshotTime?: string;
  offset: number;
  limit: number;
}

export interface WbOrderFeedPage {
  snapshotTime: string;
  currency: string;
  orders: WbFeedOrder[];
}

export interface WbFeedback {
  id: string;
  text: string;
  pros: string;
  cons: string;
  productValuation: number;
  createdDate: string;
  answer: { text: string } | null;
  productDetails: { nmId: number; productName: string; supplierArticle?: string | null };
  userName: string;
}

export interface WbFeedbacksRequest {
  isAnswered: boolean;
  take: number;
  skip: number;
  order?: 'dateAsc' | 'dateDesc';
  dateFrom?: number;
}

export interface WbFeedbacksPage {
  countUnanswered: number;
  feedbacks: WbFeedback[];
}
