import { supabase, getSupabaseAdmin } from '@/lib/supabase';
import crypto from 'crypto';

export interface InvitationToken {
  id: string;
  token: string;
  teacher_id: string;
  parent_id: string;
  email: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  expires_at: string;
  accepted_at?: string;
  created_at: string;
  updated_at: string;
}

export interface TeacherInvitationData {
  teacher_id: string;
  parent_id: string;
  teacher_email: string;
  teacher_name: string;
  parent_name: string;
}

export class InvitationService {
  // Token expiration: 7 days
  private static readonly TOKEN_EXPIRATION_DAYS = 7;

  /**
   * Generate a cryptographically secure invitation token
   */
  static generateSecureToken(): string {
    // 32 random bytes as hex: letters a-f and digits only. Base64url tokens
    // contain "_" and "-", and WhatsApp treats _text_ as italics and strips
    // the underscores, so links sent there arrived with a different token.
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Create an invitation token for a teacher
   */
  static async createInvitationToken(
    data: TeacherInvitationData
  ): Promise<InvitationToken | null> {
    try {
      const token = this.generateSecureToken();
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + this.TOKEN_EXPIRATION_DAYS);

      const admin = getSupabaseAdmin();

      // Check if there's already a pending invitation for this teacher
      const { data: existing, error: existingError } = await admin
        .from('invitation_tokens')
        .select('*')
        .eq('teacher_id', data.teacher_id)
        .eq('status', 'pending')
        .single();

      if (existing && !existingError) {
        // Revoke old invitation (double cast for TypeScript strict mode)
        const existingToken = existing as unknown as InvitationToken;
        await admin
          .from('invitation_tokens')
          .update({ status: 'revoked' as const })
          .eq('id', existingToken.id);
      }

      // Create new invitation token
      const { data: invitation, error } = await admin
        .from('invitation_tokens')
        .insert({
          token,
          teacher_id: data.teacher_id,
          parent_id: data.parent_id,
          email: data.teacher_email,
          status: 'pending' as const,
          expires_at: expiresAt.toISOString(),
        })
        .select()
        .single();

      if (error || !invitation) {
        console.error('Error creating invitation token:', error);
        return null;
      }

      return invitation as unknown as InvitationToken;
    } catch (error) {
      console.error('Error in createInvitationToken:', error);
      return null;
    }
  }

  /**
   * Get invitation token by token string
   */
  static async getInvitationByToken(
    token: string
  ): Promise<InvitationToken | null> {
    try {
      const admin = getSupabaseAdmin();

      const { data, error } = await admin
        .from('invitation_tokens')
        .select('*')
        .eq('token', token)
        .single();

      if (error || !data) {
        return null;
      }

      const invitation = data as unknown as InvitationToken;

      // Check if expired
      if (new Date(invitation.expires_at) < new Date()) {
        // Auto-expire
        await admin
          .from('invitation_tokens')
          .update({ status: 'expired' as const })
          .eq('id', invitation.id);

        return { ...invitation, status: 'expired' as const };
      }

      return invitation;
    } catch (error) {
      console.error('Error getting invitation:', error);
      return null;
    }
  }

