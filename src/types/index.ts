import type { SubscriptionTier } from '../lib/subscriptionTier';

// ─── User & Profile ───────────────────────────────────────────────────────────

export type TrustTier = 'Member' | 'Connector' | 'Trusted' | 'Founding';

export type UserStatus = 'active' | 'inactive' | 'suspended';

export interface UserProfile {
  id: string;
  /** Only present on your own profile (get_my_profile); private to others. */
  email?: string;
  full_name: string;
  avatar_url: string | null;
  headline: string | null;
  location: string | null;
  bio: string | null;
  skill_tags: string[];
  /** 0–100. Always on your own profile; for others, look it up with useTrustScores(). */
  trust_score?: number;
  trust_tier: TrustTier;
  konnect_points: number;
  completion_rate: number; // 0–1
  response_time_median_hours: number;
  total_completions: number;
  status: UserStatus;
  is_premium: boolean;
  invite_code?: string | null;
  invited_by_id?: string | null;
  contacts_onboarded?: boolean;
  joined_at: string;
  last_active_at: string;
  /** Own profile only (get_my_profile). Set by the RevenueCat sync. */
  subscription_tier?: SubscriptionTier;
  /** When the paid plan lapses unless renewed; null = no expiry. Own profile only. */
  premium_expires_at?: string | null;
  /** Own profile only. Push preferences; see src/lib/notificationPrefs.ts. */
  notification_prefs?: Record<string, boolean>;
  // Settings → Privacy & Trust (see src/lib/privacySettings.ts)
  trust_score_visibility?: TrustScoreVisibility;
  shout_permission?: ShoutPermission;
  review_visibility?: ReviewVisibility;
  contact_discovery?: boolean;
}

export type TrustScoreVisibility = 'everyone' | 'network' | 'circle' | 'only_me';
export type ShoutPermission = 'anyone' | 'network' | 'circle' | 'nobody';
export type ReviewVisibility = 'everyone' | 'circle' | 'score_only' | 'only_me';

// ─── Subscription ────────────────────────────────────────────────────────────

export type { SubscriptionTier };

export interface AuthUser {
  id: string;
  email: string;
  created_at: string;
}

// ─── Circle of Trust ─────────────────────────────────────────────────────────

export type ConnectionStatus = 'pending' | 'accepted' | 'declined';

export interface Connection {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: ConnectionStatus;
  vouched_at: string | null;
  created_at: string;
  profile?: UserProfile; // joined
}

// ─── Shout-Out (Core Feature) ─────────────────────────────────────────────────

export type ShoutUrgency = 'routine' | 'urgent' | 'asap';
export type ShoutComplexity = 'simple_task' | 'project' | 'ongoing';
export type ShoutFormat = 'in_person' | 'remote' | 'async';
export type ShoutStatus =
  | 'draft'
  | 'parsing'
  | 'matching'
  | 'active'
  | 'accepted'
  | 'completed'
  | 'cancelled';

export interface ShoutOut {
  id: string;
  author_id: string;
  raw_text: string | null;
  voice_url: string | null;
  draft_text: string;
  skill_tags: string[];
  urgency: ShoutUrgency;
  complexity: ShoutComplexity;
  format: ShoutFormat;
  ai_confidence: number; // 0–1
  status: ShoutStatus;
  matched_user_ids: string[]; // top 2–3
  accepted_by_id: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  author?: UserProfile; // joined
  second_degree_match?: SecondDegreeMatch;
  approval?: ConnectionApproval;
  feedback_channel?: FeedbackChannel;
  chat?: Chat;
  match_degree?: MatchDegree;
  trust_path?: TrustPathHop[];
  /** Sent to one person via "Ask <name>"; hidden from the rest of the circle. */
  is_direct?: boolean;
}

export interface ShoutParseResult {
  skill_tags: string[];
  urgency: ShoutUrgency;
  complexity: ShoutComplexity;
  format: ShoutFormat;
  draft_text: string;
  confidence: number;
  matches?: DegreeExpansionResult[];
}

// ─── Reviews ─────────────────────────────────────────────────────────────────

export interface Review {
  id: string;
  shout_id: string;
  reviewer_id: string;
  reviewee_id: string;
  rating: 1 | 2 | 3 | 4 | 5;
  body: string | null;
  is_verified: boolean;
  ai_quality_score: number | null; // 0–1
  created_at: string;
  reviewer?: UserProfile; // joined
}

// ─── Konnect Points ───────────────────────────────────────────────────────────

export type PointsEventType =
  | 'completion'
  | 'strong_review'
  | 'referral_completion'
  | 'fast_response'
  | 'streak_bonus'
  | 'spend_priority_match'
  | 'spend_second_degree'
  | 'feedback_completion'
  | 'feedback_bonus'
  | 'chat_completion';

export interface PointsLedgerEntry {
  id: string;
  user_id: string;
  event_type: PointsEventType;
  delta: number; // positive = earn, negative = spend
  balance_after: number;
  reference_id: string | null; // shout_id or referral_id
  description: string;
  created_at: string;
}

// ─── Notifications ────────────────────────────────────────────────────────────

export type NotificationType =
  | 'shout_match'
  | 'shout_accepted'
  | 'shout_completed'
  | 'review_received'
  | 'connection_request'
  | 'connection_accepted'
  | 'points_earned'
  | 'trust_tier_upgrade';

export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  reference_id: string | null;
  is_read: boolean;
  created_at: string;
}

