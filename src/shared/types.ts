export type UserRole = 'admin' | 'technician' | 'customer';

export type TicketStatus =
  | 'new'
  | 'in_progress'
  | 'answered'
  | 'waiting_customer'
  | 'resolved'
  | 'closed';

export type TicketPriority = 'P1' | 'P2' | 'P3' | 'P4';

export type TicketCategory =
  | 'cisco_routing_switching'
  | 'mikrotik'
  | 'fiber_dedicated_internet'
  | 'vpn_tunnel'
  | 'firewall_security'
  | 'server_virtualization'
  | 'passive_cabling'
  | 'voip';

export type SlaTier = 'gold' | 'silver' | 'bronze' | 'custom';

export type ShiftStatus = 'on_duty' | 'standby' | 'off_duty';

export type KbViewMode = 'mosaic' | 'list' | 'detailed' | 'grouped';

export type ReminderChannel = 'sms' | 'bale' | 'both';

export interface Organization {
  id: string;
  name: string;
  code: string;
  slaTier: SlaTier;
  slaResponseMinutes: number;
  slaResolveHours: number;
  phone: string;
  contactPerson: string;
  address: string;
  active: boolean;
  externalWpId?: string | null;
  createdAt: string;
  ticketCount?: number;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: UserRole;
  organizationId: string | null;
  organizationName?: string;
  slaTier?: SlaTier;
  specialty: string;
  shiftStatus: ShiftStatus;
  baleChatId: string;
  telegramChatId: string;
  smsAlertsEnabled: boolean;
  avatarUrl: string;
  active: boolean;
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  externalWpId?: string | null;
  createdAt: string;
}

export interface Attachment {
  id: string;
  entityType: 'ticket' | 'message' | 'kb' | 'chat';
  entityId: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  uploadedBy: string | null;
  createdAt: string;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  senderId: string | null;
  senderName: string;
  senderRole: UserRole | 'system';
  body: string;
  isInternal: boolean;
  isTechnicalNote: boolean;
  rootCause: string;
  cliCommands: string;
  attachments: Attachment[];
  createdAt: string;
}

