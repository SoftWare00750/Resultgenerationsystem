"use client";

import { useEffect, useRef, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from "@/components/ui/button";
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { classesService } from "@/lib/services/classes";
import { studentsService } from "@/lib/services/students";
import { authService } from '@/lib/services/auth';
import { useAuthStore } from "@/lib/store/auth-store";
import { toast } from "sonner";
import { Student, User, CLASS_OPTIONS } from "@/lib/types";
import { EmptyState } from "@/components/shared/EmptyState";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Plus, Edit, Trash2, RefreshCw, GraduationCap, UserIcon, Loader2, X, Camera } from 'lucide-react';
import { IMAGE_ACCEPT, ImageUploadError, processImageFile } from '@/lib/imageUpload';

// Extending local variant interface safely to include base64 images
interface ExtendedStudent extends Student {
  photo?: string;
}

// Radix <Select.Item> cannot have an empty value, so "no parent linked" uses a sentinel.
const NO_PARENT = '__none__';

export default function TeacherStudentsPage() {
  const { user } = useAuthStore();
  const [students, setStudents] = useState<ExtendedStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [parents, setParents] = useState<User[]>([]);
  const [parentsError, setParentsError] = useState<string | null>(null);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  // Only send the photo to the server when the teacher actually changed it, so
  // editing a student's name never wipes (or needlessly re-uploads) their photo.
  const [photoTouched, setPhotoTouched] = useState(false);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<ExtendedStudent | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<ExtendedStudent | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    admissionNumber: '',
    class: '',
    parentId: '',
    dateOfBirth: '',
    gender: 'Male' as 'Male' | 'Female',
    guardianName: '',
    guardianPhone: '',
    address: '',
    photo: '', // Base64 string container
  });

  const LOCAL_STORAGE_KEY = "system_students_backup";

  const notifyStorageUpdate = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("localStudentsUpdated"));
    }
  };

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const classes = await classesService.getClassesByTeacher(user.$id);
      // Parents who registered under THIS school (same admin) — via the
      // teacher-allowed endpoint. (getAllUsers is admin-only, so for a teacher
      // it always failed silently and left this list empty.)
      const [, parentsData] = await Promise.all([
        studentsService.getAllStudents().catch(() => []),
        authService
          .getSchoolParents()
          .then((list) => { setParentsError(null); return list; })
          .catch((e: any) => {
            setParentsError(e?.message || 'Could not load the list of parents.');
            return [] as User[];
          }),
      ]);

      setParents(parentsData);

      let allRemoteStudents: ExtendedStudent[] = [];
      try {
        const perClass = await Promise.all(
          classes.map((c) => studentsService.getStudentsByClass(c.name))
        );
        perClass.forEach((list) => allRemoteStudents.push(...(list as ExtendedStudent[])));
      } catch (e) {
        console.warn("Remote student service failed, fallback to local storage storage.");
      }

      const localData = localStorage.getItem(LOCAL_STORAGE_KEY);
      const rawLocalStudents: ExtendedStudent[] = localData ? JSON.parse(localData) : [];

      // Purge any placeholder students left over from before student
      // creation required a successful backend save (id starting with
      // "local_"). These never existed in Postgres, so a result can never
      // be attached to them — surface that to the teacher once so they
      // know to re-add the student, instead of leaving a record around
      // that looks normal but silently fails at result-save time.
      const savedLocalStudents = rawLocalStudents.filter(s => !s.$id.startsWith('local_'));
      if (savedLocalStudents.length !== rawLocalStudents.length) {
        saveLocalBackup(savedLocalStudents);
        toast.warning(
          'Removed one or more student records that were never actually saved to the database. Please re-add them.'
        );
      }

      const combined = [...allRemoteStudents, ...savedLocalStudents];
      const uniqueStudents = combined.filter(
        (student, index, self) => self.findIndex(s => s.$id === student.$id) === index
      );

      setStudents(uniqueStudents);
    } catch (error) {
      const localData = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (localData) {
        setStudents(JSON.parse(localData));
      } else {
        toast.error("Failed to fetch backend data assets.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  // Any image type is accepted: the file is identified from its bytes, decoded
  // (HEIC / TIFF included), rotated upright, shrunk and re-encoded as a small
  // JPEG — see lib/imageUpload.ts. Raw phone photos are 3-12MB, far too big for
  // proxies, localStorage and the Sheets fallback (50k chars/cell).
  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    setPhotoProcessing(true);
    setPhotoNote(null);
    try {
      const result = await processImageFile(file);
      setFormData((prev) => ({ ...prev, photo: result.dataUrl }));
      setPhotoTouched(true);
      const converted = !['JPEG', 'PNG'].includes(result.detectedFormat);
      setPhotoNote(converted ? `${result.detectedFormat} photo converted automatically.` : null);
    } catch (err: any) {
      toast.error(
        err instanceof ImageUploadError
          ? err.message
          : 'Could not process this image. Please try a different photo.'
      );
    } finally {
      setPhotoProcessing(false);
      input.value = '';   // allow re-selecting the same file after an error
    }
  };

  const handleRemovePhoto = () => {
    setFormData((prev) => ({ ...prev, photo: '' }));
    setPhotoTouched(true);   // '' tells the server to delete the stored photo
    setPhotoNote(null);
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  // localStorage is only a backup copy and has a ~5MB quota: never put
  // photos in it, and never let a quota error break saving a student.
  const saveLocalBackup = (list: ExtendedStudent[]) => {
    try {
      const slim = list.map(({ photo, ...rest }) => rest);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(slim));
    } catch {
      /* ignore quota errors */
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (photoProcessing) {
      toast.info('Please wait — the photo is still being processed.');
      return;
    }

    try {
      const uniqueCheck = students.some(
        s => s.admissionNumber === formData.admissionNumber && (!editingStudent || s.$id !== editingStudent.$id)
      );
      if (uniqueCheck) {
        toast.error('Admission number already exists');
        return;
      }

      let updatedStudentsList = [...students];

      // Student records MUST come from the backend, not be invented
      // client-side: their id is a Postgres UUID that every other part of
      // the system (results, transcripts, the parent portal) refers back
      // to via a foreign key. A record that only exists in localStorage
      // with a placeholder id like "local_<timestamp>" looks fine in this
      // table, but silently breaks the moment anything tries to attach a
      // result to it — Postgres rejects the id outright. So if the backend
      // call fails, we report the real error instead of faking success.
      if (editingStudent) {
        const updated = await studentsService.updateStudent(editingStudent.$id, {
          ...formData,
          photo: photoTouched ? formData.photo : undefined,   // undefined = keep current photo
        });
        const updatedTarget: ExtendedStudent = {
          ...editingStudent,
          ...formData,
          ...updated,
          photo: photoTouched
            ? ((updated as ExtendedStudent).photo || formData.photo || undefined)
            : ((updated as ExtendedStudent).photo || editingStudent.photo),
        };

        updatedStudentsList = updatedStudentsList.map(s => s.$id === editingStudent.$id ? updatedTarget : s);
        toast.success('Student updated successfully');
      } else {
        const saved = await studentsService.createStudent(formData);
        if (saved.storageSource === 'sheets_fallback') {
          toast.warning('Student saved to backup storage — the main database is full. It will still show up everywhere as normal.');
        } else {
          toast.success('Student created successfully');
        }

        const newStudentItem: ExtendedStudent = {
          ...formData,
          ...saved, // real $id, createdAt, and any other server-assigned fields win
          photo: (saved as ExtendedStudent).photo || formData.photo || undefined,
        };
        updatedStudentsList.push(newStudentItem);
      }

      saveLocalBackup(updatedStudentsList);
      setStudents(updatedStudentsList);
      notifyStorageUpdate();

      setDialogOpen(false);
      resetForm();
    } catch (error: any) {
      toast.error(
        error.message ||
        'Could not save this student to the database. Please check your connection and try again — the student was not added.'
      );
    }
  };

  const handleDeleteConfirm = async () => {
    if (!selectedStudent) return;

    try {
      await studentsService.deleteStudent(selectedStudent.$id);

      const updatedList = students.filter(s => s.$id !== selectedStudent.$id);
      saveLocalBackup(updatedList);
      setStudents(updatedList);
      notifyStorageUpdate();

      toast.success('Student record removed successfully');
      setDeleteDialogOpen(false);
    } catch (error: any) {
      toast.error(error.message || 'Failed to successfully delete student profile');
    }
  };

  const handleEdit = (student: ExtendedStudent) => {
    setEditingStudent(student);
    setFormData({
      name: student.name,
      admissionNumber: student.admissionNumber,
      class: student.class,
      parentId: student.parentId,
      dateOfBirth: student.dateOfBirth || '',
      gender: student.gender || 'Male',
      guardianName: student.guardianName || '',
      guardianPhone: student.guardianPhone || '',
      address: student.address || '',
      photo: student.photo || '',
    });
    setPhotoTouched(false);
    setPhotoNote(null);
    setDialogOpen(true);
  };

  const handleDeleteClick = (student: ExtendedStudent) => {
    setSelectedStudent(student);
    setDeleteDialogOpen(true);
  };

  const resetForm = () => {
    setFormData({
      name: '',
      admissionNumber: '',
      class: '',
      parentId: '',
      dateOfBirth: '',
      gender: 'Male',
      guardianName: '',
      guardianPhone: '',
      address: '',
      photo: '',
    });
    setEditingStudent(null);
    setPhotoTouched(false);
    setPhotoNote(null);
    setPhotoProcessing(false);
  };

  const getParentName = (parentId: string) => {
    if (!parentId) return 'Not linked';
    const parent = parents.find(p => p.$id === parentId);
    return parent?.name || 'Unknown';
  };

  // Picking a registered parent also pre-fills the guardian contact fields,
  // but only where the teacher hasn't typed anything yet.
  const handleParentSelect = (value: string) => {
    const parentId = value === NO_PARENT ? '' : value;
    const parent = parents.find(p => p.$id === parentId);
    setFormData((prev) => ({
      ...prev,
      parentId,
      guardianName: prev.guardianName || parent?.name || '',
      guardianPhone: prev.guardianPhone || parent?.phone || '',
    }));
  };

  return (
    <DashboardLayout role="teacher">
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold">My Students</h1>
            <p className="text-muted-foreground">Manage Students in your assigned classes</p>
          </div>
          <div className="flex gap-2">
            <Dialog open={dialogOpen} onOpenChange={(open) => {
              setDialogOpen(open);
              if (!open) resetForm();
            }}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Student
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[95vw] max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{editingStudent ? 'Edit Student' : 'Add New Student'}</DialogTitle>
                  <DialogDescription>
                    {editingStudent ? 'Update student information' : 'Enter student details'}
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit}>
                  <div className="grid gap-4 py-4">
                    {/* Photo Upload Zone — every image type is accepted */}
                    <div className="flex flex-col items-center justify-center gap-3 bg-muted/30 p-4 rounded-lg border border-dashed">
                      <Label className="text-sm font-semibold">Student Photograph</Label>
                      <div className="relative h-24 w-24 rounded-full border bg-background overflow-hidden flex items-center justify-center shadow-inner">
                        {formData.photo ? (
                          <img
                            src={formData.photo}
                            alt="Student preview"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <UserIcon className="h-12 w-12 text-muted-foreground/60" />
                        )}
                        {photoProcessing && (
                          <div className="absolute inset-0 flex items-center justify-center bg-background/80">
                            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                          </div>
                        )}
                      </div>
                      <div className="text-center space-y-2">
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={photoProcessing}
                            onClick={() => photoInputRef.current?.click()}
                          >
                            <Camera className="mr-2 h-4 w-4" />
                            {formData.photo ? 'Change photo' : 'Choose photo'}
                          </Button>
                          {formData.photo && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={photoProcessing}
                              onClick={handleRemovePhoto}
                            >
                              <X className="mr-1 h-4 w-4" />
                              Remove
                            </Button>
                          )}
                        </div>
                        <input
                          ref={photoInputRef}
                          id="photo"
                          type="file"
                          accept={IMAGE_ACCEPT}
                          onChange={handlePhotoChange}
                          className="hidden"
                        />
                        <p className="text-[11px] text-muted-foreground">
                          {photoProcessing
                            ? 'Processing photo…'
                            : photoNote || 'Any image type works (JPG, PNG, HEIC, WebP, GIF, TIFF…). It is resized automatically.'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="name">Full Name *</Label>
                        <Input
                          id="name"
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          required
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="admissionNumber">Admission Number *</Label>
                        <Input
                          id="admissionNumber"
                          value={formData.admissionNumber}
                          onChange={(e) => setFormData({ ...formData, admissionNumber: e.target.value })}
                          required
                          disabled={!!editingStudent}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="class">Class *</Label>
                        <Select 
                          value={formData.class} 
                          onValueChange={(value) => setFormData({ ...formData, class: value })}
                        >
                          <SelectTrigger id="class">
                            <SelectValue placeholder="Select class" />
                          </SelectTrigger>
                          <SelectContent>
                            {CLASS_OPTIONS.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="gender">Gender *</Label>
                        <Select 
                          value={formData.gender} 
                          onValueChange={(value) => setFormData({ ...formData, gender: value as 'Male' | 'Female' })}
                        >
                          <SelectTrigger id="gender">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Male">Male</SelectItem>
                            <SelectItem value="Female">Female</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="dateOfBirth">Date of Birth</Label>
                        <Input
                          id="dateOfBirth"
                          type="date"
                          value={formData.dateOfBirth}
                          onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="parent">Parent / Guardian</Label>
                        <Select
                          value={formData.parentId || NO_PARENT}
                          onValueChange={handleParentSelect}
                        >
                          <SelectTrigger id="parent">
                            <SelectValue placeholder="Select parent / guardian" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NO_PARENT}>No parent linked yet</SelectItem>
                            {/* keep the current link visible even if that account isn't in the list */}
                            {formData.parentId && !parents.some(p => p.$id === formData.parentId) && (
                              <SelectItem value={formData.parentId}>Currently linked parent</SelectItem>
                            )}
                            {parents.map((parent) => (
                              <SelectItem key={parent.$id} value={parent.$id}>
                                {parent.name}{parent.email ? ` — ${parent.email}` : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {parentsError ? (
                          <p className="text-[11px] text-destructive">
                            Couldn&apos;t load parents: {parentsError}{' '}
                            <button type="button" className="underline" onClick={fetchData}>Retry</button>
                          </p>
                        ) : parents.length === 0 && !loading ? (
                          <p className="text-[11px] text-muted-foreground">
                            No parents have registered under your school yet. Ask your admin for a parent
                            registration code — you can link the parent later by editing the student.
                          </p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">
                            Parents who registered with your school&apos;s code ({parents.length}).
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="guardianName">Guardian Name</Label>
                        <Input
                          id="guardianName"
                          value={formData.guardianName}
                          onChange={(e) => setFormData({ ...formData, guardianName: e.target.value })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="guardianPhone">Guardian Phone</Label>
                        <Input
                          id="guardianPhone"
                          value={formData.guardianPhone}
                          onChange={(e) => setFormData({ ...formData, guardianPhone: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="address">Address</Label>
                      <Input
                        id="address"
                        value={formData.address}
                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={photoProcessing}>
                      {photoProcessing ? 'Processing photo…' : editingStudent ? 'Update' : 'Create'}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            <Button onClick={fetchData} variant="outline" disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>All Students</CardTitle>
            <CardDescription>{students.length} student(s) total</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-8">
                <RefreshCw className="h-6 w-6 animate-spin" />
              </div>
            ) : students.length === 0 ? (
              <EmptyState
                icon={GraduationCap}
                title="No students found"
                description="Students will appear here once enrolled in your classes"
                action={{
                  label: "Add Student",
                  onClick: () => setDialogOpen(true)
                }}
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[80px]">Photo</TableHead>
                      <TableHead>Admission No.</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Gender</TableHead>
                      <TableHead>Parent</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.map((s) => (
                      <TableRow key={s.$id}>
                        <TableCell>
                          <div className="h-10 w-10 rounded-full border bg-muted overflow-hidden flex items-center justify-center">
                            {s.photo ? (
                              <img 
                                src={s.photo} 
                                alt={s.name} 
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <UserIcon className="h-5 w-5 text-muted-foreground/70" />
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">{s.admissionNumber}</TableCell>
                        <TableCell>{s.name}</TableCell>
                        <TableCell>{s.class}</TableCell>
                        <TableCell>{s.gender || "—"}</TableCell>
                        <TableCell>{getParentName(s.parentId)}</TableCell>
                        <TableCell>
                          <div className="flex gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleEdit(s)}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteClick(s)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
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

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {selectedStudent?.name}'s record. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm} className="bg-destructive hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}