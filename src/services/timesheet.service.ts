import { supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api-client';
import QRCode from 'qrcode';
import { TeacherSession } from '@/services/teacher-qr.service';

export interface TimesheetEntry {
  id: string;
  teacher_id: string;
  student_id: string;
  parent_id: string;
  check_in_time: string;
  check_out_time?: string;
  duration_minutes?: number;
  location?: {
    latitude?: number;
    longitude?: number;
    address?: string;
  };
  notes?: string;
  /** The tutor's own note about the visit (migration 028). */
  visit_note?: string | null;
  qr_code_id: string;
  status: 'checked_in' | 'checked_out';
  created_at: string;
  updated_at: string;
}

export interface ParentQRCode {
  id: string;
  parent_id: string;
  student_id: string;
  qr_code_data: string;
  qr_code_image: string;
  is_active: boolean;
  created_at: string;
  expires_at?: string;
}

export interface CheckInOutData {
  type: 'check_in' | 'check_out';
  parentId: string;
  studentId: string;
  teacherId?: string;
  timestamp: number;
  signature: string;
}

export interface MonthlyTimesheetSummary {
  totalHours: number;
  totalSessions: number;
  /** Total in the single currency used, or 0 when there is none or several. */
  totalEarnings: number;
  /** Earnings per currency, e.g. { GBP: 240 }. */
  earnings: Record<string, number>;
  /** Completed sessions with no applicable hourly rate. */
  sessionsWithoutRate: number;
  sessionsByDate: Record<string, any>;
  byStudent: Record<
    string,
    {
      studentName: string;
      sessions: number;
      hours: number;
    }
  >;
  bySubject: Record<
    string,
    {
      subjectName: string;
      sessions: number;
      hours: number;
    }
  >;
  entries: Array<{
    id: string;
    checkInTime: Date;
    checkOutTime: Date | null;
    studentName: string;
    teacherName: string;
    subject: string;
    hours: number;
    rate: number | null;
    currency: string | null;
    amount: number | null;
    verificationMethod: string;
    notes: string;
  }>;
}

/** One line of the time record, as returned by GET /api/timesheet. */
export interface TimesheetLine {
  id: string;
  teacherId: string;
  teacherName: string;
  studentId: string;
  studentName: string;
  parentId: string;
  subject: string;
  checkInTime: string;
  checkOutTime: string | null;
  durationMinutes: number | null;
  hours: number | null;
  status: 'checked_in' | 'checked_out';
  verificationMethod: string;
  locationVerified: boolean;
  notes: string;
  rate: number | null;
  currency: string | null;
  amount: number | null;
}

export interface TimesheetResponse {
  role: 'teacher' | 'parent';
  from: string;
  to: string;
  entries: TimesheetLine[];
  totals: {
    sessions: number;
    openSessions: number;
    minutes: number;
    hours: number;
    amounts: Record<string, number>;
    sessionsWithoutRate: number;
  };
}

export class TimesheetService {
  /**
   * PRIVATE HELPER: Convert TeacherSession to TimesheetEntry format
   * Enables unified display of sessions from both OLD and NEW systems
   */
  private static convertTeacherSessionToTimesheetEntry(
    session: TeacherSession
  ): TimesheetEntry {
    return {
      id: session.id,
      teacher_id: session.teacher_id,
      student_id: session.student_id,
      parent_id: session.parent_id,
      check_in_time: session.session_start,
      check_out_time: session.session_end || undefined,
      duration_minutes: session.duration_minutes || undefined,
      location: session.location,
      notes: session.notes || undefined,
      qr_code_id: session.qr_code_used || '',
      status: session.session_end ? 'checked_out' : 'checked_in',
      created_at: session.created_at,
      updated_at: session.updated_at,
    } as unknown as TimesheetEntry;
  }

  /**
   * PRIVATE HELPER: Deduplicate entries by ID
   * Prevents showing the same session twice when it exists in both tables
   */
  private static deduplicateById(entries: TimesheetEntry[]): TimesheetEntry[] {
    const seen = new Set<string>();
    return entries.filter(entry => {
      if (seen.has(entry.id)) {
        return false;
      }
      seen.add(entry.id);
      return true;
    });
  }

  /**
   * PRIVATE HELPER: Query both OLD and NEW systems, merge results
   * This is the core abstraction that fixes data fragmentation
   */
  private static async queryBothSystems(filters: {
    teacherId?: string;
    parentId?: string;
    studentId?: string;
    startDate?: Date;
    endDate?: Date;
    onlyActive?: boolean; // For getActiveCheckIn
  }): Promise<TimesheetEntry[]> {
    try {
      const results: TimesheetEntry[] = [];

      // Query OLD system (timesheet_entries)
      let oldQuery = supabase.from('timesheet_entries').select('*');

      if (filters.teacherId) {
        oldQuery = oldQuery.eq('teacher_id', filters.teacherId);
      }
      if (filters.parentId) {
        oldQuery = oldQuery.eq('parent_id', filters.parentId);
      }
      if (filters.studentId) {
        oldQuery = oldQuery.eq('student_id', filters.studentId);
      }
      if (filters.onlyActive) {
        oldQuery = oldQuery.eq('status', 'checked_in');
      }
      if (filters.startDate) {
        oldQuery = oldQuery.gte(
          'check_in_time',
          filters.startDate.toISOString()
        );
      }
      if (filters.endDate) {
        oldQuery = oldQuery.lte('check_in_time', filters.endDate.toISOString());
      }

      oldQuery = oldQuery.order('check_in_time', { ascending: false });

      const { data: oldEntries } = await oldQuery;

      if (oldEntries) {
        results.push(...oldEntries);
      }

      // Query NEW system (teacher_sessions)
      let newQuery = supabase.from('teacher_sessions').select('*');

      if (filters.teacherId) {
        newQuery = newQuery.eq('teacher_id', filters.teacherId);
      }
      if (filters.parentId) {
        newQuery = newQuery.eq('parent_id', filters.parentId);
      }
      if (filters.studentId) {
        newQuery = newQuery.eq('student_id', filters.studentId);
      }
      if (filters.onlyActive) {
        newQuery = newQuery.is('session_end', null); // NULL = still checked in
      }
      if (filters.startDate) {
        newQuery = newQuery.gte(
          'session_start',
          filters.startDate.toISOString()
        );
      }
      if (filters.endDate) {
        newQuery = newQuery.lte('session_start', filters.endDate.toISOString());
      }

      newQuery = newQuery.order('session_start', { ascending: false });

      const { data: newSessions } = await newQuery;

      if (newSessions) {
        const converted = newSessions.map((session: TeacherSession) =>
          this.convertTeacherSessionToTimesheetEntry(session)
        );
        results.push(...converted);
      }

      // Deduplicate and sort by check-in time (most recent first)
      const deduplicated = this.deduplicateById(results);
      return deduplicated.sort(
        (a, b) =>
          new Date(b.check_in_time).getTime() -
          new Date(a.check_in_time).getTime()
      );
    } catch (error) {
      console.error('Error querying both systems:', error);
      return [];
    }
  }

  /**
   * Generate QR code for parent portal (for teacher check-in/out)
   */
  static async generateParentQRCode(
    parentId: string,
    studentId: string
  ): Promise<ParentQRCode> {
    try {
      // Create QR code data
      const qrData: CheckInOutData = {
        type: 'check_in', // Default, will be selected by teacher
        parentId,
        studentId,
        timestamp: Date.now(),
        signature: this.generateSignature(parentId, studentId),
      };

      const qrDataString = JSON.stringify(qrData);

      // Generate real QR code image (iOS compatible)
      const qrCodeImage = await QRCode.toDataURL(qrDataString, {
        errorCorrectionLevel: 'H',
        type: 'image/png',
        quality: 1,
        margin: 4,
        width: 512,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      });

      // Store in database
      const { data, error } = await supabase
        .from('parent_qr_codes')
        .insert({
          parent_id: parentId,
          student_id: studentId,
          qr_code_data: qrDataString,
          qr_code_image: qrCodeImage,
          is_active: true,
          expires_at: new Date(
            Date.now() + 30 * 24 * 60 * 60 * 1000
          ).toISOString(), // 30 days
        })
        .select()
        .single();

      if (error) {
        throw error;
      }

      return data;
    } catch (error) {
      console.error('Error generating parent QR code:', error);
      throw new Error('Failed to generate QR code');
    }
  }

  /**
   * Get active QR codes for a parent
   */
  static async getParentQRCodes(parentId: string): Promise<ParentQRCode[]> {
    try {
      const { data, error } = await supabase
        .from('parent_qr_codes')
        .select('*')
        .eq('parent_id', parentId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }
      return data || [];
    } catch (error) {
      console.error('Error fetching parent QR codes:', error);
      return [];
    }
  }

  /**
   * Validate QR code and decode data (supports BOTH OLD and NEW systems)
   */
  static validateQRCode(qrDataString: string): CheckInOutData | null {
    try {
      const parsedData = JSON.parse(qrDataString);

      // CASE 1: NEW System (teacher_auth from TeacherQRService)
      if (parsedData.type === 'teacher_auth') {
        // Convert NEW format to OLD format for compatibility
        return {
          type: 'check_in', // Will be determined by context
          parentId: parsedData.parentId,
          studentId: parsedData.studentId,
          teacherId: parsedData.teacherId, // NEW system includes teacherId
          timestamp: parsedData.timestamp,
          signature: parsedData.signature,
        } as CheckInOutData;
      }

      // CASE 2: OLD System (check_in/check_out from TimesheetService)
      const qrData: CheckInOutData = parsedData;

      // Verify signature for OLD system
      const expectedSignature = this.generateSignature(
        qrData.parentId,
        qrData.studentId
      );

      if (qrData.signature !== expectedSignature) {
        throw new Error('Invalid QR code signature');
      }

      // Check if QR code is not too old (24 hours)
      const age = Date.now() - qrData.timestamp;
      if (age > 24 * 60 * 60 * 1000) {
        throw new Error('QR code expired');
      }

      return qrData;
    } catch (error) {
      console.error('Error validating QR code:', error);
      return null;
    }
  }

  /**
   * Check in teacher (supports BOTH OLD and NEW QR systems)
   */
  static async checkIn(
    teacherId: string,
    qrDataString: string,
    location?: { latitude?: number; longitude?: number; address?: string }
  ): Promise<TimesheetEntry | null> {
    try {
      // Validate QR code (handles both OLD and NEW formats)
      const qrData = this.validateQRCode(qrDataString);
      if (!qrData) {
        throw new Error('Invalid QR code');
      }

      // P0 FIX: Check if teacher is already checked in (queries BOTH systems)
      const activeSession = await this.getActiveCheckIn(teacherId);
      if (activeSession) {
        throw new Error(
          'Teacher is already checked in. Please check out first.'
        );
      }

      // Try to find QR code in BOTH systems
      let qrCodeId: string | null = null;

      // Check NEW system first (teacher_qr_codes)
      const { data: newQrCode } = await supabase
        .from('teacher_qr_codes')
        .select('id')
        .eq('parent_id', qrData.parentId)
        .eq('student_id', qrData.studentId)
        .eq('is_active', true)
        .maybeSingle();

      if (newQrCode) {
        qrCodeId = newQrCode.id;
      } else {
        // Fallback to OLD system (parent_qr_codes)
        const { data: oldQrCode } = await supabase
          .from('parent_qr_codes')
          .select('id')
          .eq('parent_id', qrData.parentId)
          .eq('student_id', qrData.studentId)
          .eq('is_active', true)
          .maybeSingle();

        if (oldQrCode) {
          qrCodeId = oldQrCode.id;
        }
      }

      if (!qrCodeId) {
        throw new Error('QR code not found in database');
      }

      // Create timesheet entry in OLD system
      const { data, error } = await supabase
        .from('timesheet_entries')
        .insert({
          teacher_id: teacherId,
          student_id: qrData.studentId,
          parent_id: qrData.parentId,
          check_in_time: new Date().toISOString(),
          location: location || {},
          qr_code_id: qrCodeId,
          status: 'checked_in',
        })
        .select()
        .single();

      if (error) {
        throw error;
      }

      return data;
    } catch (error) {
      console.error('Error checking in:', error);
      return null;
    }
  }

  /**
   * Check out teacher
   */
  static async checkOut(
    teacherId: string,
    qrDataString: string,
    notes?: string,
    location?: { latitude?: number; longitude?: number; address?: string }
  ): Promise<TimesheetEntry | null> {
    try {
      // Validate QR code
      const qrData = this.validateQRCode(qrDataString);
      if (!qrData) {
        throw new Error('Invalid QR code');
      }

      // Find active check-in entry
      const { data: entry, error: fetchError } = await supabase
        .from('timesheet_entries')
        .select('*')
        .eq('teacher_id', teacherId)
        .eq('student_id', qrData.studentId)
        .eq('status', 'checked_in')
        .order('check_in_time', { ascending: false })
        .limit(1)
        .single();

      if (fetchError || !entry) {
        throw new Error('No active check-in found');
      }

      // Calculate duration
      const checkInTime = new Date(entry.check_in_time);
      const checkOutTime = new Date();
      const durationMinutes = Math.round(
        (checkOutTime.getTime() - checkInTime.getTime()) / (1000 * 60)
      );

      // Update entry
      const { data, error } = await supabase
        .from('timesheet_entries')
        .update({
          check_out_time: checkOutTime.toISOString(),
          duration_minutes: durationMinutes,
          notes: notes || '',
          status: 'checked_out',
          updated_at: new Date().toISOString(),
        })
        .eq('id', entry.id)
        .select()
        .single();

      if (error) {
        throw error;
      }

      return data;
    } catch (error) {
      console.error('Error checking out:', error);
      return null;
    }
  }

  /**
   * Get active check-in for teacher
   * FIXED: Now handles the ID mismatch between users.id and teachers.id
   * - timesheet_entries.teacher_id stores users.id (auth user ID)
   * - teacher_sessions.teacher_id stores teachers.id (teachers table ID)
   */
  static async getActiveCheckIn(
    userIdOrTeacherId: string
  ): Promise<TimesheetEntry | null> {
    try {
      const results: TimesheetEntry[] = [];

      // 1. Query OLD system (timesheet_entries) using the ID directly
      // This works because timesheet_entries.teacher_id stores users.id
      const { data: oldEntries } = await supabase
        .from('timesheet_entries')
        .select('*')
        .eq('teacher_id', userIdOrTeacherId)
        .eq('status', 'checked_in')
        .order('check_in_time', { ascending: false });

      if (oldEntries) {
        results.push(...oldEntries);
      }

      // 2. Look up teacher's ID in teachers table (for teacher_sessions query)
      const { data: teacherRecord } = await supabase
        .from('teachers')
        .select('id')
        .eq('user_id', userIdOrTeacherId)
        .single();

      // 3. Query NEW system (teacher_sessions) using teachers.id
      if (teacherRecord) {
        const { data: newSessions } = await supabase
          .from('teacher_sessions')
          .select('*')
          .eq('teacher_id', teacherRecord.id)
          .is('session_end', null) // NULL = still checked in
          .order('session_start', { ascending: false });

        if (newSessions) {
          const converted = newSessions.map((session: TeacherSession) =>
            this.convertTeacherSessionToTimesheetEntry(session)
          );
          results.push(...converted);
        }
      }

      // Deduplicate and return the most recent
      const deduplicated = this.deduplicateById(results);
      return deduplicated[0] || null;
    } catch (error) {
      console.error('Error fetching active check-in:', error);
      return null;
    }
  }

  /**
   * Get timesheet entries for teacher
   * FIXED: Now queries BOTH OLD and NEW systems for complete data
   */
  static async getTeacherTimesheet(
    teacherId: string,
    startDate?: Date,
    endDate?: Date
  ): Promise<TimesheetEntry[]> {
    try {
      const filters: {
        teacherId: string;
        startDate?: Date;
        endDate?: Date;
      } = { teacherId };
      if (startDate) {
        filters.startDate = startDate;
      }
      if (endDate) {
        filters.endDate = endDate;
      }

      return await this.queryBothSystems(filters);
    } catch (error) {
      console.error('Error fetching teacher timesheet:', error);
      return [];
    }
  }

  /**
   * Get timesheet entries for parent
   * FIXED: Now queries BOTH OLD and NEW systems for complete data
   */
  static async getParentTimesheet(
    parentId: string,
    startDate?: Date,
    endDate?: Date
  ): Promise<TimesheetEntry[]> {
    try {
      const filters: {
        parentId: string;
        startDate?: Date;
        endDate?: Date;
      } = { parentId };
      if (startDate) {
        filters.startDate = startDate;
      }
      if (endDate) {
        filters.endDate = endDate;
      }

      return await this.queryBothSystems(filters);
    } catch (error) {
      console.error('Error fetching parent timesheet:', error);
      return [];
    }
  }

  /**
   * Calculate total hours for teacher
   */
  static async calculateTeacherHours(
    teacherId: string,
    startDate: Date,
    endDate: Date
  ): Promise<{
    totalMinutes: number;
    totalHours: number;
    entriesCount: number;
    byStudent: Record<
      string,
      { minutes: number; hours: number; count: number }
    >;
  }> {
    try {
      const entries = await this.getTeacherTimesheet(
        teacherId,
        startDate,
        endDate
      );

      const completedEntries = entries.filter(
        e => e.status === 'checked_out' && e.duration_minutes
      );

      const totalMinutes = completedEntries.reduce(
        (sum, e) => sum + (e.duration_minutes || 0),
        0
      );

      const byStudent: Record<
        string,
        { minutes: number; hours: number; count: number }
      > = {};

      completedEntries.forEach(entry => {
        if (!byStudent[entry.student_id]) {
          byStudent[entry.student_id] = { minutes: 0, hours: 0, count: 0 };
        }
        const studentData = byStudent[entry.student_id];
        if (studentData) {
          studentData.minutes += entry.duration_minutes || 0;
          studentData.count += 1;
        }
      });

      // Convert minutes to hours for each student
      Object.keys(byStudent).forEach(studentId => {
        const studentData = byStudent[studentId];
        if (studentData) {
          studentData.hours =
            Math.round((studentData.minutes / 60) * 100) / 100;
        }
      });

      return {
        totalMinutes,
        totalHours: Math.round((totalMinutes / 60) * 100) / 100,
        entriesCount: completedEntries.length,
        byStudent,
      };
    } catch (error) {
      console.error('Error calculating teacher hours:', error);
      return {
        totalMinutes: 0,
        totalHours: 0,
        entriesCount: 0,
        byStudent: {},
      };
    }
  }

  /**
   * The signed-in user's time record for a period, with student and teacher
   * names, durations and amounts. A teacher gets their own sessions, a
   * parent gets the sessions worked for their children.
   */
  static async fetchTimesheet(range: {
    month?: number;
    year?: number;
    from?: Date;
    to?: Date;
  }): Promise<TimesheetResponse | null> {
    try {
      const params = new URLSearchParams();
      if (range.from && range.to) {
        params.set('from', range.from.toISOString());
        params.set('to', range.to.toISOString());
      } else {
        if (range.month) {
          params.set('month', String(range.month));
        }
        if (range.year) {
          params.set('year', String(range.year));
        }
      }
      const response = await apiFetch(`/api/timesheet?${params.toString()}`);
      if (!response.ok) {
        return null;
      }
      return (await response.json()) as TimesheetResponse;
    } catch (error) {
      console.error('Error fetching timesheet:', error);
      return null;
    }
  }

  /**
   * Monthly timesheet summary for the signed-in teacher (or parent).
   * `_teacherId` is kept for older callers; the server works out whose
   * record to return from the session.
   */
  static async getMonthlyTimesheetSummary(
    _teacherId: string,
    month: number,
    year: number
  ): Promise<MonthlyTimesheetSummary | null> {
    // The calendar month in the viewer's own time zone.
    const from = new Date(year, month - 1, 1, 0, 0, 0, 0);
    const to = new Date(year, month, 0, 23, 59, 59, 999);

    const timesheet = await this.fetchTimesheet({ from, to });
    if (!timesheet) {
      return null;
    }

    const completed = timesheet.entries.filter(
      entry => entry.status === 'checked_out'
    );

    const byStudent: MonthlyTimesheetSummary['byStudent'] = {};
    const bySubject: MonthlyTimesheetSummary['bySubject'] = {};
    const sessionsByDate: Record<string, TimesheetLine[]> = {};

    for (const entry of completed) {
      const hours = entry.hours ?? 0;

      const student = (byStudent[entry.studentId] ??= {
        studentName: entry.studentName,
        sessions: 0,
        hours: 0,
      });
      student.sessions += 1;
      student.hours = Math.round((student.hours + hours) * 100) / 100;

      const subjectKey = entry.subject || 'General';
      const subject = (bySubject[subjectKey] ??= {
        subjectName: subjectKey,
        sessions: 0,
        hours: 0,
      });
      subject.sessions += 1;
      subject.hours = Math.round((subject.hours + hours) * 100) / 100;

      const checkIn = new Date(entry.checkInTime);
      const dateKey = `${checkIn.getFullYear()}-${String(checkIn.getMonth() + 1).padStart(2, '0')}-${String(checkIn.getDate()).padStart(2, '0')}`;
      (sessionsByDate[dateKey] ??= []).push(entry);
    }

    const currencies = Object.keys(timesheet.totals.amounts);
    const onlyCurrency = currencies.length === 1 ? currencies[0] : undefined;

    return {
      totalHours: timesheet.totals.hours,
      totalSessions: timesheet.totals.sessions,
      totalEarnings: onlyCurrency
        ? (timesheet.totals.amounts[onlyCurrency] ?? 0)
        : 0,
      earnings: timesheet.totals.amounts,
      sessionsWithoutRate: timesheet.totals.sessionsWithoutRate,
      sessionsByDate,
      byStudent,
      bySubject,
      entries: completed.map(entry => ({
        id: entry.id,
        checkInTime: new Date(entry.checkInTime),
        checkOutTime: entry.checkOutTime ? new Date(entry.checkOutTime) : null,
        studentName: entry.studentName,
        teacherName: entry.teacherName,
        subject: entry.subject,
        hours: entry.hours ?? 0,
        rate: entry.rate,
        currency: entry.currency,
        amount: entry.amount,
        verificationMethod: entry.verificationMethod,
        notes: entry.notes,
      })),
    };
  }

  /**
   * Export the monthly timesheet as CSV.
   */
  static async exportMonthlyTimesheetCSV(
    teacherId: string,
    month: number,
    year: number
  ): Promise<string | null> {
    try {
      const summary = await this.getMonthlyTimesheetSummary(
        teacherId,
        month,
        year
      );
      if (!summary) {
        return null;
      }

      // Quote every text field, and neutralise leading = + - @ so a cell
      // cannot be read as a formula when the file is opened in a spreadsheet.
      const cell = (value: string) => {
        const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const time = (date: Date) =>
        date.toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
        });

      const lines: string[] = [
        'Date,Check In,Check Out,Hours,Student,Teacher,Subject,Verified By,Rate,Currency,Amount,Notes',
      ];

      // Oldest first reads naturally on a timesheet.
      const ordered = [...summary.entries].sort(
        (a, b) => a.checkInTime.getTime() - b.checkInTime.getTime()
      );
      for (const entry of ordered) {
        lines.push(
          [
            cell(entry.checkInTime.toLocaleDateString('en-GB')),
            cell(time(entry.checkInTime)),
            cell(entry.checkOutTime ? time(entry.checkOutTime) : ''),
            entry.hours.toFixed(2),
            cell(entry.studentName),
            cell(entry.teacherName),
            cell(entry.subject || ''),
            cell(entry.verificationMethod.replace(/_/g, ' ')),
            entry.rate === null ? '' : entry.rate.toFixed(2),
            cell(entry.currency ?? ''),
            entry.amount === null ? '' : entry.amount.toFixed(2),
            cell(entry.notes || ''),
          ].join(',')
        );
      }

      lines.push('');
      lines.push(`Total Sessions,${summary.totalSessions}`);
      lines.push(`Total Hours,${summary.totalHours.toFixed(2)}`);
      for (const [currency, amount] of Object.entries(summary.earnings)) {
        lines.push(
          `Total Amount (${currency === 'UNSPECIFIED' ? 'no currency set' : currency}),${amount.toFixed(2)}`
        );
      }
      if (summary.sessionsWithoutRate > 0) {
        lines.push(`Sessions without a rate,${summary.sessionsWithoutRate}`);
      }

      lines.push('');
      lines.push('Student,Sessions,Hours');
      for (const student of Object.values(summary.byStudent)) {
        lines.push(
          `${cell(student.studentName)},${student.sessions},${student.hours.toFixed(2)}`
        );
      }

      return `${lines.join('\n')}\n`;
    } catch (error) {
      console.error('Error exporting monthly timesheet CSV:', error);
      return null;
    }
  }

  /**
   * Legacy alias for getActiveCheckIn
   */
  static async getActiveSession(
    teacherId: string
  ): Promise<TimesheetEntry | null> {
    return this.getActiveCheckIn(teacherId);
  }

  /**
   * Generate signature for QR code validation
   */
  private static generateSignature(
    parentId: string,
    studentId: string
  ): string {
    const secret = process.env.NEXT_PUBLIC_QR_SECRET || 'default-secret';
    const data = `${parentId}-${studentId}-${secret}`;
    return btoa(data).slice(0, 16);
  }

  /**
   * Regenerate QR code for parent
   */
  static async regenerateParentQRCode(
    parentId: string,
    studentId: string
  ): Promise<ParentQRCode> {
    try {
      // Deactivate old QR codes
      await supabase
        .from('parent_qr_codes')
        .update({ is_active: false })
        .eq('parent_id', parentId)
        .eq('student_id', studentId);

      // Generate new QR code
      return await this.generateParentQRCode(parentId, studentId);
    } catch (error) {
      console.error('Error regenerating QR code:', error);
      throw new Error('Failed to regenerate QR code');
    }
  }
}

export const timesheetService = TimesheetService;
