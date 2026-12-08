'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from './supabase';
import { installApiAuthInterceptor } from './api-client';
import type {
  AuthChangeEvent,
  Session,
  User as SupabaseUser,
} from '@supabase/supabase-js';

// Installed at module load, before any component effect can call the API.
installApiAuthInterceptor();

export interface User {
  id: string;
  name: string;
  role: 'parent' | 'admin' | 'teacher' | 'student';
  email: string;
  preferences: {
    notifications: {
      email: boolean;
      push: boolean;
      sms: boolean;
      inApp: boolean;
      frequency: 'immediate' | 'daily' | 'weekly';
    };
    dashboard: {
      layout: 'compact' | 'detailed';
      theme: 'light' | 'dark';
      widgets: string[];
    };
    privacy: {
      dataSharing: boolean;
      analytics: boolean;
      aiTraining: boolean;
    };
    accessibility: {
      fontSize: 'small' | 'medium' | 'large';
      highContrast: boolean;
      reducedMotion: boolean;
      screenReader: boolean;
    };
  };
  createdAt: Date;
  lastActive: Date;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  authMethod?: 'qr' | 'traditional';
  login: (
    email: string,
    password: string
  ) => Promise<{ success: boolean; user?: User; error?: string }>;
  logout: () => Promise<void>;
  signup: (
    email: string,
    password: string,
    name: string,
    role: User['role']
  ) => Promise<{
    success: boolean;
    user?: User;
    error?: string;
    /** True when the account exists but the email must be confirmed first. */
    needsEmailConfirmation?: boolean;
  }>;
  createUser: (
    userData: Omit<User, 'id' | 'createdAt' | 'lastActive'>
  ) => Promise<{ success: boolean; user?: User; error?: string }>;
  getAllUsers: () => User[];
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Default preferences
const defaultPreferences: User['preferences'] = {
  notifications: {
    email: true,
    push: true,
    sms: false,
    inApp: true,
    frequency: 'immediate',
  },
  dashboard: {
    layout: 'detailed',
    theme: 'light',
    widgets: [],
  },
  privacy: {
    dataSharing: false,
    analytics: true,
    aiTraining: false,
  },
  accessibility: {
    fontSize: 'medium',
    highContrast: false,
    reducedMotion: false,
    screenReader: false,
  },
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authMethod, setAuthMethod] = useState<'qr' | 'traditional'>(
    'traditional'
  );

  // Fetch user profile from Supabase
  const fetchUserProfile = async (
    supabaseUser: SupabaseUser
  ): Promise<User | null> => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', supabaseUser.id)
        .single();

      if (error) {
        console.error('Error fetching user profile:', error);
        return null;
      }

      if (!data) {
        return null;
      }

