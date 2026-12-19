"use client";

import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { studentsService } from "@/lib/services/students";
import { resultsService } from "@/lib/services/results";
import { sessionsService } from "@/lib/services/sessions";
import { classesService } from "@/lib/services/classes";
import { downloadResultPDF } from "@/lib/services/pdf-generator";
import { hydrateResultForPdf } from "@/lib/services/result-stats";
import { useAuthStore } from "@/lib/store/auth-store";
import { toast } from "sonner";
import {
  Plus, RefreshCw, Globe, EyeOff,
  Trash2, FileText, X, Download, Pencil,
} from "lucide-react";
import {
  Student, Result, Term, ResultType, Session,
  AFFECTIVE_TRAITS, PSYCHOMOTOR_SKILLS,
  HOUSE_OPTIONS, CLUB_OPTIONS, buildDefaultRatings,
  getSubjectsByCategory, getReportStyle, ReportStyle,
  ChecklistDomain, ChecklistMark, buildDefaultChecklist, CHECKLIST_MARK_KEY,
  RatedDomain, buildDefaultRatedDomains, NURSERY_RATING_KEY,
  GradingScaleVariant, MIDTERM_GRADING_SCALE, calculateGradeWithScale,
  scoreNurserySubject, NURSERY_MAX,
} from "@/lib/types";
import { EmptyState } from "@/components/shared/EmptyState";
import { getOrdinalSuffix } from "@/lib/utils";

interface AssessmentSubject {
  name: string;
  // CAT 1 / CAT 2 breakdown — Notes (5) + Assignment (5) + Test (10) = 20 max
  notes: number;
  assignment: number;
  test: number;
  // Examination breakdown — CAT 1 Total + CAT 2 Total (40 max) + Exam (60 max)
  // Nursery/Primary reuse cat1Total as a single "C.A." field (see UI below).
  cat1Total: number;
  cat2Total: number;
  examScore: number;
  // Midterm — 1st C.A. + 2nd C.A. (10 max each, 20 max total)
  midtermCA1: number;
  midtermCA2: number;
  score: number;
  grade: string;
  remark: string;
  // Nursery: what this row is marked out of (40 for CAT-only, 100 with an exam)
  obtainable?: number;
}

// Nursery rows can have different maximums (40 for CAT-only, 100 with an exam),
// so when every row carries one the overall average is the mean of percentages.
const averageOf = (subs: AssessmentSubject[]): number => {
  if (!subs.length) return 0;
  if (subs.every(s => (s.obtainable ?? 0) > 0)) {
    return subs.reduce((a, s) => a + ((s.score || 0) / (s.obtainable as number)) * 100, 0) / subs.length;
  }
  return subs.reduce((a, s) => a + (s.score || 0), 0) / subs.length;
};

const emptySubject = (name: string): AssessmentSubject => ({
  name, notes: 0, assignment: 0, test: 0,
  cat1Total: 0, cat2Total: 0, examScore: 0,
  midtermCA1: 0, midtermCA2: 0,
  score: 0, grade: '', remark: '',
});

// ─── Radio rating row ────────────────────────────────────────────────────────
function RatingRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <tr className="border-b last:border-0 hover:bg-muted/30">
      <td className="py-1.5 px-3 text-sm w-[55%]">{label}</td>
      {[5, 4, 3, 2, 1].map(n => (
        <td key={n} className="py-1.5 px-1 text-center w-[9%]">
          <input
            type="radio"
            name={`rating-${label}`}
            checked={value === n}
            onChange={() => onChange(n)}
            className="cursor-pointer accent-green-700"
          />
        </td>
      ))}
    </tr>
  );
}

// ─── Rating table ─────────────────────────────────────────────────────────────
function RatingTable({
  title,
  labels,
  values,
  onChange,
}: {
  title: string;
  labels: readonly string[];
  values: Record<string, number>;
  onChange: (label: string, v: number) => void;
}) {
  return (
    <div className="rounded-md border overflow-hidden mb-4">
      <div className="bg-green-900 text-white text-xs font-semibold px-3 py-2 uppercase tracking-wide">
        {title}
      </div>
      <table className="w-full">
        <thead>
          <tr className="bg-green-50 border-b text-xs font-semibold">
            <th className="text-left py-1.5 px-3 w-[55%]">Trait / Skill</th>
            {[5, 4, 3, 2, 1].map(n => <th key={n} className="text-center py-1.5 px-1 w-[9%]">{n}</th>)}
          </tr>
        </thead>
        <tbody>
          {labels.map(label => (
            <RatingRow
              key={label}
              label={label}
              value={values[label] ?? 3}
              onChange={v => onChange(label, v)}
            />
          ))}
        </tbody>
      </table>
      <div className="bg-muted/30 text-xs text-muted-foreground px-3 py-1.5">
        5 = Excellent · 4 = High · 3 = Acceptable · 2 = Minimal · 1 = No regard
      </div>
    </div>
  );
}

