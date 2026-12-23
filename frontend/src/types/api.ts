/**
 * API Data Models and Type Definitions
 * Auto-aligned with docs/openapi.yaml
 */

// ============================================================================
// Common & Pagination
// ============================================================================

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PageEnvelope<T> {
  data: T[];
  pagination: PaginationMeta;
}

export type PageResult<T> = PageEnvelope<T>;

export interface ErrorDetail {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ErrorResponse {
  error: ErrorDetail;
}

// ============================================================================
// Auth & User Models
// ============================================================================

export type UserRole = 'TEACHER' | 'STUDENT' | 'ASSISTANT';

export interface StudentProfileInfo {
  id: string;
  studentNumber?: string;
}

export interface UserInfo {
  id: string;
  role: UserRole;
  name: string;
  email?: string;
  username?: string;
  studentProfile?: StudentProfileInfo;
}

export interface AuthTokens {
  accessToken: string;
  expiresAt?: string;
  expiresIn?: number;
  user?: UserInfo;
}

export interface RegisterTeacherRequest {
  email: string;
  password: string;
  name: string;
}

export interface RegisterStudentRequest {
  inviteCode: string;
  password: string;
  name: string;
  username?: string;
  email?: string;
}

export interface LoginRequest {
  email?: string;
  username?: string;
  password: string;
}

// ============================================================================
// Class Models
// ============================================================================

export type ClassStatus = 'ACTIVE' | 'ARCHIVED';

export interface ClassSummary {
  id: string;
  name: string;
  description?: string;
  status: ClassStatus;
  studentCount: number;
  inviteCode?: string;
  inviteExpiresAt?: string | null;
  createdAt: string;
}

export interface ClassDetail extends ClassSummary {
  assignmentCount?: number;
  teacherName?: string;
}

export interface CreateClassRequest {
  name: string;
  description?: string;
  generateInviteCode?: boolean;
}

export interface UpdateClassRequest {
  name?: string;
  description?: string;
  inviteCodeEnabled?: boolean;
  inviteExpiresAt?: string | null;
}

export interface JoinClassRequest {
  inviteCode: string;
}

export interface ListClassesQuery {
  page?: number;
  limit?: number;
  status?: ClassStatus;
  sortBy?: 'createdAt' | 'name';
  order?: 'asc' | 'desc';
}

// ============================================================================
// Student Models
// ============================================================================

export type StudentEnrollmentStatus = 'ACTIVE' | 'REMOVED';

export interface StudentInClass {
  studentId: string;
  userId: string;
  name: string;
  studentNumber?: string;
  username?: string;
  email?: string;
  enrollmentStatus: StudentEnrollmentStatus;
  enrolledAt: string;
}

export interface StudentSubmissionStats {
  total: number;
  graded: number;
  pending: number;
}

export interface StudentDetail extends StudentInClass {
  specialNeeds?: string;
  notes?: string;
  submissionStats?: StudentSubmissionStats;
}

export interface AddStudentItem {
  name: string;
  studentNumber?: string;
  username?: string;
  initialPassword?: string;
}

export interface AddStudentsRequest {
  students: AddStudentItem[];
}

export interface CreatedStudentResult {
  studentId: string;
  name: string;
  username: string;
  initialPassword: string;
}

export interface FailedStudentResult {
  name: string;
  reason: string;
}

export interface AddStudentsResult {
  created: CreatedStudentResult[];
  failed: FailedStudentResult[];
}

export interface UpdateStudentRequest {
  studentNumber?: string;
  specialNeeds?: string;
  notes?: string;
}

export interface ListClassStudentsQuery {
  page?: number;
  limit?: number;
  status?: StudentEnrollmentStatus;
  search?: string;
}

// ============================================================================
// Assignment Models
// ============================================================================

export type AssignmentType =
  | 'ESSAY'
  | 'GENERAL'
  | 'MULTIPLE_CHOICE'
  | 'SEMANTIC'
  | 'PRAGMATIC'
  | 'READING'
  | 'LISTENING'
  | 'EXAM';

/** 題目；answer（選擇題代號或參考答案）只有教師端拿得到。 */
export interface AssignmentQuestion {
  id: string;
  prompt: string;
  /** 題組文章或大題說明，顯示在這一題之前。 */
  passage?: string;
  options?: string[];
  answer?: string;
  points?: number;
  /** 作文題：大作答框、字數統計，作答上限 10000 字元；不會有 options。 */
  essay?: boolean;
}
export type AssignmentStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

export interface AssignmentSummary {
  id: string;
  classId: string;
  title: string;
  type: AssignmentType;
  status: AssignmentStatus;
  dueAt?: string | null;
  submissionCount?: number;
  pendingGradingCount?: number;
  description?: string | null;
  questions?: AssignmentQuestion[] | null;
  attachments?: AttachmentInfo[];
  opensAt?: string | null;
  durationMinutes?: number | null;
  /** 以下三欄只有教師端拿得到。 */
  shuffleQuestions?: boolean;
  extraMinutes?: Record<string, number>;
  groups?: AssignmentGroup[];
  createdAt: string;
}

export interface AssignmentGroup {
  name: string;
  studentIds: string[];
}

export interface AssignmentDetail extends AssignmentSummary {
  publishedAt?: string | null;
  /** 學生端：自己的組別與組員姓名。 */
  group?: { name: string; members: string[] } | null;
}

export interface CreateAssignmentRequest {
  title: string;
  description?: string;
  type: AssignmentType;
  questions?: AssignmentQuestion[];
  dueAt?: string | null;
  opensAt?: string | null;
  durationMinutes?: number | null;
  shuffleQuestions?: boolean;
  publishNow?: boolean;
}

export interface UpdateAssignmentRequest {
  title?: string;
  description?: string;
  questions?: AssignmentQuestion[];
  dueAt?: string | null;
  opensAt?: string | null;
  durationMinutes?: number | null;
  shuffleQuestions?: boolean;
  extraMinutes?: Record<string, number>;
  status?: AssignmentStatus;
}

export interface ListAssignmentsQuery {
  page?: number;
  limit?: number;
  status?: AssignmentStatus;
  type?: AssignmentType;
}

// ============================================================================
// Submission Models
// ============================================================================

/** IN_PROGRESS 只有考試會出現：已開始作答、還沒交卷。 */
export type SubmissionStatus = 'PENDING' | 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | 'RETURNED';

export interface SubmissionRow {
  submissionId?: string | null;
  studentId: string;
  studentNumber?: string;
  name: string;
  status: SubmissionStatus;
  submittedAt?: string | null;
  grade?: number | null;
  hasAnalysis?: boolean;
  groupName?: string | null;
  /** 考試中離開畫面的次數。 */
  leaveCount?: number;
}

export interface SubmissionDetail {
  id: string;
  assignmentId: string;
  studentId: string;
  content?: string | null;
  answers?: Record<string, string> | null;
  status: SubmissionStatus;
  submittedAt: string;
  gradedAt?: string | null;
  grade?: number | null;
  feedback?: string | null;
  attachments?: AttachmentInfo[];
  latestAnalysis?: AnalysisResultSummary | null;
  /** 考試作答中的剩餘秒數；null 為不限時。 */
  remainingSeconds?: number | null;
  /** 考試：選擇題自動計分小計與離開畫面次數（僅教師端）。 */
  objectiveScore?: { earned: number; total: number };
  leaveCount?: number;
}

export interface MySubmission extends SubmissionDetail {
  assignmentTitle: string;
  className: string;
  questions?: AssignmentQuestion[] | null;
}

export interface SubmitAssignmentRequest {
  content?: string;
  answers?: Record<string, string>;
  newAttachmentIds?: string[];
  /** 小組作業：畫面上那一版的 submittedAt，避免蓋掉組員剛交的內容。 */
  basedOn?: string | null;
  /** 考試：存檔但不交卷。 */
  draft?: boolean;
  leaves?: number;
}

export interface GradeSubmissionRequest {
  grade?: number;
  feedback?: string;
  returnToStudent?: boolean;
}

export interface ListSubmissionsQuery {
  page?: number;
  limit?: number;
  status?: SubmissionStatus;
}

// ============================================================================
// Analysis Models
// ============================================================================

export type AnalysisStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type AnalysisErrorType = 'spelling' | 'grammar' | 'semantic';

export interface AnalysisErrorItem {
  type: AnalysisErrorType;
  original: string;
  suggestion: string;
  explanation?: string;
  offset?: number;
  length?: number;
}

export interface AnalysisSummaryMetrics {
  spellingCount: number;
  grammarCount: number;
  semanticCount: number;
  wordCount: number;
}

/** 依題型 AI 建議（僅供教師參考，不會寫入成績）。 */
export interface QuestionAssistItem {
  questionId: string;
  studentAnswer: string;
  maxPoints: number;
  verdict: 'correct' | 'partial' | 'incorrect' | 'unanswered' | null;
  suggestedPoints: number | null;
  rationale: string;
  teachingTip: string;
}

export interface QuestionAssistSummary {
  questionCount: number;
  answeredCount: number;
  suggestedTotal: number;
  maxTotal: number;
  aiUsed: boolean;
  note: string | null;
}

export interface AnalysisResultBody {
  errors: AnalysisErrorItem[];
  summary: AnalysisSummaryMetrics;
  items?: QuestionAssistItem[];
  assistSummary?: QuestionAssistSummary;
  /** 拼字與文法檢查失敗的說明。 */
  writingNote?: string | null;
}

export interface AnalysisResultSummary {
  id: string;
  submissionId: string;
  status: AnalysisStatus;
  language?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

export interface AnalysisResultDetail extends AnalysisResultSummary {
  result?: AnalysisResultBody | null;
  annotatedPdfAttachmentId?: string | null;
}

export interface TriggerAnalysisRequest {
  language?: string;
  /** longAnswers：題目型作業長篇回答的拼字與文法。 */
  inputSource?: 'content' | 'latestFile' | 'longAnswers';
}

export type TriggerAnalysisResponse = AnalysisResultSummary;

export type ImportAnalysisSource = 'chatgpt_web' | 'claude_web' | 'gemini_web' | 'browser_local' | 'manual';

export interface ImportAnalysisErrorInput {
  type: string;
  original: string;
  suggestion: string;
  explanation?: string;
}

export interface ImportAnalysisRequest {
  source?: ImportAnalysisSource;
  rawOutput?: string;
  errors?: ImportAnalysisErrorInput[];
}

// ============================================================================
// File & Attachment Models
// ============================================================================

export interface AttachmentInfo {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt?: string;
}

export interface UploadTicket {
  attachmentId: string;
  uploadUrl: string;
  expiresAt: string;
}

export interface UploadRequest {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  assignmentId?: string;
  submissionId?: string;
  materialId?: string;
}

export interface DownloadUrlResponse {
  downloadUrl: string;
  expiresAt: string;
}

// ============================================================================
// Gradebook & Grade Category Models
// ============================================================================

export interface GradeCategory {
  id: string;
  classId: string;
  name: string;
  weight: number;
}

export interface CreateGradeCategoryRequest {
  name: string;
  weight: number;
}

export interface UpdateGradeCategoryRequest {
  name?: string;
  weight?: number;
}

export interface GradeEntry {
  id: string;
  categoryId: string;
  studentId: string;
  score: number;
  note?: string;
  recordedAt?: string;
}

export interface BatchGradeEntryItem {
  studentId: string;
  score: number;
  note?: string;
}

export interface BatchGradeEntriesRequest {
  entries: BatchGradeEntryItem[];
}

export interface GradeCategoryScore {
  categoryId: string;
  name: string;
  weight: number;
  entryCount: number;
  average: number;
  weightedScore: number;
}

export interface GradebookRow {
  studentId: string;
  studentNumber?: string;
  name: string;
  categories: GradeCategoryScore[];
  weightedTotal: number;
}

export interface Gradebook {
  classId: string;
  calculatedAt: string;
  rows: GradebookRow[];
}

export interface StudentGradeSummary {
  classId: string;
  className: string;
  categories: GradeCategoryScore[];
  weightedTotal: number;
}

// ============================================================================
// Analytics Models
// ============================================================================

export interface EssayErrorTrendPoint {
  analysisId: string;
  assignmentId?: string | null;
  assignmentTitle?: string | null;
  date: string;
  spellingCount: number;
  grammarCount: number;
  semanticCount: number;
}

export interface ScoreTrendPoint {
  assignmentId: string;
  assignmentTitle: string;
  grade: number;
  gradedAt: string;
}

export interface ProgressReportSummary {
  totalAnalyses?: number;
  totalGraded?: number;
  errorRateChange?: number;
}

export interface ProgressReport {
  studentId: string;
  essayErrorTrends: EssayErrorTrendPoint[];
  scoreTrends: ScoreTrendPoint[];
  summary?: ProgressReportSummary;
}

export interface DescriptiveStat {
  mean: number;
  standardDeviation: number;
  min: number;
  max: number;
}

export interface PrePostAnalysis {
  preAssignmentId: string;
  postAssignmentId: string;
  pairedCount: number;
  excludedCount: number;
  pre: DescriptiveStat;
  post: DescriptiveStat;
  diff: DescriptiveStat;
  tStatistic: number;
  degreesOfFreedom: number;
  pValue: number;
  cohenD: number;
  significant: boolean;
  interpretation?: string;
}

// ============================================================================
// Announcement Models
// ============================================================================

export interface Material {
  id: string;
  classId: string;
  title: string;
  description: string | null;
  linkUrl: string | null;
  createdAt: string;
  attachments: AttachmentInfo[];
}

export interface SaveMaterialRequest {
  title: string;
  description?: string;
  linkUrl?: string;
}

export interface Announcement {
  id: string;
  classId: string;
  title: string;
  body: string;
  publishedAt: string;
  authorName: string;
}

export interface CreateAnnouncementRequest {
  title: string;
  body: string;
}

// ============================================================================
// Notification Models
// ============================================================================

export type NotificationType =
  | 'ANNOUNCEMENT_NEW'
  | 'ASSIGNMENT_PUBLISHED'
  | 'ASSIGNMENT_DUE_SOON'
  | 'ASSIGNMENT_CLOSED'
  | 'GRADE_PUBLISHED'
  | 'SUBMISSION_RETURNED';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  payload?: Record<string, unknown> | null;
  read: boolean;
  readAt?: string | null;
  createdAt: string;
}

// ============================================================================
// Discovery & Server Management Models
// ============================================================================

export interface DiscoveryInfo {
  serverName: string;
  teacherName?: string;
  school?: string;
  apiVersion: string;
  softwareVersion?: string;
  description?: string;
  features?: string[];
  /** 還沒有老師註冊的新站。 */
  needsSetup?: boolean;
  teacherSignupOpen?: boolean;
}

export interface UpdateInfo {
  version: string;
  /** button 可以直接更新；render 還沒設定部署網址；launcher 用啟動檔更新；source 自己建置的。 */
  method: 'button' | 'render' | 'launcher' | 'source';
  canBackup: boolean;
  renderUrl: string | null;
}

export interface HealthInfo {
  status: string;
  version: string;
}

export interface ServerProfile {
  id: string;
  name: string;
  url: string;
  teacherName?: string;
  school?: string;
  description?: string;
  isActive: boolean;
  createdAt: string;
  lastConnectedAt?: string;
}

// ============================================================================
// AI Provider Settings (BYO AI Subscription)
// ============================================================================

export type AiProviderType =
  | 'chatgpt_oauth'
  | 'web_subscription'
  | 'ollama'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'custom';

export type AiAuthMethod =
  | 'none'
  | 'api_key'
  | 'oauth_openrouter'
  | 'oauth_chatgpt'
  | 'web_subscription';

export interface AiProviderPreset {
  provider: AiProviderType;
  label: string;
  defaultBaseUrl: string;
  defaultModel: string;
  requiresApiKey: boolean;
  supportsOAuth?: boolean;
}

export interface AiProviderConfig {
  provider: AiProviderType;
  displayName?: string | null;
  baseUrl?: string | null;
  model?: string | null;
  authMethod: AiAuthMethod;
  hasApiKey: boolean;
  apiKeyMasked?: string | null;
  isEnabled: boolean;
  lastTestedAt?: string | null;
  lastTestStatus?: 'ok' | 'error' | null;
  presets?: AiProviderPreset[];
}

export interface SaveAiSettingsRequest {
  provider: AiProviderType;
  displayName?: string;
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  model?: string;
  authMethod?: AiAuthMethod;
  isEnabled?: boolean;
}

export interface TestAiConnectionRequest {
  provider?: AiProviderType;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface TestAiConnectionResponse {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  message: string;
}

export interface AiModelListItem {
  id: string;
  name: string;
  isFree: boolean;
  contextLength?: number | null;
}

export interface FetchAiModelsRequest {
  provider?: AiProviderType;
  baseUrl?: string;
  apiKey?: string;
  freeOnly?: boolean;
}

export interface FetchAiModelsResponse {
  provider: AiProviderType;
  freeOnly: boolean;
  models: AiModelListItem[];
}

export interface OpenRouterExchangeRequest {
  code: string;
  codeVerifier: string;
}

export interface ChatGptOAuthStartRequest {
  redirectUri: string;
  codeChallenge: string;
  state: string;
}

export interface ChatGptOAuthStartResponse {
  authorizeUrl: string;
  extAgentHostId: string;
  clientId: string;
}

export interface ChatGptOAuthExchangeRequest {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId?: string;
  extAgentHostId?: string;
  model?: string;
}

// ============================================================================
// Teacher AI Chat
// ============================================================================

export interface AiChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface AiChatMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  fileNames: string[];
  /** 問題重新產生或修改過時，目前是第幾版（從 0 開始）與總共幾版。 */
  version: number;
  versionCount: number;
  createdAt: string;
}

export interface AiChatDetail {
  id: string;
  title: string;
  messages: AiChatMessage[];
  /** 正在寫的回覆到目前為止的文字；沒有在寫是 null。 */
  pendingReply: string | null;
}

export interface SendAiChatMessageRequest {
  chatId?: string;
  /** 重新產生或修改最後一個問題時，帶那則問題的 id。 */
  replaceMessageId?: string;
  /** 不帶就用「AI 服務設定」的模型。 */
  model?: string;
  text: string;
  files?: { name: string; text: string }[];
}

export interface SendAiChatMessageResult {
  userMessage: AiChatMessage;
  /** null：還沒寫出任何字就被停止。 */
  assistantMessage: AiChatMessage | null;
  historyTrimmed: boolean;
}