      return {
        id: data.id,
        name: data.name,
        role: data.role as User['role'],
        email: data.email,
        preferences: data.preferences || defaultPreferences,
        createdAt: new Date(data.created_at),
        lastActive: new Date(data.last_active || data.created_at),
      };
    } catch (error) {
      console.error('Error fetching user profile:', error);
      return null;
    }
  };

  // Initialize auth state
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        // Get current session
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) {
          console.error('Error getting session:', error);
          setIsLoading(false);
          return;
        }

        if (session?.user) {
          const userProfile = await fetchUserProfile(session.user);
          if (userProfile) {
            setUser(userProfile);
          }
        }
      } catch (error) {
        console.error('Error initializing auth:', error);
      } finally {
        setIsLoading(false);
      }
    };

    initializeAuth();

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        // Supabase runs this callback while holding its auth lock. Any Supabase
        // call awaited here waits for that same lock, so every later query on
        // the page hangs for good. It fires whenever the tab becomes visible
        // again (switching apps on a phone, for example), so defer the work.
        if (event === 'SIGNED_OUT') {
          setUser(null);
          return;
        }
        if (
          (event === 'SIGNED_IN' || event === 'USER_UPDATED') &&
          session?.user
        ) {
          const authUser = session.user;
          setTimeout(() => {
            void fetchUserProfile(authUser).then(userProfile => {
              if (userProfile) {
                setUser(userProfile);
              }
            });
          }, 0);
        }
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const signup = async (
    email: string,
    password: string,
    name: string,
    role: User['role']
  ): Promise<{
    success: boolean;
    user?: User;
    error?: string;
    needsEmailConfirmation?: boolean;
  }> => {
    try {
      // Public sign-up may only create parent or teacher accounts.
      // The database enforces the same rule (migration 022).
      if (role !== 'parent' && role !== 'teacher') {
        return {
          success: false,
          error: 'This account type cannot be created from sign-up.',
        };
      }

      // Sign up with Supabase Auth
      const { data: authData, error: signUpError } = await supabase.auth.signUp(
        {
          email,
          password,
        }
      );

      if (signUpError) {
        return {
          success: false,
          error: signUpError.message,
        };
      }

      if (!authData.user) {
        return {
          success: false,
          error: 'Failed to create user account.',
        };
      }

      // Create user profile in database
      // No `.select()` here: when email confirmation is switched on there is
      // no session yet, and reading the row back would be refused by RLS.
      const createdAt = new Date();
      const { error: profileError } = await supabase.from('users').insert([
        {
          id: authData.user.id,
          email,
          name,
          role,
          preferences: defaultPreferences,
          created_at: createdAt.toISOString(),
          last_active: createdAt.toISOString(),
        },
      ]);

      if (profileError) {
        console.error('Error creating user profile:', profileError);
        return {
          success: false,
          error:
            'Could not finish creating the account. If you already have one, sign in instead.',
        };
      }

      // A teacher's profile is created by the parent who adds them. It is
      // linked to this account on the server, by email, the first time the
      // teacher opens their dashboard.

      const newUser: User = {
        id: authData.user.id,
        name,
        role,
        email,
        preferences: defaultPreferences,
        createdAt,
        lastActive: createdAt,
      };

      if (!authData.session) {
        // Email confirmation is switched on: there is no session until the
        // address is confirmed, so do not treat the user as signed in.
        return { success: true, user: newUser, needsEmailConfirmation: true };
      }

      setUser(newUser);
      return { success: true, user: newUser };
    } catch (error) {
      console.error('Signup error:', error);
      return {
        success: false,
        error: 'An error occurred during signup. Please try again.',
      };
    }
  };

  const login = async (
    email: string,
    password: string
  ): Promise<{ success: boolean; user?: User; error?: string }> => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.error('Login error from Supabase:', error);
        return {
          success: false,
          error: error.message,
        };
      }

      if (!data.user) {
        console.error('No user returned from Supabase auth');
        return {
          success: false,
          error: 'Login failed. Please try again.',
        };
      }

      // Fetch user profile
      const userProfile = await fetchUserProfile(data.user);

      if (!userProfile) {
        console.error('User profile not found in database');
        return {
          success: false,
          error: 'User profile not found.',
        };
      }

      // Update last active
      await supabase
        .from('users')
        .update({ last_active: new Date().toISOString() })
        .eq('id', data.user.id);

      // Ensure teacher has a teachers table record (for self-registered teachers)
      setUser(userProfile);
      setAuthMethod('traditional');
      return { success: true, user: userProfile };
    } catch (error) {
      console.error('Login exception:', error);
      return {
        success: false,
        error: 'An error occurred during login. Please try again.',
      };
    }
  };

  const logout = async () => {
    try {
      await supabase.auth.signOut();
      setUser(null);
      setAuthMethod('traditional');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const createUser = async (
    userData: Omit<User, 'id' | 'createdAt' | 'lastActive'>
  ): Promise<{ success: boolean; user?: User; error?: string }> => {
    // For backward compatibility - redirect to signup
    return signup(
      userData.email,
      'temporary-password-123', // User should change this
      userData.name,
      userData.role
    );
  };

  const getAllUsers = (): User[] => {
    // This function is deprecated - use Supabase queries instead
    console.warn('getAllUsers() is deprecated. Use Supabase queries instead.');
    return [];
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        authMethod,
        login,
        logout,
        signup,
        createUser,
        getAllUsers,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuthContext must be used within an AuthProvider');
  }
  return context;
}