// ─── AI Matching ──────────────────────────────────────────────────────────────

/**
 * Degree of separation between the shout author and a matched contact.
 * 1 = direct connection, 2 = friend-of-friend, up to 6 = extended network.
 */
export type MatchDegree = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * A single hop in a trust path between the shout author and a matched contact.
 * The first hop is always the author's direct (1st-degree) bridge contact.
 */
export interface TrustPathHop {
  user_id: string;
  full_name: string;
  trust_tier: TrustTier;
  /** Never stored; null unless the viewer may see it (see useTrustScores). */
  trust_score?: number | null;
  avatar_url: string | null;
  degree: MatchDegree;
  // When true, this hop is a synthetic bridge through one or more shared
  // hashed contacts (a "ghost" that never signed up). The UI should render
  // `shared_contact_count` instead of the placeholder name/tier.
  is_ghost_bridge?: boolean;
  shared_contact_count?: number;
}

export interface DegreeExpansionResult {
  matched_user_id: string;
  degree: MatchDegree;
  trust_path: TrustPathHop[];
  final_score: number;
  skill_overlap: string[];
}

export interface MatchScore {
  user_id: string;
  cosine_similarity: number;
  trust_weight: number;
  final_score: number;
  skill_overlap: string[];
  degree: MatchDegree;
  trust_path: TrustPathHop[];
}

export interface SecondDegreeMatch {
  recommended_user: UserProfile;
  bridge_contact: UserProfile | null; // null when the bridge is a ghost (unregistered shared contact)
  final_score: number;
  degree: number; // 2–6
  is_second_degree: true;
  // If set, the bridge is one or more unregistered contacts you both have in
  // your address books. The UI renders "N shared contacts" instead of a member.
  ghost_bridge_count?: number;
}

// ─── API Response Wrappers ────────────────────────────────────────────────────

export interface ApiSuccess<T> {
  data: T;
  error: null;
}

export interface ApiError {
  data: null;
  error: {
    message: string;
    code?: string;
    status?: number;
  };
}

export type ApiResult<T> = ApiSuccess<T> | ApiError;

// ─── Navigation ───────────────────────────────────────────────────────────────

export type RootStackParamList = {
  '(auth)/login': undefined;
  '(auth)/welcome': undefined;
  '(auth)/sign-up': { mode?: 'signin' };
  'accept-invite': { t?: string };
  '(onboarding)/circle-intro': undefined;
  '(onboarding)/pick-people': { source?: 'contacts' | 'manual' };
  '(onboarding)/send-invites': undefined;
  '(auth)/forgot-password': undefined;
  '(app)/index': undefined;
  '(app)/profile': { userId?: string };
  '(app)/settings': undefined;
  '(app)/shout/create': undefined;
  '(app)/shout/[id]': { id: string };
  '(app)/connections': undefined;
  '(app)/points': undefined;
  '(app)/shout-detail': { shoutId: string };
  '+not-found': undefined;
};

// ─── Chat System ─────────────────────────────────────────────────────────────

export type ChatReportReason =
  | 'spam'
  | 'harassment'
  | 'explicit_content'
  | 'illegal_services'
  | 'solicitation'
  | 'other';

export type ChatMessageType = 'text' | 'system';

export interface ChatMessage {
  id: string;
  chat_id: string;
  sender_id: string;
  body: string;
  is_read: boolean;
  is_system_message: boolean;
  is_flagged: boolean;
  message_type: ChatMessageType;
  created_at: string;
  sender?: UserProfile;
}

export interface Chat {
  id: string;
  shout_id: string;
  participant_ids: string[];
  is_active: boolean;
  is_locked: boolean;
  locked_reason: string | null;
  job_marked_complete: boolean;
  points_awarded: boolean;
  created_at: string;
  last_message_at: string | null;
  messages?: ChatMessage[];
  participants?: UserProfile[];
  shout?: ShoutOut;
}

export interface ChatReport {
  id: string;
  chat_id: string;
  message_id: string | null;
  reporter_id: string;
  reported_user_id: string;
  reason: ChatReportReason;
  description: string | null;
  created_at: string;
}

export interface ModerationResult {
  passed: boolean;
  risk_score: number;
  category: string | null;
  reason: string | null;
  suggestion?: string | null;
}

// ─── Connection Approval ─────────────────────────────────────────────────────

export interface ConnectionApproval {
  id: string;
  shout_id: string;
  requester_id: string;
  matched_user_id: string;
  requester_approved: boolean;
  matched_user_approved: boolean;
  both_approved: boolean;
  approved_at: string | null;
  contact_card_exchanged: boolean;
  created_at: string;
}

export interface ContactCard {
  user_id: string;
  full_name: string;
  email: string;
  phone?: string;
  headline: string;
  avatar_url: string | null;
  trust_tier: TrustTier;
  /** null when the owner's privacy setting hides it from you */
  trust_score: number | null;
  linkedin_url?: string;
  website_url?: string;
}

// ─── Feedback Channel ─────────────────────────────────────────────────────────

export interface FeedbackMessage {
  id: string;
  shout_id: string;
  sender_id: string | null;
  body: string;
  created_at: string;
  is_system_message: boolean;
}

export interface FeedbackChannel {
  id: string;
  shout_id: string;
  participant_ids: string[];
  is_active: boolean;
  points_awarded: boolean;
  created_at: string;
  messages: FeedbackMessage[];
}
