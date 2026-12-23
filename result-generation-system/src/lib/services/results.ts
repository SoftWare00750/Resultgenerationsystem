/**
 * services/results.ts
 * Replaces the localStorage-based results service.
 */

import { api } from '../api';
import { Result, Subject, GRADING_SCALE, CAT_GRADING_SCALE, normalizeChecklist } from '../types';
import { getDecrypted, setEncrypted, clearByPrefix } from '../secureCache';

const CACHE_KEY_ALL = 'results:all';

interface BackendResult {
  id: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  class: string;
  term: string;
  session: string;
  result_type: string;
  subjects: Subject[];
  total_score?: number;
  average_score?: number;
  overall_grade?: string;
  position?: number;
  teacher_comment?: string;
  principal_comment?: string;
  published: boolean;
  pdf_url?: string;
  created_by: string;
  created_at: string;
  updated_at?: string;
  attendance?: { opened: number; present: number; absent: number };
  affective_domain?: Record<string, number>;
  psychomotor_skills?: Record<string, number>;
  house?: string;
  club?: string;
  age?: string;
  // Report-sheet extras (gender, dob, height, weight, classSize, ratedDomains,
  // checklistDomains, ...) — stored by the backend in results.extra_data.
  extra_data?: Record<string, unknown> | null;
  _source?: 'sheets_fallback';
}

const EXTRA_KEYS = [
  'gender', 'dob', 'height', 'weight', 'favColor', 'classSize', 'sessionAverage',
  'gradingScaleVariant', 'checklistDomains',
] as const;

/** Copies the report-sheet extras that are present on `data` into a plain object. */
function pickExtras(data: Partial<Result>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  EXTRA_KEYS.forEach((k) => {
    const v = (data as any)[k];
    if (v !== undefined) out[k] = v;
  });
  return out;
}

function mapResult(r: BackendResult): Result {
  const x = (r.extra_data || {}) as Record<string, any>;
  const out: Result = {
    $id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    admissionNumber: r.admission_number,
    class: r.class,
    term: r.term as Result['term'],
    session: r.session,
    resultType: r.result_type as Result['resultType'],
    subjects: r.subjects ?? [],
    totalScore: r.total_score,
    averageScore: typeof r.average_score === 'string' ? parseFloat(r.average_score) : r.average_score,
    overallGrade: r.overall_grade,
    position: r.position,
    teacherComment: r.teacher_comment,
    principalComment: r.principal_comment,
    published: r.published,
    pdfUrl: r.pdf_url,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    attendance: r.attendance,
    affectiveDomain: r.affective_domain,
    psychomotorSkills: r.psychomotor_skills,
    house: r.house,
    club: r.club,
    age: r.age,
    storageSource: r._source === 'sheets_fallback' ? 'sheets_fallback' : 'database',
  };
  EXTRA_KEYS.forEach((k) => {
    if (x[k] !== undefined && x[k] !== null) (out as any)[k] = x[k];
  });
  // Checklist marks are 1-5; older results were saved as E / S / N letters.
  if (out.checklistDomains) out.checklistDomains = normalizeChecklist(out.checklistDomains);
  return out;
}

/** A backend without `extra_data` silently drops the checklist; flag that so the UI can say so. */
function flagDropped(out: Result, r: BackendResult, sent: Partial<Result>): Result {
  const x = (r.extra_data || {}) as Record<string, any>;
  if (sent.checklistDomains?.length && !x.checklistDomains) out.extrasDropped = true;
  return out;
}

