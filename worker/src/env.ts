export interface CloudflareSendEmailBinding {
  send(message: {
    from: string;
    to: string | string[];
    subject: string;
    text?: string;
    html?: string;
  }): Promise<void>;
}

export interface Env {
  DB: D1Database;
  EMAIL?: CloudflareSendEmailBinding;
  ALLOWED_ORIGINS?: string;
  ADMIN_TOKEN?: string;
  AUTO_CREATE_PROJECTS?: string;
  DASHBOARD_URL?: string;
  GITHUB_TOKEN?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_DISPATCH_REPO?: string;
  DEFAULT_WEBHOOK_URL?: string;
  EMAIL_FROM?: string;
  EMAIL_TO?: string;
  RESEND_API_KEY?: string;
  REPORT_TIMEZONE?: string;
}
