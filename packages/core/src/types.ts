export type FeedbackTheme = "light" | "dark" | "auto";
export type ResolvedTheme = "light" | "dark";
export type FeedbackStatus = "open" | "resolved";
export type FeedbackAnchorType = "element" | "text" | "page";
export type FeedbackSentiment = "up" | "down";
export type LauncherPosition = "bottom-right" | "bottom-left" | "none";

export interface FeedbackCategoryOption {
  id: string;
  label: string;
  /** Optional tone hint for badge styling */
  tone?: "accent" | "sage" | "amber" | "neutral";
}

export interface TextQuoteAnchor {
  exact: string;
  prefix?: string;
  suffix?: string;
}

export interface FeedbackAnchor {
  type: FeedbackAnchorType;
  selector?: string;
  regionLabel: string;
  elementSnippet?: string;
  textQuote?: TextQuoteAnchor;
  relX?: number;
  relY?: number;
  docXPercent: number;
  docY: number;
  viewportWidth: number;
  viewportHeight: number;
}

export type FeedbackContextMap = Record<string, string | number | boolean | null | undefined>;

export interface FeedbackReply {
  id: string;
  pinId: string;
  projectId: string;
  author: string;
  body: string;
  isAdmin: boolean;
  createdAt: string;
}

export interface FeedbackPin {
  id: string;
  projectId: string;
  pageUrl: string;
  author: string;
  category: string;
  categoryLabel?: string;
  sentiment?: FeedbackSentiment;
  comment: string;
  status: FeedbackStatus;
  anchor: FeedbackAnchor;
  context?: Record<string, string>;
  theme?: ResolvedTheme;
  upvotes: number;
  githubIssueUrl?: string;
  replies: FeedbackReply[];
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  notifiedAt?: string;
}

export interface HelpfulnessRating {
  id: string;
  projectId: string;
  pageUrl: string;
  regionLabel?: string;
  value: FeedbackSentiment;
  pinId?: string;
  createdAt: string;
}

export interface HelpfulnessSeriesPoint {
  date: string; // YYYY-MM-DD
  up: number;
  down: number;
  total: number;
  scorePercent: number | null;
}

export interface HelpfulnessPageBreakdown {
  projectId: string;
  pageUrl: string;
  up: number;
  down: number;
  total: number;
  scorePercent: number | null;
}

export interface HelpfulnessSummary {
  projectId: string | null;
  days: number;
  totals: {
    up: number;
    down: number;
    total: number;
    scorePercent: number | null;
  };
  series: HelpfulnessSeriesPoint[];
  byPage: HelpfulnessPageBreakdown[];
}

export interface ProjectNotifyConfig {
  emailEnabled?: boolean;
  emailTo?: string;
  webhookUrl?: string;
  githubDispatch?: boolean;
  autoCreateGithubIssue?: boolean;
}

export interface ProjectConfig {
  id: string;
  name: string;
  allowedOrigins: string[];
  categories?: FeedbackCategoryOption[];
  notifyConfig?: ProjectNotifyConfig;
  githubRepo?: string;
  createdAt: string;
}

export interface PublicProjectConfig {
  id: string;
  name: string;
  categories: FeedbackCategoryOption[];
  githubRepo?: string;
}

export interface NotificationLogRecord {
  id: string;
  projectId: string;
  pinId?: string;
  channel: "email" | "webhook" | "github" | "github_dispatch";
  status: "sent" | "failed" | "skipped";
  error?: string;
  createdAt: string;
}

export type PulseEventKind = "visit" | "explorer" | "good_visit" | "retained";

export interface PulseProjectBreakdown {
  projectId: string;
  visits: number;
  explorers: number;
  goodVisits: number;
  retained: number;
  topReferrers: Array<{ name: string; count: number }>;
  topCountries: Array<{ name: string; count: number }>;
}

export interface PulsePageBreakdown {
  projectId: string;
  pageUrl: string;
  visits: number;
  explorers: number;
  goodVisits: number;
  retained: number;
}

export interface PulseSeriesPoint {
  date: string;
  visits: number;
  explorers: number;
  goodVisits: number;
  retained: number;
}

export interface PulseSummary {
  projectId: string | null;
  days: number;
  timezone: string;
  totals: {
    visits: number;
    explorers: number;
    goodVisits: number;
    retained: number;
  };
  yesterday: {
    date: string;
    visits: number;
    explorers: number;
    goodVisits: number;
    retained: number;
    byProject: PulseProjectBreakdown[];
  };
  series: PulseSeriesPoint[];
  byProject: PulseProjectBreakdown[];
  byPage: PulsePageBreakdown[];
}

export interface WidgetConfig {
  projectId: string;
  apiBase: string;
  pageUrl?: string;
  categories?: FeedbackCategoryOption[];
  theme?: FeedbackTheme;
  position?: LauncherPosition;
  enableHelpfulness?: boolean;
  enableTextSelection?: boolean;
  enablePulse?: boolean;
  launcherLabel?: string;
  triggerSelector?: string;
  adminToken?: string;
  getContext?: () => FeedbackContextMap;
}

export interface CreatePinPayload {
  projectId: string;
  pageUrl: string;
  author?: string;
  category: string;
  categoryLabel?: string;
  sentiment?: FeedbackSentiment;
  comment: string;
  anchor: FeedbackAnchor;
  context?: FeedbackContextMap;
  theme?: ResolvedTheme;
}

export interface CreateRatingPayload {
  projectId: string;
  pageUrl: string;
  regionLabel?: string;
  value: FeedbackSentiment;
  pinId?: string;
}
