import { supabase } from '@/lib/supabase';
import QRCode from 'qrcode';

export interface TeacherQRCode {
  id: string;
  teacher_id: string;
  student_id: string;
  parent_id: string;
  qr_code_data: string;
  qr_code_type: 'student_auth';
  is_active: boolean;
  last_used?: string;
  usage_count: number;
  created_at: string;
  updated_at: string;
}

export interface TeacherSession {
  id: string;
  teacher_id: string;
  student_id: string;
  parent_id: string;
  session_type: 'sign_in' | 'sign_out';
  session_start: string;
  session_end?: string;
  duration_minutes?: number;
  location?: any;
  notes?: string;
  qr_code_used?: string;
  verification_status: 'pending' | 'verified' | 'rejected';
  created_at: string;
  updated_at: string;
}

export class TeacherQRService {
  // Generate QR code data for teacher-student authentication
  // Now uses server-side API to protect QR secret
  static async generateQRCodeData(
    teacherId: string,
    studentId: string,
    parentId: string
  ): Promise<string> {
    try {
      const response = await fetch('/api/qr/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId, studentId, parentId }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to generate QR code');
      }

      const { qrData } = await response.json();
      return qrData;
    } catch (error) {
      console.error('Error generating QR code data:', error);
      throw new Error('Failed to generate QR code');
    }
  }

  // Create QR code image from data (iOS optimized)
  static async generateQRCodeImage(qrData: string): Promise<string> {
    try {
      const qrImageDataUrl = await QRCode.toDataURL(qrData, {
        errorCorrectionLevel: 'H', // Highest error correction for iOS compatibility
        type: 'image/png',
        quality: 1,
        margin: 4, // Adequate quiet zone for iOS scanning
        width: 512, // Optimal size for iOS camera recognition
        color: {
          dark: '#000000', // Pure black for maximum contrast
          light: '#FFFFFF', // Pure white background
        },
      });
      return qrImageDataUrl;
    } catch (error) {
      console.error('Error generating QR code image:', error);
      throw new Error('Failed to generate QR code image');
    }
  }

  /**
   * The payload stored alongside a QR code record. The code a parent shows
   * is `GK:{record id}`; this payload is kept for older scanners that read
   * the JSON form.
   */
  private static buildStoredPayload(
    teacherId: string,
    studentId: string,
    parentId: string
  ): string {
    return JSON.stringify({
      type: 'teacher_auth',
      teacherId,
      studentId,
      parentId,
      timestamp: Date.now(),
    });
  }

  /**
   * Make sure each teacher–student pair has one active QR code, and return
   * them. An existing active code is reused, so calling this twice is safe.
   *
   * Runs as the signed-in parent; RLS only lets a parent create codes for
   * their own children.
   */
  static async createTeacherQRCodes(
    teacherId: string,
    studentIds: string[],
    parentId: string
  ): Promise<TeacherQRCode[]> {
    try {
      const qrCodes: TeacherQRCode[] = [];

      for (const studentId of studentIds) {
        const { data: existing, error: existingError } = await supabase
          .from('teacher_qr_codes')
          .select('*')
          .eq('teacher_id', teacherId)
          .eq('student_id', studentId)
          .eq('qr_code_type', 'student_auth')
          .eq('is_active', true)
          .limit(1);

        if (existingError) {
          throw existingError;
        }
        if (existing && existing.length > 0) {
          qrCodes.push(existing[0] as TeacherQRCode);
          continue;
        }

        const { data, error } = await supabase
          .from('teacher_qr_codes')
          .insert({
            teacher_id: teacherId,
            student_id: studentId,
            parent_id: parentId,
            qr_code_data: this.buildStoredPayload(
              teacherId,
              studentId,
              parentId
            ),
            qr_code_type: 'student_auth',
            is_active: true,
          })
          .select()
          .single();

        if (error) {
          throw error;
        }
        qrCodes.push(data as TeacherQRCode);
      }

      return qrCodes;
    } catch (error) {
      console.error('Error creating teacher QR codes:', error);
      throw new Error('Failed to create teacher QR codes');
    }
  }

  /**
   * Create any QR codes that are missing for students already assigned to
   * this teacher. Earlier versions could assign a teacher without creating
   * the code, which left the parent with nothing to show.
   */
  static async ensureQRCodesForTeacher(
    teacherId: string,
    parentId: string
  ): Promise<void> {
    try {
      const { data: students, error } = await supabase
        .from('students')
        .select('id')
        .eq('parent_id', parentId)
        .contains('assigned_teachers', JSON.stringify([teacherId]));

      if (error || !students || students.length === 0) {
        return;
      }

      await this.createTeacherQRCodes(
        teacherId,
        students.map((student: { id: string }) => student.id),
        parentId
      );
    } catch (error) {
      console.error('Error ensuring teacher QR codes:', error);
    }
  }

  // Get QR codes for a teacher
  static async getTeacherQRCodes(teacherId: string): Promise<TeacherQRCode[]> {
    try {
      const { data, error } = await supabase
        .from('teacher_qr_codes')
        .select('*')
        .eq('teacher_id', teacherId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }
      return data || [];
    } catch (error) {
      console.error('Error fetching teacher QR codes:', error);
      return [];
    }
  }

  // Get QR codes for a parent (all their teachers)
  static async getParentTeacherQRCodes(
    parentId: string
  ): Promise<TeacherQRCode[]> {
    try {
      const { data, error } = await supabase
        .from('teacher_qr_codes')
        .select(
          `
          *,
          teachers:teacher_id(name, email),
          students:student_id(name, age, grade)
        `
        )
        .eq('parent_id', parentId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }
      return data || [];
    } catch (error) {
      console.error('Error fetching parent teacher QR codes:', error);
      return [];
    }
  }

  // Get teacher sessions
  static async getTeacherSessions(
    teacherId: string
  ): Promise<TeacherSession[]> {
    try {
      const { data, error } = await supabase
        .from('teacher_sessions')
        .select(
          `
          *,
          students:student_id(name, age, grade)
        `
        )
        .eq('teacher_id', teacherId)
        .order('session_start', { ascending: false });

      if (error) {
        throw error;
      }
      return data || [];
    } catch (error) {
      console.error('Error fetching teacher sessions:', error);
      return [];
    }
  }

  // Get parent's teacher sessions
  static async getParentTeacherSessions(
    parentId: string
  ): Promise<TeacherSession[]> {
    try {
      const { data, error } = await supabase
        .from('teacher_sessions')
        .select(
          `
          *,
          teachers:teacher_id(name, email),
          students:student_id(name, age, grade)
        `
        )
        .eq('parent_id', parentId)
        .order('session_start', { ascending: false });

      if (error) {
        throw error;
      }
      return data || [];
    } catch (error) {
      console.error('Error fetching parent teacher sessions:', error);
      return [];
    }
  }

  // End a session (sign out)
  static async endSession(sessionId: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('teacher_sessions')
        .update({
          session_end: new Date().toISOString(),
          duration_minutes: 0, // Will be calculated
        })
        .eq('id', sessionId);

      if (error) {
        throw error;
      }
      return true;
    } catch (error) {
      console.error('Error ending session:', error);
      return false;
    }
  }

  // Deactivate QR code
  static async deactivateQRCode(qrCodeId: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('teacher_qr_codes')
        .update({ is_active: false })
        .eq('id', qrCodeId);

      if (error) {
        throw error;
      }
      return true;
    } catch (error) {
      console.error('Error deactivating QR code:', error);
      return false;
    }
  }

  /**
   * Replace a QR code with a new one. The old code stops working at once,
   * so use this if a code may have been photographed or shared.
   */
  static async regenerateQRCode(
    qrCodeId: string
  ): Promise<TeacherQRCode | null> {
    try {
      const { data: existingQR, error: fetchError } = await supabase
        .from('teacher_qr_codes')
        .select('*')
        .eq('id', qrCodeId)
        .single();

      if (fetchError) {
        throw fetchError;
      }

      const { error: retireError } = await supabase
        .from('teacher_qr_codes')
        .update({ is_active: false })
        .eq('id', qrCodeId);

      if (retireError) {
        throw retireError;
      }

      const { data, error } = await supabase
        .from('teacher_qr_codes')
        .insert({
          teacher_id: existingQR.teacher_id,
          student_id: existingQR.student_id,
          parent_id: existingQR.parent_id,
          qr_code_data: this.buildStoredPayload(
            existingQR.teacher_id,
            existingQR.student_id,
            existingQR.parent_id
          ),
          qr_code_type: existingQR.qr_code_type || 'student_auth',
          is_active: true,
        })
        .select()
        .single();

      if (error) {
        // Put the old code back rather than leave the pair with none.
        await supabase
          .from('teacher_qr_codes')
          .update({ is_active: true })
          .eq('id', qrCodeId);
        throw error;
      }
      return data;
    } catch (error) {
      console.error('Error regenerating QR code:', error);
      return null;
    }
  }
}