export const resultsService = {
  calculateGrade(score: number): { grade: string; remark: string } {
    // `min`-only match: fractional scores (e.g. 54.5) used to fall between bands and come out as F.
    const g = GRADING_SCALE.find((g) => score >= g.min);
    return g ? { grade: g.grade, remark: g.remark } : { grade: 'F', remark: 'Fail' };
  },

  /** Grade a single CAT (Notes + Assignment + Test, 20 marks max) against the 0-20 band scale. */
  calculateCATGrade(score: number): { grade: string; remark: string } {
    const g = CAT_GRADING_SCALE.find((g) => score >= g.min);
    return g ? { grade: g.grade, remark: g.remark } : { grade: 'F', remark: 'Fail' };
  },

  async createResult(data: Omit<Result, '$id' | 'createdAt' | 'updatedAt'>): Promise<Result> {
    const body = {
      studentId: data.studentId,
      studentName: data.studentName,
      admissionNumber: data.admissionNumber,
      class: data.class,
      term: data.term,
      session: data.session,
      resultType: data.resultType,
      subjects: data.subjects,
      teacherComment: data.teacherComment,
      principalComment: data.principalComment,
      attendance: data.attendance,
      affectiveDomain: data.affectiveDomain,
      psychomotorSkills: data.psychomotorSkills,
      house: data.house,
      club: data.club,
      age: data.age,
      extraData: pickExtras(data),
    };
    const res = await api.post<BackendResult>('/results', body);
    await clearByPrefix('results:');
    return flagDropped(mapResult(res), res, data);
  },

  async updateResult(resultId: string, data: Partial<Result>): Promise<Result> {
    const body: Record<string, unknown> = {};
    if (data.subjects !== undefined) body.subjects = data.subjects;
    if (data.teacherComment !== undefined) body.teacherComment = data.teacherComment;
    if (data.principalComment !== undefined) body.principalComment = data.principalComment;
    if (data.published !== undefined) body.published = data.published;
    if (data.attendance !== undefined) body.attendance = data.attendance;
    if (data.affectiveDomain !== undefined) body.affectiveDomain = data.affectiveDomain;
    if (data.psychomotorSkills !== undefined) body.psychomotorSkills = data.psychomotorSkills;
    if (data.house !== undefined) body.house = data.house;
    if (data.club !== undefined) body.club = data.club;
    if (data.age !== undefined) body.age = data.age;
    Object.assign(body, pickExtras(data));
    const res = await api.patch<BackendResult>(`/results/${resultId}`, body);
    await clearByPrefix('results:');
    return flagDropped(mapResult(res), res, data);
  },

  async publishResult(resultId: string): Promise<Result> {
    return this.updateResult(resultId, { published: true });
  },

  async unpublishResult(resultId: string): Promise<Result> {
    return this.updateResult(resultId, { published: false });
  },

  async getResultsByStudent(studentId: string): Promise<Result[]> {
    const key = `results:student:${studentId}`;
    try {
      const rows = await api.get<BackendResult[]>(`/results?studentId=${studentId}`);
      const mapped = rows.map(mapResult);
      await setEncrypted(key, mapped);
      return mapped;
    } catch (err) {
      const cached = await getDecrypted<Result[]>(key);
      if (cached) return cached;
      throw err;
    }
  },

  async getResultsByClass(className: string, term?: string, session?: string): Promise<Result[]> {
    let qs = `/results?class=${encodeURIComponent(className)}`;
    if (term) qs += `&term=${encodeURIComponent(term)}`;
    if (session) qs += `&session=${encodeURIComponent(session)}`;
    const key = `results:class:${className}:${term || ''}:${session || ''}`;
    try {
      const rows = await api.get<BackendResult[]>(qs);
      const mapped = rows.map(mapResult);
      await setEncrypted(key, mapped);
      return mapped;
    } catch (err) {
      const cached = await getDecrypted<Result[]>(key);
      if (cached) return cached;
      throw err;
    }
  },

  async getAllResults(): Promise<Result[]> {
    try {
      const rows = await api.get<BackendResult[]>('/results');
      const mapped = rows.map(mapResult);
      await setEncrypted(CACHE_KEY_ALL, mapped);
      return mapped;
    } catch (err) {
      const cached = await getDecrypted<Result[]>(CACHE_KEY_ALL);
      if (cached) return cached;
      throw err;
    }
  },

  async deleteResult(resultId: string): Promise<void> {
    await api.del(`/results/${resultId}`);
    await clearByPrefix('results:');
  },
};