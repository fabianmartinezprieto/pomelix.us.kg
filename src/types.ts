export interface FeatureFlags {
  search: boolean;
  library: boolean;
  downloads: boolean;
  upload_music: boolean;
  upload_single: boolean;
  upload_multiple: boolean;
  upload_folder: boolean;
}

export interface NotifyPrefs {
  follows: boolean;
  likes: boolean;
  comments: boolean;
  replies: boolean;
  shares: boolean;
  system: boolean;
}

export interface ExternalLink {
  label: string;
  url: string;
}

export interface FollowRelation {
  followingStatus: 'accepted' | 'pending' | null;
  followsViewer: boolean;
  isMutual: boolean;
}

export interface UserProfile {
  id: number;
  firstName: string;
  lastName: string;
  artistName: string;
  username: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  country: string | null;
  showCountry: boolean;
  externalLinks: ExternalLink[];
  role: 'user' | 'creator_admin';
  status: 'active' | 'suspended' | 'blocked';
  isPrivate: boolean;
  whoCanComment: 'everyone' | 'followers' | 'none';
  whoCanFollow: 'everyone' | 'approval';
  isMinor: boolean;
  emailVerified: boolean;
  followersCount: number;
  followingCount: number;
  likesReceivedCount: number;
  totalViewsCount: number;
  songsCount: number;
  relation: FollowRelation;
  createdAt: string;
  email?: string;
  phone?: string;
  age?: number;
  notifyPrefs?: NotifyPrefs;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  featureFlags?: FeatureFlags;
}

export interface Song {
  id: number;
  owner_id: number;
  album_id: number | null;
  title: string;
  artist_display: string;
  album_title: string;
  genre: string;
  release_year: number | null;
  duration_seconds: number;
  file_path: string;
  file_size: number;
  mime_type: string;
  cover_url: string;
  rights_confirmed: number;
  allow_offline: number;
  status: 'published' | 'hidden' | 'blocked' | 'processing';
  moderation_reason: string;
  views_count: number;
  shares_count: number;
  likes_count?: number;
  comments_count?: number;
  liked_by_me?: number | boolean;
  owner_username?: string;
  owner_artist_name?: string;
  owner_avatar_url?: string;
  created_at: string;
  offlineBlobUrl?: string;
}

export interface Album {
  id: number;
  owner_id: number;
  title: string;
  description: string;
  cover_url: string;
  genre: string;
  release_year: number | null;
  tracks_count?: number;
  owner_username?: string;
  owner_artist_name?: string;
  created_at: string;
}

export interface Playlist {
  id: number;
  owner_id: number;
  title: string;
  description: string;
  cover_url: string;
  is_public: number;
  tracks_count?: number;
  owner_username?: string;
  owner_artist_name?: string;
  created_at: string;
}

export interface CommentItem {
  id: number;
  song_id: number;
  user_id: number;
  parent_id: number | null;
  content: string;
  username: string;
  artist_name: string;
  avatar_url: string;
  role: string;
  likes_count: number;
  liked_by_me: number;
  created_at: string;
}

export interface ShareItem {
  id: number;
  sender_id: number;
  recipient_id: number;
  item_type: 'song' | 'album' | 'profile' | 'playlist';
  item_id: number;
  message: string;
  opened_at: string | null;
  created_at: string;
  sender_username?: string;
  sender_artist_name?: string;
  sender_avatar_url?: string;
  recipient_username?: string;
  recipient_artist_name?: string;
  recipient_avatar_url?: string;
  item: Record<string, unknown> | null;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  actor_id: number | null;
  type: string;
  title: string;
  body: string;
  link_type: string;
  link_id: string;
  is_read: number;
  created_at: string;
  actor_username?: string;
  actor_artist_name?: string;
  actor_avatar_url?: string;
}

export interface BootstrapData {
  user: UserProfile | null;
  mediaToken?: string | null;
  creatorExists: boolean;
  detectedCountry: string;
  maintenance: {
    active: boolean;
    message: string;
    isAccountMaintenance: boolean;
  };
  featureFlags: FeatureFlags;
  unreadNotifications: number;
  smtpConfigured: boolean;
}
