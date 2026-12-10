export interface ClickEventRecord {
  accountId: string;
  clickId: string;
  offerId: string;
  publisherId: string;
  subPublisherId?: string | null;
  networkId: string;
  domainId: string;
  at: string;
  ip: string;
  country: string;
  state: string;
  device: 'pc' | 'android' | 'ios' | 'tablet';
  os: string;
  browser: string;
  referrer: string;
  sub1?: string;
  sub2?: string;
  sub3?: string;
  sub4?: string;
  sub5?: string;
  fraudScore: number;
  fraudReasons: string[];
  status: 'valid' | 'blocked' | 'converted';
  destinationHost: string;
}

export interface StatsQueryParams {
  accountId: string;
  groupBy: string[];
  metrics: string[];
  from: string;
  to: string;
  tz: string;
  filters?: Record<string, string | string[]>;
  compare?: boolean;
}

export interface StatsService {
  query(params: StatsQueryParams): Promise<{
    rows: Array<Record<string, unknown>>;
    totals: Record<string, number>;
  }>;
}

export interface EventStore {
  insertClicks(events: ClickEventRecord[]): Promise<void>;
}
