import { createClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@supabase/ssr';
import { noStoreFetch } from './no-store-fetch';

// Supabase configuration
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing required Supabase environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set'
  );
}

// Singleton pattern to prevent multiple instances
let supabaseInstance: ReturnType<typeof createBrowserClient> | null = null;
let supabaseAdminInstance: ReturnType<typeof createClient> | null = null;

// Create Supabase client for browser (singleton)
export const supabase = (() => {
  if (!supabaseInstance) {
    supabaseInstance = createBrowserClient(supabaseUrl, supabaseAnonKey);
  }
  return supabaseInstance;
})();

// Create admin client for server-side operations (singleton)
// Server-only admin client factory; never initialize on the client
export function getSupabaseAdmin() {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseAdmin() must be called on the server only');
  }
  if (!supabaseAdminInstance) {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceKey) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY not set');
    }
    supabaseAdminInstance = createClient(supabaseUrl!, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: noStoreFetch },
    });
  }
  return supabaseAdminInstance;
}

// Database types
export interface Database {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          email: string;
          name: string;
          role: 'parent' | 'teacher' | 'admin';
          preferences: any;
          created_at: string;
          updated_at: string;
          last_active: string;
        };
        Insert: {
          id?: string;
          email: string;
          name: string;
          role: 'parent' | 'teacher' | 'admin';
          preferences?: any;
          created_at?: string;
          updated_at?: string;
          last_active?: string;
        };
        Update: {
          id?: string;
          email?: string;
          name?: string;
          role?: 'parent' | 'teacher' | 'admin';
          preferences?: any;
          updated_at?: string;
          last_active?: string;
        };
      };
      sessions: {
        Row: {
          id: string;
          student_id: string;
          teacher_id: string;
          parent_id: string;
          subject: string;
          scheduled_start: string;
          scheduled_end: string;
          actual_start: string | null;
          actual_end: string | null;
          location: any;
          status: 'scheduled' | 'in-progress' | 'completed' | 'cancelled';
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          teacher_id: string;
          parent_id: string;
          subject: string;
          scheduled_start: string;
          scheduled_end: string;
          actual_start?: string | null;
          actual_end?: string | null;
          location: any;
          status?: 'scheduled' | 'in-progress' | 'completed' | 'cancelled';
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          teacher_id?: string;
          parent_id?: string;
          subject?: string;
          scheduled_start?: string;
          scheduled_end?: string;
          actual_start?: string | null;
          actual_end?: string | null;
          location?: any;
          status?: 'scheduled' | 'in-progress' | 'completed' | 'cancelled';
          notes?: string | null;
          updated_at?: string;
        };
      };
      ai_insights: {
        Row: {
          id: string;
          session_id: string | null;
          user_id: string | null;
          type: 'progress' | 'recommendation' | 'alert' | 'prediction';
          content: string;
          confidence: number;
          metadata: any;
          created_at: string;
        };
        Insert: {
          id?: string;
          session_id?: string | null;
          user_id?: string | null;
          type: 'progress' | 'recommendation' | 'alert' | 'prediction';
          content: string;
          confidence: number;
          metadata?: any;
          created_at?: string;
        };
        Update: {
          id?: string;
          session_id?: string | null;
          user_id?: string | null;
          type?: 'progress' | 'recommendation' | 'alert' | 'prediction';
          content?: string;
          confidence?: number;
          metadata?: any;
        };
      };
      auth_sessions: {
        Row: {
          id: string;
          session_id: string;
          user_id: string | null;
          token_data: any;
          ai_context: any | null;
          risk_score: number;
          status: 'pending' | 'success' | 'expired' | 'failed';
          expires_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          user_id?: string | null;
          token_data: any;
          ai_context?: any | null;
          risk_score?: number;
          status?: 'pending' | 'success' | 'expired' | 'failed';
          expires_at: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          session_id?: string;
          user_id?: string | null;
          token_data?: any;
          ai_context?: any | null;
          risk_score?: number;
          status?: 'pending' | 'success' | 'expired' | 'failed';
          expires_at?: string;
          updated_at?: string;
        };
      };
      learning_analytics: {
        Row: {
          id: string;
          student_id: string;
          subject: string;
          progress_metrics: any;
          learning_patterns: any;
          recommendations: any;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_id: string;
          subject: string;
          progress_metrics: any;
          learning_patterns: any;
          recommendations: any;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          student_id?: string;
          subject?: string;
          progress_metrics?: any;
          learning_patterns?: any;
          recommendations?: any;
          updated_at?: string;
        };
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      user_role: 'parent' | 'teacher' | 'admin';
      session_status: 'scheduled' | 'in-progress' | 'completed' | 'cancelled';
      auth_status: 'pending' | 'success' | 'expired' | 'failed';
      insight_type: 'progress' | 'recommendation' | 'alert' | 'prediction';
    };
  };
}