  /**
   * Accept an invitation and create Supabase Auth user for teacher
   */
  static async acceptInvitation(
    token: string,
    password: string
  ): Promise<{
    success: boolean;
    error?: string;
    userId?: string;
    /** True when the teacher already had an account, which was linked. */
    existingAccount?: boolean;
  }> {
    try {
      const admin = getSupabaseAdmin();

      // Get invitation
      const invitation = await this.getInvitationByToken(token);

      if (!invitation) {
        return { success: false, error: 'Invalid invitation token' };
      }

      if (invitation.status !== 'pending') {
        return { success: false, error: `Invitation is ${invitation.status}` };
      }

      if (new Date(invitation.expires_at) < new Date()) {
        return { success: false, error: 'Invitation has expired' };
      }

      // Get teacher details
      const { data: teacher, error: teacherError } = await admin
        .from('teachers')
        .select('*')
        .eq('id', invitation.teacher_id)
        .single();

      if (teacherError || !teacher) {
        return { success: false, error: 'Teacher not found' };
      }

      // A teacher who already has an account (they work for another family,
      // or signed up themselves) keeps it: the profile is linked to that
      // account and the password they already use is left untouched.
      const { data: existingProfile } = await admin
        .from('users')
        .select('id, role')
        .ilike('email', invitation.email.replace(/[%_\\]/g, '\\$&'))
        .maybeSingle();

      if (existingProfile) {
        const existing = existingProfile as unknown as {
          id: string;
          role: string;
        };
        if (existing.role !== 'teacher') {
          return {
            success: false,
            error:
              'This email address already belongs to a different kind of account. Ask the parent to invite you on another address.',
          };
        }

        const { error: linkError } = await admin
          .from('teachers')
          .update({ user_id: existing.id })
          .eq('id', invitation.teacher_id);

        if (linkError) {
          console.error(
            'Error linking teacher to existing account:',
            linkError
          );
          return { success: false, error: 'Failed to link your account' };
        }

        await admin
          .from('invitation_tokens')
          .update({
            status: 'accepted',
            accepted_at: new Date().toISOString(),
          })
          .eq('id', invitation.id);

        return { success: true, userId: existing.id, existingAccount: true };
      }

      // Create Supabase Auth user
      const { data: authUser, error: authError } =
        await admin.auth.admin.createUser({
          email: invitation.email,
          password: password,
          email_confirm: true, // Auto-confirm email
          user_metadata: {
            name: teacher.name,
            role: 'teacher',
          },
        });

      if (authError || !authUser) {
        console.error('Error creating auth user:', authError);
        return {
          success: false,
          error: authError?.message || 'Failed to create user account',
        };
      }

      // Create user entry in users table
      const { error: userInsertError } = await admin.from('users').insert({
        id: authUser.user.id,
        email: invitation.email,
        name: teacher.name,
        role: 'teacher',
        preferences: {},
      });

      if (userInsertError) {
        console.error('Error creating user record:', userInsertError);
        // Rollback: Delete auth user
        await admin.auth.admin.deleteUser(authUser.user.id);
        return { success: false, error: 'Failed to create user record' };
      }

      // Update teacher record with user_id
      const { error: teacherUpdateError } = await admin
        .from('teachers')
        .update({ user_id: authUser.user.id })
        .eq('id', invitation.teacher_id);

      if (teacherUpdateError) {
        console.error('Error updating teacher:', teacherUpdateError);
        // Note: We don't rollback here as the user is created
        // Teacher can still use the account, admin can manually link later
      }

      // Mark invitation as accepted
      await admin
        .from('invitation_tokens')
        .update({
          status: 'accepted',
          accepted_at: new Date().toISOString(),
        })
        .eq('id', invitation.id);

      return { success: true, userId: authUser.user.id };
    } catch (error) {
      console.error('Error accepting invitation:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Revoke an invitation
   */
  static async revokeInvitation(
    invitationId: string,
    parentId: string
  ): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('invitation_tokens')
        .update({ status: 'revoked' })
        .eq('id', invitationId)
        .eq('parent_id', parentId); // Ensure parent can only revoke their own

      return !error;
    } catch (error) {
      console.error('Error revoking invitation:', error);
      return false;
    }
  }

  /**
   * Get all invitations for a parent
   */
  static async getParentInvitations(
    parentId: string
  ): Promise<InvitationToken[]> {
    try {
      const { data, error } = await supabase
        .from('invitation_tokens')
        .select('*')
        .eq('parent_id', parentId)
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }

      return data || [];
    } catch (error) {
      console.error('Error fetching invitations:', error);
      return [];
    }
  }

  /**
   * Resend invitation (creates new token, revokes old one)
   */
  static async resendInvitation(
    teacherId: string,
    parentId: string
  ): Promise<InvitationToken | null> {
    try {
      const admin = getSupabaseAdmin();

      // Get teacher details
      const { data: teacher, error: teacherError } = await admin
        .from('teachers')
        .select('*')
        .eq('id', teacherId)
        .eq('parent_id', parentId)
        .single();

      if (teacherError || !teacher) {
        return null;
      }

      // Get parent details
      const { data: parent, error: parentError } = await admin
        .from('users')
        .select('*')
        .eq('id', parentId)
        .single();

      if (parentError || !parent) {
        return null;
      }

      // Type assertions for database records (double cast for TypeScript strict mode)
      const teacherData = teacher as unknown as { email: string; name: string };
      const parentData = parent as unknown as { name: string };

      // Create new invitation (this will auto-revoke existing pending invitations)
      return await this.createInvitationToken({
        teacher_id: teacherId,
        parent_id: parentId,
        teacher_email: teacherData.email,
        teacher_name: teacherData.name,
        parent_name: parentData.name,
      });
    } catch (error) {
      console.error('Error resending invitation:', error);
      return null;
    }
  }

  /**
   * Generate invitation URL for email
   */
  static generateInvitationUrl(token: string, baseUrl: string): string {
    return `${baseUrl}/accept-invitation?token=${token}`;
  }

  /**
   * Clean up expired invitations (should be run periodically)
   */
  static async cleanupExpiredInvitations(): Promise<number> {
    try {
      const admin = getSupabaseAdmin();

      const { data, error } = await admin
        .from('invitation_tokens')
        .update({ status: 'expired' })
        .eq('status', 'pending')
        .lt('expires_at', new Date().toISOString())
        .select();

      if (error) {
        console.error('Error cleaning up expired invitations:', error);
        return 0;
      }

      return data?.length || 0;
    } catch (error) {
      console.error('Error in cleanupExpiredInvitations:', error);
      return 0;
    }
  }
}