// ─── Preschool checklist editor (E / S / N per item) ───────────────────────────
function ChecklistEditor({
  domains,
  onChange,
}: {
  domains: ChecklistDomain[];
  onChange: (domains: ChecklistDomain[]) => void;
}) {
  const setMark = (domainIdx: number, itemIdx: number, mark: ChecklistMark) => {
    const next = domains.map((d, di) => {
      if (di !== domainIdx) return d;
      return { ...d, items: d.items.map((it, ii) => (ii === itemIdx ? { ...it, mark } : it)) };
    });
    onChange(next);
  };

  return (
    <div className="space-y-4">
      {domains.map((domain, di) => (
        <div key={domain.title} className="rounded-md border overflow-hidden">
          <div className="bg-green-900 text-white text-xs font-semibold px-3 py-2 uppercase tracking-wide">
            {domain.title}
          </div>
          <table className="w-full text-sm">
            <tbody>
              {domain.items.map((item, ii) => (
                <tr key={item.label} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="py-1.5 px-3 w-[70%]">{item.label}</td>
                  {(['E', 'S', 'N'] as ChecklistMark[]).map((m) => (
                    <td key={m} className="py-1.5 px-1 text-center w-[10%]">
                      <button
                        type="button"
                        onClick={() => setMark(di, ii, m)}
                        className={`h-6 w-6 rounded-full text-xs font-bold border transition-colors ${
                          item.mark === m
                            ? 'bg-green-800 text-white border-green-800'
                            : 'bg-background text-muted-foreground border-input hover:bg-muted'
                        }`}
                      >
                        {m}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="text-xs text-muted-foreground px-1">
        {Object.entries(CHECKLIST_MARK_KEY).map(([k, v]) => `${k} = ${v}`).join('   ·   ')}
      </p>
    </div>
  );
}

// ─── Nursery rated-domain editor (4-3-2-1 per item) ────────────────────────────
function RatedDomainEditor({
  domains,
  onChange,
}: {
  domains: RatedDomain[];
  onChange: (domains: RatedDomain[]) => void;
}) {
  const setRating = (domainIdx: number, itemIdx: number, rating: number) => {
    const next = domains.map((d, di) => {
      if (di !== domainIdx) return d;
      return { ...d, items: d.items.map((it, ii) => (ii === itemIdx ? { ...it, rating } : it)) };
    });
    onChange(next);
  };

  return (
    <div className="space-y-4">
      {domains.map((domain, di) => (
        <div key={domain.title} className="rounded-md border overflow-hidden">
          <div className="bg-green-900 text-white text-xs font-semibold px-3 py-2 uppercase tracking-wide flex justify-between">
            <span>{domain.title}</span>
            <span className="flex gap-3">{[4, 3, 2, 1].map((n) => <span key={n} className="w-4 text-center">{n}</span>)}</span>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {domain.items.map((item, ii) => (
                <tr key={item.label} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="py-1.5 px-3 w-[64%]">{item.label}</td>
                  {[4, 3, 2, 1].map((n) => (
                    <td key={n} className="py-1.5 px-1 text-center w-[9%]">
                      <input
                        type="radio"
                        name={`${domain.title}-${item.label}`}
                        checked={item.rating === n}
                        onChange={() => setRating(di, ii, n)}
                        className="cursor-pointer accent-green-700"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="text-xs text-muted-foreground px-1">{NURSERY_RATING_KEY.join('   ·   ')}</p>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function TeacherResultsPage() {
  const { user } = useAuthStore();
  const [students, setStudents] = useState<Student[]>([]);
  const [myResults, setMyResults] = useState<Result[]>([]);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedResult, setSelectedResult] = useState<Result | null>(null);
  // When set, the dialog edits this existing result instead of creating a new one.
  const [editingResult, setEditingResult] = useState<Result | null>(null);
  const [activeTab, setActiveTab] = useState("student");
  const [newSubjectName, setNewSubjectName] = useState("");

  // Form state
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [formData, setFormData] = useState({
    term: "First" as Term,
    resultType: "CAT1" as ResultType,
    teacherComment: "",
    principalComment: "",
    house: "",
    club: "",
    age: "",
    gender: "",
    dob: "",
    height: "",
    weight: "",
    favColor: "",
    classSize: "",
    gradingScaleVariant: "waec" as GradingScaleVariant,
  });
  const [attendance, setAttendance] = useState({ opened: 140, present: 0, absent: 0 });
  const [affective, setAffective] = useState<Record<string, number>>(buildDefaultRatings(AFFECTIVE_TRAITS));
  const [psychomotor, setPsychomotor] = useState<Record<string, number>>(buildDefaultRatings(PSYCHOMOTOR_SKILLS));
  const [subjects, setSubjects] = useState<AssessmentSubject[]>([]);
  const [checklistDomains, setChecklistDomains] = useState<ChecklistDomain[]>(buildDefaultChecklist());
  const [ratedDomains, setRatedDomains] = useState<RatedDomain[]>(buildDefaultRatedDomains());

  // Which report-sheet layout this result will render as — drives which
  // fields/tabs are shown below (see getReportStyle in lib/types).
  const reportStyle: ReportStyle = getReportStyle(selectedStudent?.class || '', formData.resultType);
  const isMidterm = formData.resultType === 'Midterm';
  // Nursery/Primary record a CAT as ONE test out of 40 (stored in cat1Total)
  // instead of Notes (5) + Assignment (5) + Test (10).
  const isDirectCAT = reportStyle === 'primary'
    && (formData.resultType === 'CAT1' || formData.resultType === 'CAT2');
  // Nursery has its own scored layout: Notes (10) + Assignment (10) + CAT (20) = C.A. (40),
  // plus Exam (60), all on one row — see scoreNurserySubject in lib/types.
  const isNursery = reportStyle === 'nursery' && !isMidterm;

  const LOCAL_STUDENTS_KEY = "system_students_backup";
  const LOCAL_CLASSES_KEY  = "system_classes_subjects_backup";

  // ── Fetch data ──────────────────────────────────────────────────────────────
  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [classes, session] = await Promise.all([
        classesService.getClassesByTeacher(user.$id).catch(() => []),
        sessionsService.getActiveSession().catch(() => null),
      ]);
      setActiveSession(session);

      // Remote students
      let remoteStudents: Student[] = [];
      for (const cls of classes) {
        const s = await studentsService.getStudentsByClass(cls.name).catch(() => []);
        remoteStudents.push(...s);
      }

      // Merge with local cache — excluding any "local_<timestamp>" placeholder
      // students that never actually made it to the database (see
      // teacher/students/page.tsx). Those have no real UUID, so Postgres
      // rejects any result saved against them.
      const local: Student[] = JSON.parse(localStorage.getItem(LOCAL_STUDENTS_KEY) || '[]')
        .filter((s: Student) => !s.$id.startsWith('local_'));
      const merged = [...remoteStudents, ...local];
      const unique = merged.filter((s, i, arr) => arr.findIndex(x => x.$id === s.$id) === i);
      setStudents(unique);

      const all = await resultsService.getAllResults().catch(() => []);
      setMyResults(all.filter((r: any) => r.createdBy === user.$id));
    } catch {
      const local: Student[] = JSON.parse(localStorage.getItem(LOCAL_STUDENTS_KEY) || '[]')
        .filter((s: Student) => !s.$id.startsWith('local_'));
      setStudents(local);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [user]);

  // ── Student selection ───────────────────────────────────────────────────────
  const handleStudentSelect = (studentId: string) => {
    const student = students.find(s => s.$id === studentId);
    if (!student) return;
    setSelectedStudent(student);

    // Resolve subjects: class config → fallback
    let subjectNames: string[] = [];
    try {
      const stored = JSON.parse(localStorage.getItem(LOCAL_CLASSES_KEY) || '[]');
      const match = stored.find((c: any) => c.name === student.class);
      if (match?.subjects?.length) subjectNames = match.subjects;
    } catch { /* ignore */ }
    if (!subjectNames.length) subjectNames = getSubjectsByCategory(student.class);

    setSubjects(subjectNames.map(name => emptySubject(name)));
  };

  // Per-field max marks for each breakdown field
  const FIELD_MAX: Record<string, number> = {
    notes: isNursery ? NURSERY_MAX.notes : 5,
    assignment: isNursery ? NURSERY_MAX.assignment : 5,
    test: isNursery ? NURSERY_MAX.test : 10,
    cat1Total: reportStyle === 'primary' ? 40 : 20,
    cat2Total: 20, examScore: 60,
    midtermCA1: 10, midtermCA2: 10,
  };

  // ── Score change ────────────────────────────────────────────────────────────
  const handleScoreChange = (
    index: number,
    field: 'notes' | 'assignment' | 'test' | 'cat1Total' | 'cat2Total' | 'examScore' | 'midtermCA1' | 'midtermCA2',
    raw: string,
  ) => {
    const max = FIELD_MAX[field];
    const val = Math.min(max, Math.max(0, parseFloat(raw) || 0));
    const updated = [...subjects];
    updated[index] = { ...updated[index], [field]: val };
    const s = updated[index];

    if (isNursery) {
      const n = scoreNurserySubject(s, formData.resultType);
      s.cat1Total = n.cat1Total; s.score = n.score; s.obtainable = n.obtainable;
      s.grade = n.grade; s.remark = n.remark;
    } else if (formData.resultType === 'Midterm') {
      // Raw 1st + 2nd C.A. out of 20, graded against the 0-100 percentage
      // band scale (Image 9) by converting to a percentage first.
      const total = Math.min(20, s.midtermCA1 + s.midtermCA2);
      s.score = total;
      const pct = (total / 20) * 100;
      const gradeInfo = calculateGradeWithScale(pct, MIDTERM_GRADING_SCALE);
      s.grade = gradeInfo.grade;
      s.remark = gradeInfo.remark;
    } else if (formData.resultType === 'Examination') {
      // Nursery/Primary only ever fill cat1Total (as a single C.A. field,
      // max 40) + examScore; JSS/SS may use cat1Total+cat2Total (20 each).
      const total = Math.min(100, s.cat1Total + s.cat2Total + s.examScore);
      s.score = total;
      const gradeInfo = resultsService.calculateGrade(total);
      s.grade = gradeInfo.grade;
      s.remark = gradeInfo.remark;
    } else {
      // CAT1 or CAT2
      if (isDirectCAT) {
        // Nursery/Primary: one test out of 40, graded as a percentage.
        const total = Math.min(40, s.cat1Total);
        s.score = total;
        const gradeInfo = resultsService.calculateGrade((total / 40) * 100);
        s.grade = gradeInfo.grade;
        s.remark = gradeInfo.remark;
      } else {
        const total = Math.min(20, s.notes + s.assignment + s.test);
        s.score = total;
        const gradeInfo = resultsService.calculateCATGrade(total);
        s.grade = gradeInfo.grade;
        s.remark = gradeInfo.remark;
      }
    }
    setSubjects(updated);
  };

  // ── Add / remove custom subject ─────────────────────────────────────────────
  const addSubject = () => {
    const name = newSubjectName.trim();
    if (!name) { toast.error('Enter a subject name'); return; }
    if (subjects.some(s => s.name.toLowerCase() === name.toLowerCase())) {
      toast.error('Subject already added'); return;
    }
    setSubjects([...subjects, emptySubject(name)]);
    setNewSubjectName('');
  };

  const removeSubject = (index: number) => setSubjects(subjects.filter((_, i) => i !== index));

  // ── Edit an existing result ─────────────────────────────────────────────────
  const openEdit = (r: Result) => {
    const student: Student = students.find(s => s.$id === r.studentId) ?? ({
      $id: r.studentId, name: r.studentName, admissionNumber: r.admissionNumber, class: r.class,
    } as unknown as Student);
    const style = getReportStyle(r.class, r.resultType);
    const direct = style === 'primary' && (r.resultType === 'CAT1' || r.resultType === 'CAT2');
    const isNur = style === 'nursery' && r.resultType !== 'Midterm';
    setEditingResult(r);
    setSelectedStudent(student);
    setFormData(f => ({
      ...f,
      term: r.term, resultType: r.resultType,
      teacherComment: r.teacherComment || '', principalComment: r.principalComment || '',
      house: r.house || '', club: r.club || '', age: r.age || '',
      gender: r.gender || '', dob: r.dob || '', height: r.height || '', weight: r.weight || '',
      favColor: r.favColor || '', classSize: r.classSize || '',
      gradingScaleVariant: (r.gradingScaleVariant as GradingScaleVariant) || 'waec',
    }));
    if (r.attendance) setAttendance(r.attendance);
    setAffective({ ...buildDefaultRatings(AFFECTIVE_TRAITS), ...(r.affectiveDomain || {}) });
    setPsychomotor({ ...buildDefaultRatings(PSYCHOMOTOR_SKILLS), ...(r.psychomotorSkills || {}) });
    if (r.checklistDomains) setChecklistDomains(r.checklistDomains);
    if (r.ratedDomains) setRatedDomains(r.ratedDomains);
    setSubjects((r.subjects || []).map((sub: any) => {
      const base = { ...emptySubject(sub.name), ...sub } as AssessmentSubject;
      // Older Nursery/Primary CATs were saved as Notes+Assignment+Test; carry the
      // saved total into the single 40-mark test field so it can be corrected.
      if (direct && !base.cat1Total && base.score) base.cat1Total = Math.min(40, base.score);
      if (isNur) {
        const n = scoreNurserySubject(base, r.resultType);
        base.cat1Total = n.cat1Total; base.score = n.score; base.obtainable = n.obtainable;
        base.grade = n.grade; base.remark = n.remark;
      }
      return base;
    }));
    setActiveTab('scores');
    setDialogOpen(true);
  };

  // ── Save result ─────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!selectedStudent || !user || !activeSession) {
      toast.error('Select a student and ensure an active session exists');
      return;
    }
    const isChecklistOnly = reportStyle === 'preschool' && !isMidterm;
    if (!isChecklistOnly && !subjects.length) { toast.error('Add at least one subject'); return; }

    setSaving(true);

    // Dynamically calculate averages and grades to prevent crashes during PDF generation.
    // Midterm scores are stored raw (out of 20 per subject) but graded/averaged as a
    // percentage, to match the 0-100 band Midterm grading scale (Image 9).
    let calculatedTotalScore = 0;
    let calculatedAvgScore = 0;
    let overallGrade = '';
    if (!isChecklistOnly) {
      calculatedTotalScore = subjects.reduce((s, sub) => s + (sub.score || 0), 0);
      if (isMidterm) {
        calculatedAvgScore = subjects.length ? (calculatedTotalScore / (subjects.length * 20)) * 100 : 0;
        overallGrade = calculateGradeWithScale(calculatedAvgScore, MIDTERM_GRADING_SCALE).grade;
      } else {
        calculatedAvgScore = averageOf(subjects);
        overallGrade = resultsService.calculateGrade(calculatedAvgScore).grade;
      }
    }

    try {
      if (editingResult) {
        await resultsService.updateResult(editingResult.$id, {
          subjects:          isChecklistOnly ? [] : subjects,
          teacherComment:    formData.teacherComment,
          attendance,
          affectiveDomain:   reportStyle === 'nursery' || isChecklistOnly ? undefined : affective,
          psychomotorSkills: reportStyle === 'nursery' || isChecklistOnly ? undefined : psychomotor,
          house:             formData.house,
          club:              formData.club,
          age:               formData.age,
          gender:            formData.gender,
          dob:               formData.dob,
          height:            formData.height,
          weight:            formData.weight,
          favColor:          formData.favColor,
          classSize:         formData.classSize,
          checklistDomains:  isChecklistOnly ? checklistDomains : undefined,
          ratedDomains:      reportStyle === 'nursery' && !isMidterm ? ratedDomains : undefined,
        });
        toast.success('Result updated successfully');
        setDialogOpen(false);
        resetForm();
        fetchData();
        return;
      }
      const saved = await resultsService.createResult({
        studentId:       selectedStudent.$id,
        studentName:     selectedStudent.name,
        admissionNumber: selectedStudent.admissionNumber,
        class:           selectedStudent.class,
        term:            formData.term,
        session:         activeSession.year,
        resultType:      formData.resultType,
        subjects:        isChecklistOnly ? [] : subjects,
        totalScore:      calculatedTotalScore,
        averageScore:    calculatedAvgScore,
        overallGrade,
        teacherComment:  formData.teacherComment,
        published:       false,
        createdBy:       user.$id,
        attendance,
        affectiveDomain: reportStyle === 'nursery' || isChecklistOnly ? undefined : affective,
        psychomotorSkills: reportStyle === 'nursery' || isChecklistOnly ? undefined : psychomotor,
        house:           formData.house,
        club:            formData.club,
        age:             formData.age,
        gender:          formData.gender,
        dob:             formData.dob,
        height:          formData.height,
        weight:          formData.weight,
        favColor:        formData.favColor,
        classSize:       formData.classSize,
        gradingScaleVariant: reportStyle === 'standard' ? formData.gradingScaleVariant : undefined,
        checklistDomains: isChecklistOnly ? checklistDomains : undefined,
        ratedDomains:    reportStyle === 'nursery' && !isMidterm ? ratedDomains : undefined,
      });
      if (saved.storageSource === 'sheets_fallback') {
        toast.warning('Result saved to backup storage — the main database is full. It will still show up everywhere as normal.');
      } else {
        toast.success('Result saved successfully');
      }
      setDialogOpen(false);
      resetForm();
      fetchData();
    } catch (e: any) {
      toast.error(e.message || 'Failed to save result');
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setEditingResult(null);
    setSelectedStudent(null);
    setFormData({
      term: 'First', resultType: 'CAT1', teacherComment: '', principalComment: '',
      house: '', club: '', age: '', gender: '', dob: '', height: '', weight: '',
      favColor: '', classSize: '', gradingScaleVariant: 'waec',
    });
    setAttendance({ opened: 140, present: 0, absent: 0 });
    setAffective(buildDefaultRatings(AFFECTIVE_TRAITS));
    setPsychomotor(buildDefaultRatings(PSYCHOMOTOR_SKILLS));
    setSubjects([]);
    setChecklistDomains(buildDefaultChecklist());
    setRatedDomains(buildDefaultRatedDomains());
    setNewSubjectName('');
    setActiveTab('student');
  };

  // ── Publish toggle ──────────────────────────────────────────────────────────
  const handlePublishToggle = async (result: Result) => {
    try {
      if (result.published) {
        await resultsService.unpublishResult(result.$id);
        toast.success('Result unpublished');
      } else {
        await resultsService.publishResult(result.$id);
        toast.success('Result published — visible to parents');
      }
      fetchData();
    } catch (e: any) {
      toast.error(e.message || 'Failed to update result');
    }
  };

  // ── Delete ──────────────────────────────────────────────────────────────────
  const handleDeleteConfirm = async () => {
    if (!selectedResult) return;
    try {
      await resultsService.deleteResult(selectedResult.$id);
      toast.success('Result deleted');
      setDeleteDialogOpen(false);
      setSelectedResult(null);
      fetchData();
    } catch (e: any) {
      toast.error(e.message || 'Failed to delete');
    }
  };

  // ── Download PDF ────────────────────────────────────────────────────────────
      const handleDownload = async (result: Result) => {
     setDownloading(result.$id);
     try {
       const hydrated = await hydrateResultForPdf(result);
       await downloadResultPDF(hydrated);
       toast.success("PDF downloaded");
     } catch (e: any) {
       console.error("PDF error:", e);
       toast.error(e?.message || "Failed to generate PDF");
     } finally {
       setDownloading(null);
     }
  };

  // ── Computed totals ─────────────────────────────────────────────────────────
  const totalScore = subjects.reduce((s, sub) => s + (sub.score || 0), 0);
  const avgScore = subjects.length > 0 ? averageOf(subjects).toFixed(1) : '0.0';

  if (!loading && !activeSession) {
    return (
      <DashboardLayout role="teacher">
        <Card>
          <CardContent className="py-12">
            <EmptyState
              icon={FileText}
              title="No Active Session"
              description="Ask the administrator to activate an academic session"
            />
          </CardContent>
        </Card>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout role="teacher">
      <div className="space-y-6">
        {/* ── Header ── */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Results</h1>
            <p className="text-muted-foreground text-sm">
              {activeSession ? `Session: ${activeSession.year}` : 'Loading…'}
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={fetchData} variant="outline" size="sm" disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>

            {/* ── Create result dialog ── */}
            <Dialog open={dialogOpen} onOpenChange={open => { setDialogOpen(open); if (!open) resetForm(); }}>
              <DialogTrigger asChild>
                <Button disabled={!activeSession}>
                  <Plus className="mr-2 h-4 w-4" /> Create Result
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{editingResult ? 'Edit Result' : 'Create New Result'}</DialogTitle>
                  <DialogDescription>
                    {editingResult ? `Correct this result — ${editingResult.studentName}, ${editingResult.term} term ${editingResult.resultType}` : `Fill in all tabs — Session: ${activeSession?.year}`}
                  </DialogDescription>
                </DialogHeader>

                <Tabs value={activeTab} onValueChange={setActiveTab}>
                  <TabsList className="grid w-full grid-cols-4">
                    <TabsTrigger value="student">1. Student</TabsTrigger>
                    <TabsTrigger value="scores"   disabled={!selectedStudent}>2. Scores</TabsTrigger>
                    <TabsTrigger value="report"   disabled={!selectedStudent}>3. Report</TabsTrigger>
                    <TabsTrigger value="comments" disabled={!selectedStudent}>4. Comments</TabsTrigger>
                  </TabsList>

                  {/* ── Tab 1: Student info ── */}
                  <TabsContent value="student" className="space-y-4 pt-4">
                    <div className="space-y-2">
                      <Label>Select Student *</Label>
                      <Select value={selectedStudent?.$id || ''} onValueChange={handleStudentSelect} disabled={!!editingResult}>
                        <SelectTrigger>
                          <SelectValue placeholder="Choose a student" />
                        </SelectTrigger>
                        <SelectContent>
                          {students.map(s => (
                            <SelectItem key={s.$id} value={s.$id}>
                              {s.name} ({s.admissionNumber}) — {s.class}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {selectedStudent && (
                      <>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label>Term *</Label>
                            <Select value={formData.term} disabled={!!editingResult} onValueChange={v => setFormData(f => ({ ...f, term: v as Term }))}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="First">First Term</SelectItem>
                                <SelectItem value="Second">Second Term</SelectItem>
                                <SelectItem value="Third">Third Term</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label>Result Type *</Label>
                            <Select
                              value={formData.resultType}
                              disabled={!!editingResult}
                              onValueChange={v => {
                                const type = v as ResultType;
                                setFormData(f => ({ ...f, resultType: type }));
                                setSubjects(prev => prev.map(s => {
                                  if (reportStyle === 'nursery' && type !== 'Midterm') {
                                    const n = scoreNurserySubject(s, type);
                                    return { ...s, cat1Total: n.cat1Total, score: n.score, obtainable: n.obtainable, grade: n.grade, remark: n.remark };
                                  }
                                  if (type === 'Midterm') {
                                    const total = Math.min(20, s.midtermCA1 + s.midtermCA2);
                                    const g = calculateGradeWithScale((total / 20) * 100, MIDTERM_GRADING_SCALE);
                                    return { ...s, score: total, grade: g.grade, remark: g.remark };
                                  }
                                  if (type === 'Examination') {
                                    const total = Math.min(100, s.cat1Total + s.cat2Total + s.examScore);
                                    const g = resultsService.calculateGrade(total);
                                    return { ...s, score: total, grade: g.grade, remark: g.remark };
                                  }
                                  const direct = reportStyle === 'primary';
                                  if (direct) {
                                    const total = Math.min(40, s.cat1Total);
                                    const g = resultsService.calculateGrade((total / 40) * 100);
                                    return { ...s, score: total, grade: g.grade, remark: g.remark };
                                  }
                                  const total = Math.min(20, s.notes + s.assignment + s.test);
                                  const g = resultsService.calculateCATGrade(total);
                                  return { ...s, score: total, grade: g.grade, remark: g.remark };
                                }));
                              }}
                            >
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="CAT1">CAT 1</SelectItem>
                                <SelectItem value="CAT2">CAT 2</SelectItem>
                                <SelectItem value="Examination">Examination (Term Result)</SelectItem>
                                <SelectItem value="Midterm">Midterm</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-4">
                          <div className="space-y-2">
                            <Label>Age</Label>
                            <Input
                              placeholder={reportStyle === 'nursery' || reportStyle === 'preschool' ? 'e.g. 4 yrs 2 mths' : "e.g. 12yrs 5'"}
                              value={formData.age}
                              onChange={e => setFormData(f => ({ ...f, age: e.target.value }))}
                            />
                          </div>
                          {reportStyle !== 'nursery' && reportStyle !== 'preschool' && (<>
                          <div className="space-y-2">
                            <Label>House</Label>
                            <Select value={formData.house} onValueChange={v => setFormData(f => ({ ...f, house: v }))}>
                              <SelectTrigger><SelectValue placeholder="Select house" /></SelectTrigger>
                              <SelectContent>
                                {HOUSE_OPTIONS.map(h => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label>Club / Society</Label>
                            <Select value={formData.club} onValueChange={v => setFormData(f => ({ ...f, club: v }))}>
                              <SelectTrigger><SelectValue placeholder="Select club" /></SelectTrigger>
                              <SelectContent>
                                {CLUB_OPTIONS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          </>)}
                        </div>

                        {/* Bio fields used by the printed report sheet — which ones show
                            up on the PDF depends on the class category (see Images 1-9) */}
                        <div className="grid grid-cols-3 gap-4">
                          <div className="space-y-2">
                            <Label>Gender</Label>
                            <Select value={formData.gender} onValueChange={v => setFormData(f => ({ ...f, gender: v }))}>
                              <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Male">Male</SelectItem>
                                <SelectItem value="Female">Female</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label>Date of Birth</Label>
                            <Input
                              type="date"
                              value={formData.dob}
                              onChange={e => setFormData(f => ({ ...f, dob: e.target.value }))}
                            />
                          </div>
                          {(reportStyle === 'preschool' || reportStyle === 'nursery') && (
                            <div className="space-y-2">
                              <Label>Class Size</Label>
                              <Input
                                placeholder="e.g. 10"
                                value={formData.classSize}
                                onChange={e => setFormData(f => ({ ...f, classSize: e.target.value }))}
                              />
                            </div>
                          )}
                          {(reportStyle === 'preschool' || reportStyle === 'nursery' || reportStyle === 'primary' || reportStyle === 'standard') && (
                            <>
                              <div className="space-y-2">
                                <Label>Height</Label>
                                <Input
                                  placeholder="e.g. 76.0 cm"
                                  value={formData.height}
                                  onChange={e => setFormData(f => ({ ...f, height: e.target.value }))}
                                />
                              </div>
                              <div className="space-y-2">
                                <Label>Weight</Label>
                                <Input
                                  placeholder="e.g. 25.0 kg"
                                  value={formData.weight}
                                  onChange={e => setFormData(f => ({ ...f, weight: e.target.value }))}
                                />
                              </div>
                            </>
                          )}
                          {(reportStyle === 'primary' || reportStyle === 'standard') && (
                            <div className="space-y-2">
                              <Label>Favourite Colour</Label>
                              <Input
                                placeholder="e.g. Lilac"
                                value={formData.favColor}
                                onChange={e => setFormData(f => ({ ...f, favColor: e.target.value }))}
                              />
                            </div>
                          )}
                          {reportStyle === 'standard' && !isMidterm && (
                            <div className="space-y-2">
                              <Label>Grading Scale</Label>
                              <Select
                                value={formData.gradingScaleVariant}
                                onValueChange={v => setFormData(f => ({ ...f, gradingScaleVariant: v as GradingScaleVariant }))}
                              >
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="waec">Standard (A–F)</SelectItem>
                                  <SelectItem value="genius">Genius Scale (A1–F9)</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                        </div>

                        <div className="flex justify-end pt-2">
                          <Button onClick={() => setActiveTab('scores')}>
                            Next: {reportStyle === 'preschool' && !isMidterm ? 'Skills Checklist' : 'Enter Scores'} →
                          </Button>
                        </div>
                      </>
                    )}
                  </TabsContent>

                  {/* ── Tab 2: Scores ── */}
                  <TabsContent value="scores" className="space-y-4 pt-4">
                    {reportStyle === 'preschool' && !isMidterm ? (
                      /* ── Pre-School: E/S/N skills checklist, no numeric scores (Image 1) ── */
                      <>
                        <p className="text-xs text-muted-foreground -mt-1">
                          Tick E (Excellent), S (Satisfactory) or N (Needs Improvement) for each skill.
                        </p>
                        <ChecklistEditor domains={checklistDomains} onChange={setChecklistDomains} />
                        <div className="flex justify-between pt-2">
                          <Button variant="outline" onClick={() => setActiveTab('student')}>← Back</Button>
                          <Button onClick={() => setActiveTab('report')}>Next: Report Details →</Button>
                        </div>
                      </>
                    ) : (
                      <>
                        {/* Add subject */}
                        <div className="flex gap-2 items-end bg-muted/30 p-3 rounded-lg border">
                          <div className="space-y-1 flex-1">
                            <Label className="text-xs">Add Subject</Label>
                            <Input
                              placeholder="e.g. Basic Science"
                              value={newSubjectName}
                              onChange={e => setNewSubjectName(e.target.value)}
                              onKeyDown={e => e.key === 'Enter' && addSubject()}
                            />
                          </div>
                          <Button type="button" variant="secondary" onClick={addSubject}>
                            <Plus className="h-4 w-4 mr-1" /> Add
                          </Button>
                        </div>

                        <p className="text-xs text-muted-foreground -mt-1">
                          {isMidterm
                            ? 'Enter 1st C.A. (max 10) + 2nd C.A. (max 10) for each subject. Total = 20, graded as a percentage.'
                            : isNursery
                              ? (formData.resultType === 'Examination'
                                  ? 'Nursery term result: Notes (max 10) + Assignment (max 10) + CAT (max 20) = C.A. (40), plus Exam (max 60). Total = 100.'
                                  : 'Nursery: Notes (max 10) + Assignment (max 10) + CAT (max 20) = 40. Enter the Exam score (max 60) once exams are written — the total then becomes out of 100.')
                            : formData.resultType === 'Examination'
                              ? (reportStyle === 'primary'
                                  ? 'Enter each subject\u2019s C.A. (max 40) and Exam score (max 60). Total = 100.'
                                  : 'Enter each subject\u2019s CAT 1 Total (max 20) + CAT 2 Total (max 20) — together max 40 — and Exam score (max 60). Total = 100.')
                              : isDirectCAT
                                ? `Enter each subject's ${formData.resultType === 'CAT1' ? 'CAT 1' : 'CAT 2'} test score directly (max 40). Total = 40.`
                                : `Enter ${formData.resultType === 'CAT1' ? 'CAT 1' : 'CAT 2'} scores — Notes (max 5) + Assignment (max 5) + Test (max 10). Total = 20.`}
                        </p>

                        {/* Score table */}
                        <div className="rounded-md border overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="min-w-[140px]">Subject</TableHead>
                                {isMidterm ? (
                                  <>
                                    <TableHead className="w-[90px] text-center">1st C.A.<br /><span className="text-xs text-muted-foreground">(max 10)</span></TableHead>
                                    <TableHead className="w-[90px] text-center">2nd C.A.<br /><span className="text-xs text-muted-foreground">(max 10)</span></TableHead>
                                  </>
                                ) : isNursery ? (
                                  <>
                                    <TableHead className="w-[80px] text-center">Notes<br /><span className="text-xs text-muted-foreground">(max 10)</span></TableHead>
                                    <TableHead className="w-[90px] text-center">Assignment<br /><span className="text-xs text-muted-foreground">(max 10)</span></TableHead>
                                    <TableHead className="w-[80px] text-center">CAT<br /><span className="text-xs text-muted-foreground">(max 20)</span></TableHead>
                                    <TableHead className="w-[70px] text-center">C.A.<br /><span className="text-xs text-muted-foreground">(40)</span></TableHead>
                                    <TableHead className="w-[80px] text-center">Exam<br /><span className="text-xs text-muted-foreground">(max 60)</span></TableHead>
                                  </>
                                ) : formData.resultType === 'Examination' ? (
                                  reportStyle === 'primary' ? (
                                    <>
                                      <TableHead className="w-[90px] text-center">C.A.<br /><span className="text-xs text-muted-foreground">(max 40)</span></TableHead>
                                      <TableHead className="w-[80px] text-center">Exam<br /><span className="text-xs text-muted-foreground">(max 60)</span></TableHead>
                                    </>
                                  ) : (
                                    <>
                                      <TableHead className="w-[90px] text-center">CAT 1 Total<br /><span className="text-xs text-muted-foreground">(max 20)</span></TableHead>
                                      <TableHead className="w-[90px] text-center">CAT 2 Total<br /><span className="text-xs text-muted-foreground">(max 20)</span></TableHead>
                                      <TableHead className="w-[80px] text-center">Exam<br /><span className="text-xs text-muted-foreground">(max 60)</span></TableHead>
                                    </>
                                  )
                                ) : isDirectCAT ? (
                                  <TableHead className="w-[110px] text-center">Test<br /><span className="text-xs text-muted-foreground">(max 40)</span></TableHead>
                                ) : (
                                  <>
                                    <TableHead className="w-[80px] text-center">Notes<br /><span className="text-xs text-muted-foreground">(max 5)</span></TableHead>
                                    <TableHead className="w-[90px] text-center">Assignment<br /><span className="text-xs text-muted-foreground">(max 5)</span></TableHead>
                                    <TableHead className="w-[80px] text-center">Test<br /><span className="text-xs text-muted-foreground">(max 10)</span></TableHead>
                                  </>
                                )}
                                <TableHead className="w-[72px] text-center font-bold bg-muted/50">Total</TableHead>
                                <TableHead className="w-[60px] text-center">Grade</TableHead>
                                <TableHead className="min-w-[100px]">Remark</TableHead>
                                <TableHead className="w-[44px]" />
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {subjects.map((s, i) => (
                                <TableRow key={`${s.name}-${i}`}>
                                  <TableCell className="font-medium text-sm">{s.name}</TableCell>
                                  {isMidterm ? (
                                    <>
                                      <TableCell>
                                        <Input type="number" min="0" max="10" className="h-8 text-center"
                                          value={s.midtermCA1 || ''} onChange={e => handleScoreChange(i, 'midtermCA1', e.target.value)} />
                                      </TableCell>
                                      <TableCell>
                                        <Input type="number" min="0" max="10" className="h-8 text-center"
                                          value={s.midtermCA2 || ''} onChange={e => handleScoreChange(i, 'midtermCA2', e.target.value)} />
                                      </TableCell>
                                    </>
                                  ) : isNursery ? (
                                    <>
                                      <TableCell>
                                        <Input type="number" min="0" max="10" className="h-8 text-center"
                                          value={s.notes || ''} onChange={e => handleScoreChange(i, 'notes', e.target.value)} />
                                      </TableCell>
                                      <TableCell>
                                        <Input type="number" min="0" max="10" className="h-8 text-center"
                                          value={s.assignment || ''} onChange={e => handleScoreChange(i, 'assignment', e.target.value)} />
                                      </TableCell>
                                      <TableCell>
                                        <Input type="number" min="0" max="20" className="h-8 text-center"
                                          value={s.test || ''} onChange={e => handleScoreChange(i, 'test', e.target.value)} />
                                      </TableCell>
                                      <TableCell className="text-center font-semibold bg-muted/20">{s.cat1Total || 0}</TableCell>
                                      <TableCell>
                                        <Input type="number" min="0" max="60" className="h-8 text-center"
                                          value={s.examScore || ''} onChange={e => handleScoreChange(i, 'examScore', e.target.value)} />
                                      </TableCell>
                                    </>
                                  ) : formData.resultType === 'Examination' ? (
                                    reportStyle === 'primary' ? (
                                      <>
                                        <TableCell>
                                          <Input type="number" min="0" max="40" className="h-8 text-center"
                                            value={s.cat1Total || ''} onChange={e => handleScoreChange(i, 'cat1Total', e.target.value)} />
                                        </TableCell>
                                        <TableCell>
                                          <Input type="number" min="0" max="60" className="h-8 text-center"
                                            value={s.examScore || ''} onChange={e => handleScoreChange(i, 'examScore', e.target.value)} />
                                        </TableCell>
                                      </>
                                    ) : (
                                      <>
                                        <TableCell>
                                          <Input type="number" min="0" max="20" className="h-8 text-center"
                                            value={s.cat1Total || ''} onChange={e => handleScoreChange(i, 'cat1Total', e.target.value)} />
                                        </TableCell>
                                        <TableCell>
                                          <Input type="number" min="0" max="20" className="h-8 text-center"
                                            value={s.cat2Total || ''} onChange={e => handleScoreChange(i, 'cat2Total', e.target.value)} />
                                        </TableCell>
                                        <TableCell>
                                          <Input type="number" min="0" max="60" className="h-8 text-center"
                                            value={s.examScore || ''} onChange={e => handleScoreChange(i, 'examScore', e.target.value)} />
                                        </TableCell>
                                      </>
                                    )
                                  ) : isDirectCAT ? (
                                    <TableCell>
                                      <Input type="number" min="0" max="40" className="h-8 text-center"
                                        value={s.cat1Total || ''} onChange={e => handleScoreChange(i, 'cat1Total', e.target.value)} />
                                    </TableCell>
                                  ) : (
                                    <>
                                      <TableCell>
                                        <Input type="number" min="0" max="5" className="h-8 text-center"
                                          value={s.notes || ''} onChange={e => handleScoreChange(i, 'notes', e.target.value)} />
                                      </TableCell>
                                      <TableCell>
                                        <Input type="number" min="0" max="5" className="h-8 text-center"
                                          value={s.assignment || ''} onChange={e => handleScoreChange(i, 'assignment', e.target.value)} />
                                      </TableCell>
                                      <TableCell>
                                        <Input type="number" min="0" max="10" className="h-8 text-center"
                                          value={s.test || ''} onChange={e => handleScoreChange(i, 'test', e.target.value)} />
                                      </TableCell>
                                    </>
                                  )}
                                  <TableCell className="text-center font-bold bg-muted/30">{isNursery && s.obtainable && s.obtainable !== 100 ? `${s.score}/${s.obtainable}` : s.score}</TableCell>
                                  <TableCell className="text-center font-bold text-green-800">{s.grade || '—'}</TableCell>
                                  <TableCell className="text-sm text-muted-foreground">{s.remark || '—'}</TableCell>
                                  <TableCell>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                                      onClick={() => removeSubject(i)}>
                                      <X className="h-3.5 w-3.5" />
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>

                        {/* Running totals */}
                        <div className="flex justify-between items-center bg-green-50 border border-green-200 p-3 rounded-lg text-sm font-medium">
                          <span>Total Cumulative: <strong>{totalScore}</strong></span>
                          <span>Average: <strong>{avgScore}{isMidterm ? '' : '%'}</strong></span>
                          <span>Subjects: <strong>{subjects.length}</strong></span>
                        </div>

                        <div className="flex justify-between pt-2">
                          <Button variant="outline" onClick={() => setActiveTab('student')}>← Back</Button>
                          <Button onClick={() => setActiveTab('report')}>Next: Report Details →</Button>
                        </div>
                      </>
                    )}
                  </TabsContent>

                  {/* ── Tab 3: Report (Attendance + Ratings) ── */}
                  <TabsContent value="report" className="space-y-5 pt-4">
                    {/* Attendance */}
                    <div>
                      <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
                        <span className="inline-block w-2.5 h-2.5 rounded-full bg-green-800" />
                        Attendance Summary
                      </h3>
                      <div className="grid grid-cols-3 gap-4">
                        {[
                          { label: 'Times School Opened', key: 'opened' },
                          { label: 'No of Times Present', key: 'present' },
                          { label: 'No of Times Absent',  key: 'absent' },
                        ].map(({ label, key }) => (
                          <div key={key} className="space-y-1.5">
                            <Label className="text-xs">{label}</Label>
                            <Input
                              type="number" min="0"
                              value={(attendance as any)[key] || ''}
                              onChange={e => setAttendance(a => ({
                                ...a, [key]: Math.max(0, parseInt(e.target.value) || 0),
                              }))}
                            />
                          </div>
                        ))}
                      </div>
                      {attendance.opened > 0 && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Attendance rate: {((attendance.present / attendance.opened) * 100).toFixed(1)}%
                        </p>
                      )}
                    </div>

                    {reportStyle === 'nursery' && !isMidterm ? (
                      /* ── Nursery: 4-3-2-1 rated domains instead of Affective/Psychomotor (Image 2) ── */
                      <div>
                        <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
                          <span className="inline-block w-2.5 h-2.5 rounded-full bg-green-800" />
                          Domain Ratings
                        </h3>
                        <RatedDomainEditor domains={ratedDomains} onChange={setRatedDomains} />
                      </div>
                    ) : reportStyle === 'preschool' && !isMidterm ? null : (
                      <>
                        {/* Affective domain */}
                        <RatingTable
                          title="Affective Domain"
                          labels={AFFECTIVE_TRAITS}
                          values={affective}
                          onChange={(label, v) => setAffective(a => ({ ...a, [label]: v }))}
                        />

                        {/* Psychomotor */}
                        <RatingTable
                          title="Psychomotor Skills"
                          labels={PSYCHOMOTOR_SKILLS}
                          values={psychomotor}
                          onChange={(label, v) => setPsychomotor(a => ({ ...a, [label]: v }))}
                        />
                      </>
                    )}

                    <div className="flex justify-between pt-2">
                      <Button variant="outline" onClick={() => setActiveTab('scores')}>← Back</Button>
                      <Button onClick={() => setActiveTab('comments')}>Next: Comments →</Button>
                    </div>
                  </TabsContent>

                  {/* ── Tab 4: Comments ── */}
                  <TabsContent value="comments" className="space-y-4 pt-4">
                    <div className="space-y-2">
                      <Label>Class Teacher's Comment</Label>
                      <textarea
                        rows={4}
                        placeholder="Enter teacher's observation…"
                        className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        value={formData.teacherComment}
                        onChange={e => setFormData(f => ({ ...f, teacherComment: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Head Teacher&apos;s / Principal&apos;s Comment</Label>
                      <div className="rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                        {formData.principalComment
                          ? formData.principalComment
                          : "To be added by the head teacher / administrator after you save this result."}
                      </div>
                    </div>

                    <DialogFooter className="gap-2 pt-4">
                      <Button variant="outline" onClick={() => setActiveTab('report')} disabled={saving}>← Back</Button>
                      <Button onClick={handleSave} disabled={saving}>
                        {saving ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Saving…</> : (editingResult ? 'Save Changes' : 'Save Result')}
                      </Button>
                    </DialogFooter>
                  </TabsContent>
                </Tabs>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* ── Results table ── */}
        <Card>
          <CardHeader>
            <CardTitle>My Results</CardTitle>
            <CardDescription>Publish results to make them visible to parents</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-8">
                <RefreshCw className="h-6 w-6 animate-spin" />
              </div>
            ) : myResults.length === 0 ? (
              <EmptyState icon={FileText} title="No results yet" description="Create your first result using the button above" />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Term</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Average</TableHead>
                      <TableHead>Grade</TableHead>
                      <TableHead>Position</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {myResults.map(r => (
                      <TableRow key={r.$id}>
                        <TableCell className="font-medium">{r.studentName}</TableCell>
                        <TableCell>{r.class}</TableCell>
                        <TableCell>{r.term}</TableCell>
                        <TableCell>{r.resultType}</TableCell>
                        <TableCell>{r.averageScore?.toFixed(1)}%</TableCell>
                        <TableCell>
                          <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-green-100 text-green-800">
                            {r.overallGrade}
                          </span>
                        </TableCell>
                        <TableCell>{r.position ? getOrdinalSuffix(r.position) : 'N/A'}</TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${r.published ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-800'}`}>
                            {r.published ? 'Published' : 'Draft'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" size="icon" title="Edit result" onClick={() => openEdit(r)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => handlePublishToggle(r)}>
                              {r.published ? <EyeOff className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => handleDownload(r)} disabled={downloading === r.$id}>
                              <Download className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => { setSelectedResult(r); setDeleteDialogOpen(true); }}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Delete confirmation dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete the result records for this student.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={handleDeleteConfirm}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}