export interface Ticket {
  id: string;
  code: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  organizationId: string | null;
  organizationName: string;
  customerId: string | null;
  customerName: string;
  customerMobile: string;
  customerEmail: string;
  assignedTechId: string | null;
  assignedTechName: string;
  createdById: string | null;
  createdByName: string;
  createdOnBehalf: boolean;
  deviceName: string;
  deviceIp: string;
  deviceLocation: string;
  rootCauseSummary: string;
  cliSolution: string;
  slaDueAt: string | null;
  firstResponseAt: string | null;
  lastStaffReplyAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  overdueAlertCount: number;
  lastOverdueAlertAt: string | null;
  source: 'portal' | 'tech_behalf' | 'live_chat' | 'wp_import';
  externalWpId?: string | null;
  attachments: Attachment[];
  messages?: TicketMessage[];
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  organizationId: string | null;
  organizationName: string;
  category: TicketCategory | 'general';
  problemSummary: string;
  resolutionSteps: string;
  relatedDevices: string;
  cliCommands: string;
  tags: string[];
  sourceTicketId: string | null;
  sourceTicketCode: string;
  authorId: string | null;
  authorName: string;
  attachments: Attachment[];
  externalWpId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TechTask {
  id: string;
  title: string;
  description: string;
  priority: TicketPriority;
  status: 'pending' | 'in_progress' | 'done';
  assignedTechId: string | null;
  assignedTechName: string;
  organizationId: string | null;
  organizationName: string;
  ticketId: string | null;
  ticketCode: string;
  dueAt: string | null;
  reminderEnabled: boolean;
  reminderIntervalHours: number;
  reminderChannel: ReminderChannel;
  lastRemindedAt: string | null;
  externalWpId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSession {
  id: string;
  visitorName: string;
  visitorMobile: string;
  organizationName: string;
  customerId: string | null;
  assignedTechId: string | null;
  assignedTechName: string;
  status: 'open' | 'active' | 'converted' | 'closed';
  convertedTicketId: string | null;
  convertedTicketCode: string;
  unreadForStaff: number;
  lastMessageText: string;
  lastMessageAt: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  senderType: 'customer' | 'staff' | 'system' | 'auto';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface NotificationSettings {
  melipayamakEnabled: boolean;
  melipayamakUsername: string;
  melipayamakPasswordSet: boolean;
  melipayamakFrom: string;
  melipayamakUsePattern: boolean;
  melipayamakBodyIdTicket: string;
  melipayamakBodyIdReply: string;
  melipayamakBodyIdAlert: string;
  melipayamakBodyIdTask: string;
  melipayamakBodyIdOtp: string;
  melipayamakSmsTemplateBehalf: string;
  baleEnabled: boolean;
  baleBotTokenSet: boolean;
  baleAdminChatId: string;
  telegramEnabled: boolean;
  telegramBotTokenSet: boolean;
  telegramAdminChatId: string;
  emailEnabled: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassSet: boolean;
  smtpFrom: string;
  overdueFirstAlertMinutes: number;
  overdueRepeatHours: number;
  autoCloseAnsweredHours: number;
  liveChatTitle: string;
  liveChatWelcome: string;
  liveChatAutoReply: string;
  liveChatOfflineMode: boolean;
  liveChatOfflineMessage: string;
}

export interface NotificationLog {
  id: string;
  channel: 'sms' | 'bale' | 'telegram' | 'email' | 'system';
  eventType: string;
  recipient: string;
  payloadSummary: string;
  status: 'sent' | 'failed' | 'skipped' | 'simulated';
  providerResponse: string;
  createdAt: string;
}

export interface BrandingSettings {
  siteName: string;
  subtitle: string;
  logoUrl: string;
  emergencyPhone: string;
  supportHours: string;
  footerNote: string;
}

export interface DomainSettings {
  domain: string;
  sslEmail: string;
  sslEnabled: boolean;
  httpPort: number;
  httpsPort: number;
  lastUpdatedAt?: string;
}

export interface AuthBootstrapStatus {
  needsSetup: boolean;
  hasEnvPasscode: boolean;
  branding: BrandingSettings;
  liveChatPublic: {
    title: string;
    welcome: string;
    offlineMode: boolean;
    offlineMessage: string;
  };
  stats: {
    organizations: number;
    tickets: number;
  };
}

export interface SlaReportData {
  summary: {
    totalTickets: number;
    openTickets: number;
    resolvedTickets: number;
    closedTickets: number;
    slaMetCount: number;
    slaBreachedCount: number;
    slaCompliancePercent: number;
    avgFirstResponseMinutes: number;
    avgResolveHours: number;
    overdueOpenCount: number;
  };
  byStatus: { status: TicketStatus; label: string; count: number }[];
  byPriority: { priority: TicketPriority; label: string; count: number }[];
  byCategory: { category: TicketCategory; label: string; count: number }[];
  byOrganization: { organizationName: string; total: number; resolved: number; breached: number }[];
  dailyTrend: { date: string; created: number; resolved: number }[];
  tickets: Ticket[];
}

export interface MigrationSchemaInfo {
  customCpts: Record<string, number>;
  customTaxonomies: Record<string, number>;
  customTables: Record<string, number>;
  matched?: Record<string, string[]>;
}

export interface MigrationPreview {
  exporterVersion?: string;
  schemaInfo?: MigrationSchemaInfo;
  organizations: { total: number; newCount: number; duplicateCount: number };
  autoDetectedOrganizations?: number;
  users: { total: number; newCount: number; duplicateCount: number };
  tickets: { total: number; newCount: number; duplicateCount: number };
  replies: { total: number; newCount: number; duplicateCount: number };
  kbDocs: { total: number; newCount: number; duplicateCount: number };
  tasks: { total: number; newCount: number; duplicateCount: number };
  settingsPresent: boolean;
}

export interface MigrationResult {
  importedOrganizations: number;
  skippedOrganizations: number;
  importedUsers: number;
  skippedUsers: number;
  importedTickets: number;
  skippedTickets: number;
  importedReplies: number;
  skippedReplies: number;
  importedKbDocs: number;
  skippedKbDocs: number;
  importedTasks: number;
  skippedTasks: number;
  settingsUpdated: boolean;
  errors: string[];
}
