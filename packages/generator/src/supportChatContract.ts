export type SupportChatCategory = 'operations' | 'policies' | 'help';

export type SupportChatStatus =
  | 'answered'
  | 'fallback'
  | 'unavailable'
  | 'invalid_request'
  | 'rate_limited';

export interface SupportChatCitation {
  id: string;
  chunkId?: string;
  title: string;
  section: string;
  category: SupportChatCategory;
  source: string;
  excerpt: string;
}

export interface SupportChatDocManifestEntry {
  id: string;
  title: string;
  section: string;
  category: SupportChatCategory;
  source: string;
  keywords: string[];
}

export interface SupportChatDoc extends SupportChatDocManifestEntry {
  body: string;
}

export interface SupportChatChunk {
  chunkId: string;
  docId: string;
  title: string;
  section: string;
  category: SupportChatCategory;
  source: string;
  keywords: string[];
  body: string;
}

export interface SupportChatRankedChunk {
  chunk: SupportChatChunk;
  doc: SupportChatDoc;
  score: number;
  bm25Score: number;
  matchedTerms: string[];
}

export interface SupportChatCitationVerification {
  verified: SupportChatCitation[];
  stripped: string[];
  hasValidCitations: boolean;
}

export interface SupportChatFallbackInfo {
  channel: string;
  hours: string;
  message: string;
  ticketEndpoint?: string;
}

export interface SupportChatResult {
  ok: boolean;
  status: SupportChatStatus;
  answer: string;
  citations: SupportChatCitation[];
  fallbackHumanSupport: boolean;
  humanSupport?: SupportChatFallbackInfo;
}

export interface SupportChatConfig {
  apiKey: string;
  baseUrl: string;
  approvedBaseUrls: string[];
  baseUrlApproved: boolean;
  model: string;
  timeoutMs: number;
  maxQuestionChars: number;
  maxContextChars: number;
  maxOutputTokens: number;
  maxAnswerChars: number;
  maxRetrievedDocs: number;
  minScore: number;
  bm25K1: number;
  bm25B: number;
  maxChunkChars: number;
  clientWindowMs: number;
  clientMaxRequests: number;
  globalWindowMs: number;
  globalMaxRequests: number;
  humanContact: string;
  humanHours: string;
}

export const SUPPORT_CHAT_DEFAULTS = {
  baseUrl: 'https://api.deepseek.com',
  approvedBaseUrls: ['https://api.deepseek.com'],
  model: 'deepseek-flash',
  timeoutMs: 10000,
  maxQuestionChars: 500,
  maxContextChars: 3200,
  maxOutputTokens: 300,
  maxAnswerChars: 1200,
  maxRetrievedDocs: 3,
  minScore: 0.8,
  bm25K1: 1.5,
  bm25B: 0.75,
  maxChunkChars: 900,
  clientWindowMs: 60000,
  clientMaxRequests: 10,
  globalWindowMs: 60000,
  globalMaxRequests: 60,
  humanContact: 'Store Support Team',
  humanHours: 'Mon-Fri 09:00-17:00',
} as const;

export const SUPPORT_CHAT_ENV_EXAMPLE = [
  '# Storefront Support Chatbot (server-side only; never expose keys to frontend)',
  'DEEPSEEK_API_KEY=',
  'DEEPSEEK_BASE_URL=https://api.deepseek.com',
  'DEEPSEEK_MODEL=deepseek-flash',
  'SUPPORT_CHAT_ALLOWED_BASE_URLS=https://api.deepseek.com',
  'SUPPORT_CHAT_TIMEOUT_MS=10000',
  'SUPPORT_CHAT_MAX_OUTPUT_TOKENS=300',
  'SUPPORT_CHAT_CLIENT_LIMIT_PER_MIN=10',
  'SUPPORT_CHAT_GLOBAL_LIMIT_PER_MIN=60',
  'SUPPORT_CHAT_HUMAN_CONTACT=support@store.example',
  'SUPPORT_CHAT_HUMAN_HOURS=Mon-Fri 09:00-17:00',
].join('\n') + '\n';
